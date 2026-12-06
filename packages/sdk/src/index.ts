import { AnchorProvider, BN } from "@coral-xyz/anchor";
import { createHash, createPrivateKey, sign } from "node:crypto";
import type { Wallet } from "@coral-xyz/anchor";
import { loadCalderProgram } from "@calder/bindings";
import { getAssociatedTokenAddressSync, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { Connection, PublicKey, SystemProgram, clusterApiUrl } from "@solana/web3.js";
import type { Commitment, Keypair } from "@solana/web3.js";

export type Network = "mainnet" | "devnet" | "testnet";
export type CalderOptions = { network: Network; wallet: Wallet; rpcUrl?: string; commitment?: Commitment };

export type ClaimAuthorization = {
  owner: PublicKey;
  market: PublicKey;
  outcome: "yes" | "no";
  shares: bigint;
  maxCost: bigint;
  nonce: bigint;
  expiresAt: bigint;
};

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
  const message = Buffer.concat([
    Buffer.from(`calder.markets/${network}/claim`), createHash("sha256").update(fields).digest(),
  ]);
  const key = createPrivateKey({ type: "pkcs8", format: "der", key: Buffer.concat([
    Buffer.from("302e020100300506032b657004220420", "hex"), signer.secretKey.subarray(0, 32),
  ]) });
  return {
    publicKey: signer.publicKey.toBase58(),
    message: message.toString("base64"),
    signature: sign(null, message, key).toString("base64"),
    expiresAt: order.expiresAt.toString(),
  };
}

export async function createCalder({ network, wallet, rpcUrl, commitment = "confirmed" }: CalderOptions) {
  const url = rpcUrl ?? clusterApiUrl(network === "mainnet" ? "mainnet-beta" : network);
  const connection = new Connection(url, commitment);
  const program = await loadCalderProgram(new AnchorProvider(connection, wallet, { commitment, preflightCommitment: commitment }));
  const pda = (seed: string, ...parts: Uint8Array[]) => PublicKey.findProgramAddressSync([Buffer.from(seed), ...parts], program.programId)[0];
  const protocol = pda("protocol");
  const vault = pda("vault");

  return {
    program,
    apps: {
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
        return { address: app, id: id.toString(), signature };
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
  };
}
