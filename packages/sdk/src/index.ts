import { AnchorProvider, BN, utils } from "@coral-xyz/anchor";
import type { IdlTypes } from "@coral-xyz/anchor";
import type { Calder } from "./generated/calder.ts";
import { createHash, createPrivateKey, sign } from "node:crypto";
import type { Wallet } from "@coral-xyz/anchor";
import { loadCalderProgram } from "./program.ts";
import { getAssociatedTokenAddressSync, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { Connection, Ed25519Program, PublicKey, SYSVAR_INSTRUCTIONS_PUBKEY, SystemProgram, clusterApiUrl } from "@solana/web3.js";
import type { Commitment, Keypair } from "@solana/web3.js";
import { PythPriceUnavailableError, pythPriceSource, withFreshOracleRetry } from "./pyth.ts";
import { submitSignedTransaction, TransactionUnconfirmedError } from "./transaction.ts";
export { TransactionUnconfirmedError, pythPriceSource, PythPriceUnavailableError };

export type Network = "mainnet" | "devnet" | "testnet";
export type CalderOptions = { network: Network; wallet: Wallet; rpcUrl?: string; rpcWsUrl?: string; commitment?: Commitment };

export type ClaimAuthorization = {
  owner: PublicKey;
  market: PublicKey;
  outcome: "yes" | "no";
  shares: bigint;
  maxCost: bigint;
  nonce: bigint;
  expiresAt: bigint;
};
export type PerpAuthorization = {
  owner: PublicKey; market: PublicKey; side: "long" | "short";
  size: bigint; collateral: bigint; price: bigint; autoRenew: boolean; nonce: bigint; expiresAt: bigint;
};

export type SignedApproval = { publicKey: string; message: string; signature: string; expiresAt: string };
export type VenueUpdate = {
  update: { venue: string; venueMarket: string; bid: number; ask: number; bidDepth: number; askDepth: number; readAt: number };
  signer: string;
  message: string;
  signature: string;
};
export type PriceUpdateSource = PublicKey | (() => Promise<PublicKey | { address: PublicKey; blockhash: string; minContextSlot?: number }>);

class CalderProvider extends AnchorProvider {
  override async sendAndConfirm(tx: Parameters<AnchorProvider["sendAndConfirm"]>[0],
    signers?: Parameters<AnchorProvider["sendAndConfirm"]>[1],
    opts = this.opts): Promise<string> {
    if (!("version" in tx)) {
      tx.feePayer ??= this.wallet.publicKey;
      tx.recentBlockhash ??= (await this.connection.getLatestBlockhash(opts.preflightCommitment)).blockhash;
      for (const signer of signers ?? []) tx.partialSign(signer);
    } else if (signers?.length) {
      tx.sign(signers);
    }
    const signed = await this.wallet.signTransaction(tx);
    const signatureBytes = "version" in signed ? signed.signatures[0] : signed.signature;
    if (!signatureBytes || signatureBytes.every((byte) => byte === 0)) throw new Error("Wallet did not sign the transaction");
    const signature = utils.bytes.bs58.encode(signatureBytes);
    const commitment = opts.commitment ?? this.opts.commitment ?? "confirmed";
    return submitSignedTransaction(this.connection, Buffer.from(signed.serialize()), signature, commitment, opts);
  }
}

function instruction(publicKey: PublicKey, expected: Buffer, message: string, signature: string) {
  const actual = Buffer.from(message, "base64");
  if (!actual.equals(expected)) throw new Error("Signature does not match the transaction");
  const bytes = Buffer.from(signature, "base64");
  if (bytes.length !== 64) throw new Error("Invalid signature length");
  return Ed25519Program.createInstructionWithPublicKey({ publicKey: publicKey.toBytes(), message: actual, signature: bytes });
}

function signedMessage(network: Network, kind: string, fields: Buffer) {
  return Buffer.concat([Buffer.from(`calder.markets/${network}/${kind}`), createHash("sha256").update(fields).digest()]);
}

function u64(value: bigint): Buffer {
  const result = Buffer.alloc(8);
  result.writeBigUInt64LE(value);
  return result;
}

export function authorizeClaim(network: Network, signer: Keypair, order: ClaimAuthorization) {
  if (order.outcome !== "yes" && order.outcome !== "no") throw new Error("Invalid claim outcome");
  const fields = Buffer.concat([
    order.owner.toBuffer(), order.market.toBuffer(), Buffer.from([order.outcome === "yes" ? 0 : 1]),
    u64(order.shares), u64(order.maxCost), u64(order.nonce), u64(order.expiresAt),
  ]);
  const message = signedMessage(network, "claim", fields);
  return signApproval(signer, message, order.expiresAt);
}

function signApproval(signer: Keypair, message: Buffer, expiresAt: bigint) {
  const key = createPrivateKey({ type: "pkcs8", format: "der", key: Buffer.concat([
    Buffer.from("302e020100300506032b657004220420", "hex"), signer.secretKey.subarray(0, 32),
  ]) });
  return {
    publicKey: signer.publicKey.toBase58(),
    message: message.toString("base64"),
    signature: sign(null, message, key).toString("base64"),
    expiresAt: expiresAt.toString(),
  };
}

function perpFields(order: PerpAuthorization) {
  if (order.side !== "long" && order.side !== "short") throw new Error("Invalid side");
  return Buffer.concat([order.owner.toBuffer(), order.market.toBuffer(), Buffer.from([order.side === "long" ? 0 : 1]),
    u64(order.size), u64(order.collateral), u64(order.price), Buffer.from([order.autoRenew ? 1 : 0]),
    u64(order.nonce), u64(order.expiresAt)]);
}

export function authorizePerp(network: Network, signer: Keypair, order: PerpAuthorization) {
  return signApproval(signer, signedMessage(network, "perp", perpFields(order)), order.expiresAt);
}

export async function createCalder({ network, wallet, rpcUrl, rpcWsUrl, commitment = "confirmed" }: CalderOptions) {
  const url = rpcUrl ?? clusterApiUrl(network === "mainnet" ? "mainnet-beta" : network);
  const connection = new Connection(url, { commitment, wsEndpoint: rpcWsUrl });
  const provider = new CalderProvider(connection, wallet, { commitment, preflightCommitment: commitment });
  const program = await loadCalderProgram(provider);
  const pda = (seed: string, ...parts: Uint8Array[]) => PublicKey.findProgramAddressSync([Buffer.from(seed), ...parts], program.programId)[0];
  const protocol = pda("protocol");
  const vault = pda("vault");
  const riskGroups = async (roots: IdlTypes<Calder>["groupKey"][]) => {
    const found = new Map<string, PublicKey>();
    for (let key of roots) {
      const visited = new Set<string>();
      while (true) {
        let group: PublicKey;
        if (key.tag) group = pda("group", Buffer.from([1]), Buffer.from(key.tag[0]));
        else {
          const index = ["crypto", "metals", "fx", "equities"].findIndex((name) => key.assetClass && name in key.assetClass[0]);
          if (index < 0) throw new Error("Unknown risk group");
          const payload = Buffer.alloc(32);
          payload[0] = index;
          group = pda("group", Buffer.from([0]), payload);
        }
        const id = group.toBase58();
        if (visited.has(id)) throw new Error("Cycle in risk groups");
        if (found.has(id)) break;
        visited.add(id);
        found.set(id, group);
        const state = await program.account.riskGroup.fetch(group);
        if (!state.mergedInto) break;
        key = state.mergedInto;
      }
    }
    return [...found.values()].map((pubkey) => ({ pubkey, isSigner: false, isWritable: true }));
  };
  const getApp = async (address: PublicKey) => {
    const account = await program.account.app.fetch(address);
    return {
      address,
      account,
      async authorize(order: Omit<ClaimAuthorization, "expiresAt"> & { expiresAt: bigint | (() => bigint) }, signer: Keypair) {
        const current = await program.account.app.fetch(address);
        if (!current.authorization.signer?.[0].equals(signer.publicKey)) throw new Error("Signer is not authorized for this app");
        if (current.paused || current.reduceOnly) throw new Error("App is not accepting new trades");
        const market = await program.account.eventMarket.fetch(order.market);
        if (!market.app.equals(address)) throw new Error("Market does not belong to this app");
        const now = Math.floor(Date.now() / 1000);
        const expiresAt = typeof order.expiresAt === "function" ? order.expiresAt() : order.expiresAt;
        if (expiresAt <= BigInt(now)) throw new Error("Authorization has expired");
        return authorizeClaim(network, signer, { ...order, expiresAt });
      },
      async authorizePerp(order: Omit<PerpAuthorization, "expiresAt"> & { expiresAt: bigint | (() => bigint) }, signer: Keypair) {
        const current = await program.account.app.fetch(address);
        if (!current.authorization.signer?.[0].equals(signer.publicKey)) throw new Error("Signer is not authorized for this app");
        if (current.paused || current.reduceOnly) throw new Error("App is not accepting new trades");
        const market = await program.account.perpMarket.fetch(order.market);
        if (!market.app.equals(address)) throw new Error("Market does not belong to this app");
        const expiresAt = typeof order.expiresAt === "function" ? order.expiresAt() : order.expiresAt;
        if (expiresAt <= BigInt(Math.floor(Date.now() / 1000))) throw new Error("Authorization has expired");
        return authorizePerp(network, signer, { ...order, expiresAt });
      },
    };
  };

  return {
    program,
    apps: {
      get: getApp,
      async create({ name, feeBps, publicKey }: { name: string; feeBps: number; publicKey: PublicKey }) {
        if (!Number.isSafeInteger(feeBps) || feeBps < 0) throw new RangeError("feeBps must be a non-negative integer");
        const state = await program.account.protocol.fetch(protocol);
        const id = state.apps;
        const app = pda("app", id.toArrayLike(Buffer, "le", 8));
        const signature = await program.methods.registerSignerApp(name, new BN(feeBps), publicKey).accountsStrict({
          authority: wallet.publicKey, protocol, app,
          backing: pda("backing", app.toBuffer()),
          backingMint: pda("backing-mint", app.toBuffer()),
          lockedBacking: pda("locked-backing", app.toBuffer()),
          tokenProgram: TOKEN_PROGRAM_ID, systemProgram: SystemProgram.programId,
        }).rpc();
        return { ...await getApp(app), id: id.toString(), signature };
      },
    },
    claims: {
      async get(address: PublicKey) {
        const claim = await program.account.claim.fetch(address);
        return {
          address,
          account: claim,
          async redeem() {
            if (!claim.owner.equals(wallet.publicKey)) throw new Error("The wallet does not own this claim");
            const vaultState = await program.account.vault.fetch(vault);
            return program.methods.redeemClaim().accountsStrict({
              owner: wallet.publicKey, claim: address, market: claim.market, vault,
              ownerUsdc: getAssociatedTokenAddressSync(vaultState.usdcMint, wallet.publicKey),
              vaultTokens: vaultState.tokens, tokenProgram: TOKEN_PROGRAM_ID,
            }).rpc();
          },
        };
      },
    },
    events: {
      async quote(marketAddress: PublicKey, order: Omit<ClaimAuthorization, "owner" | "market" | "expiresAt">) {
        if (order.outcome !== "yes" && order.outcome !== "no") throw new Error("Invalid outcome");
        if (order.shares <= 0n) throw new Error("Shares must be positive");
        const market = await program.account.eventMarket.fetch(marketAddress);
        const claimAddress = pda("cover", market.app.toBuffer(), wallet.publicKey.toBuffer(), u64(order.nonce));
        return {
          market: marketAddress,
          claim: claimAddress,
          order,
          async bind({ approval, venueUpdate }: {
            approval: SignedApproval | (() => Promise<SignedApproval>);
            venueUpdate: VenueUpdate | (() => Promise<VenueUpdate>);
          }) {
            return withFreshOracleRetry(typeof venueUpdate === "function", async () => {
              const current = await program.account.eventMarket.fetch(marketAddress);
              const app = await program.account.app.fetch(current.app);
              const appKey = app.authorization.signer?.[0];
              const [vaultState, groups] = await Promise.all([
                program.account.vault.fetch(vault),
                riskGroups([current.group, ...current.tags.map((tag) => ({ tag: [tag] } as IdlTypes<Calder>["groupKey"]))]),
              ]);
              const freshApproval = typeof approval === "function" ? await approval() : approval;
              if (!appKey || appKey.toBase58() !== freshApproval.publicKey) throw new Error("Invalid app signer");
              const expiresAt = BigInt(freshApproval.expiresAt);
              const fields = Buffer.concat([
                wallet.publicKey.toBuffer(), marketAddress.toBuffer(), Buffer.from([order.outcome === "yes" ? 0 : 1]),
                u64(order.shares), u64(order.maxCost), u64(order.nonce), u64(expiresAt),
              ]);
              const appInstruction = instruction(appKey, signedMessage(network, "claim", fields), freshApproval.message, freshApproval.signature);
              const latestBlockhash = await connection.getLatestBlockhash(commitment);
              const freshUpdate = typeof venueUpdate === "function" ? await venueUpdate() : venueUpdate;
              const source = freshUpdate.update;
              if (source.venueMarket !== current.venueMarket) throw new Error("Venue update is for a different market");
              for (const value of [source.bid, source.ask, source.bidDepth, source.askDepth, source.readAt]) {
                if (!Number.isSafeInteger(value) || value < 0) throw new Error("Invalid venue update");
              }
              const update = { ...source, bid: new BN(source.bid), ask: new BN(source.ask),
                bidDepth: new BN(source.bidDepth), askDepth: new BN(source.askDepth), readAt: new BN(source.readAt) };
              const relayKey = new PublicKey(freshUpdate.signer);
              const relayInstruction = instruction(relayKey,
                signedMessage(network, "update", program.coder.types.encode("signedUpdate", update)),
                freshUpdate.message, freshUpdate.signature);
              const transaction = await program.methods.bindEventClaim({
                outcome: order.outcome === "yes" ? { yes: {} } : { no: {} }, shares: new BN(order.shares.toString()),
                maxCost: new BN(order.maxCost.toString()), nonce: new BN(order.nonce.toString()),
              }, update, { expiresAt: new BN(expiresAt.toString()) }).accountsStrict({
                owner: wallet.publicKey, appAddress: null, protocol, app: current.app,
                backing: pda("backing", current.app.toBuffer()), market: marketAddress,
                relayer: pda("relayer", relayKey.toBuffer()), vault, sharedReserve: pda("shared-reserve"),
                claim: claimAddress, fill: pda("fill", marketAddress.toBuffer(), current.fills.toArrayLike(Buffer, "le", 8)),
                ownerUsdc: getAssociatedTokenAddressSync(vaultState.usdcMint, wallet.publicKey),
                vaultTokens: vaultState.tokens, instructions: SYSVAR_INSTRUCTIONS_PUBKEY,
                tokenProgram: TOKEN_PROGRAM_ID, systemProgram: SystemProgram.programId,
              }).remainingAccounts(groups).preInstructions([appInstruction, relayInstruction]).transaction();
              transaction.recentBlockhash = latestBlockhash.blockhash;
              const signature = await provider.sendAndConfirm(transaction, [], {
                commitment, preflightCommitment: "processed",
              });
              return { address: claimAddress, signature };
            });
          },
        };
      },
    },
    perps: {
      async quote(marketAddress: PublicKey, order: Omit<PerpAuthorization, "owner" | "market" | "expiresAt"> & { slippageBps: bigint }) {
        if (order.side !== "long" && order.side !== "short") throw new Error("Invalid side");
        if (order.size <= 0n || order.collateral <= 0n) throw new Error("Size and collateral must be positive");
        const market = await program.account.perpMarket.fetch(marketAddress);
        const position = pda("cover", market.app.toBuffer(), wallet.publicKey.toBuffer(), u64(order.nonce));
        return {
          market: marketAddress, position, order,
          async bind({ approval, priceUpdate }: { approval: SignedApproval | (() => Promise<SignedApproval>); priceUpdate: PriceUpdateSource }) {
            return withFreshOracleRetry(typeof priceUpdate === "function", async () => {
              const current = await program.account.perpMarket.fetch(marketAddress);
              const [app, vaultState] = await Promise.all([
                program.account.app.fetch(current.app), program.account.vault.fetch(vault),
              ]);
              const key = app.authorization.signer?.[0];
              const freshApproval = typeof approval === "function" ? await approval() : approval;
              if (!key || key.toBase58() !== freshApproval.publicKey) throw new Error("Invalid app signer");
              const expiresAt = BigInt(freshApproval.expiresAt);
              const fields = perpFields({ ...order, owner: wallet.publicKey, market: marketAddress, expiresAt });
              const signed = instruction(key, signedMessage(network, "perp", fields), freshApproval.message, freshApproval.signature);
              const prepared = typeof priceUpdate === "function" ? await priceUpdate() : priceUpdate;
              const update = "blockhash" in prepared ? prepared.address : prepared;
              const transaction = await program.methods.bindPosition({
                side: order.side === "long" ? { long: {} } : { short: {} },
                size: new BN(order.size.toString()), collateral: new BN(order.collateral.toString()),
                price: new BN(order.price.toString()), slippageBps: new BN(order.slippageBps.toString()),
                autoRenew: order.autoRenew, nonce: new BN(order.nonce.toString()),
              }, { autoRenew: order.autoRenew, expiresAt: new BN(expiresAt.toString()) }).accountsStrict({
                owner: wallet.publicKey, appAddress: null, protocol, app: current.app,
                backing: pda("backing", current.app.toBuffer()), market: marketAddress, feed: current.feed,
                vault, sharedReserve: pda("shared-reserve"), usdcMint: vaultState.usdcMint,
                position, escrow: pda("escrow", position.toBuffer()),
                fill: pda("fill", marketAddress.toBuffer(), current.fills.toArrayLike(Buffer, "le", 8)),
                ownerUsdc: getAssociatedTokenAddressSync(vaultState.usdcMint, wallet.publicKey),
                vaultTokens: vaultState.tokens, priceUpdate: update, instructions: SYSVAR_INSTRUCTIONS_PUBKEY,
                tokenProgram: TOKEN_PROGRAM_ID, systemProgram: SystemProgram.programId,
              }).preInstructions([signed]).transaction();
              if ("blockhash" in prepared) transaction.recentBlockhash = prepared.blockhash;
              const signature = await provider.sendAndConfirm(transaction, [], {
                commitment, preflightCommitment: "processed",
                minContextSlot: "blockhash" in prepared ? prepared.minContextSlot : undefined,
              });
              return { address: position, signature };
            });
          },
        };
      },
    },
    positions: {
      async get(address: PublicKey) {
        const position = await program.account.position.fetch(address);
        return {
          address,
          account: position,
          async close({ priceUpdate, limitPrice, size, skipPreflight = false }: {
            priceUpdate: PriceUpdateSource;
            limitPrice?: bigint;
            size?: bigint;
            skipPreflight?: boolean;
          }) {
            return withFreshOracleRetry(typeof priceUpdate === "function", async () => {
              const current = await program.account.position.fetch(address);
              if (!current.owner.equals(wallet.publicKey)) throw new Error("The wallet does not own this position");
              const [market, vaultState] = await Promise.all([
                program.account.perpMarket.fetch(current.market), program.account.vault.fetch(vault),
              ]);
              const prepared = typeof priceUpdate === "function" ? await priceUpdate() : priceUpdate;
              const update = "blockhash" in prepared ? prepared.address : prepared;
              const transaction = await program.methods.closePosition(
                size === undefined ? null : new BN(size.toString()),
                limitPrice === undefined ? null : new BN(limitPrice.toString()),
                null,
              ).accountsStrict({
                closer: wallet.publicKey, payer: wallet.publicKey, position: address, app: current.app,
                backing: pda("backing", current.app.toBuffer()), market: current.market, feed: current.feed,
                vault, sharedReserve: pda("shared-reserve"), escrow: pda("escrow", address.toBuffer()),
                owner: current.owner, ownerUsdc: getAssociatedTokenAddressSync(vaultState.usdcMint, current.owner),
                vaultTokens: vaultState.tokens, fill: pda("fill", current.market.toBuffer(), market.fills.toArrayLike(Buffer, "le", 8)),
                priceUpdate: update, instructions: SYSVAR_INSTRUCTIONS_PUBKEY, tokenProgram: TOKEN_PROGRAM_ID,
                systemProgram: SystemProgram.programId,
              }).transaction();
              if ("blockhash" in prepared) transaction.recentBlockhash = prepared.blockhash;
              const signature = await provider.sendAndConfirm(transaction, [], {
                commitment, preflightCommitment: "processed", skipPreflight,
                minContextSlot: "blockhash" in prepared ? prepared.minContextSlot : undefined,
              });
              return { signature };
            });
          },
        };
      },
    },
  };
}
