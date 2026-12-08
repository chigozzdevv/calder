import { createHash } from "node:crypto";
import { BN, utils } from "@coral-xyz/anchor";
import type { Calder } from "@calder/bindings";
import type { IdlTypes } from "@coral-xyz/anchor";
import {
  authorizeClaim,
  authorizePerp,
  type Network,
} from "@calder/sdk";
import {
  EVENT_LIMITS,
  PRICE_SCALE,
  TIERS,
  USDC,
  capOf,
  calderFeeBps,
  claimCost,
  claimProceeds,
  eventClaimPrice,
  openPrice,
  skewSpread,
  tradingFee,
} from "@calder/core";
import {
  TOKEN_PROGRAM_ID,
  createAssociatedTokenAccountIdempotentInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import {
  ComputeBudgetProgram,
  Ed25519Program,
  PublicKey,
  SYSVAR_INSTRUCTIONS_PUBKEY,
  SystemProgram,
  Transaction,
} from "@solana/web3.js";
import type { SendOptions } from "@solana/web3.js";
import type { PrepareTxResponse } from "@/lib/types";
import { derivePda, getCalderProgram, invalidateReadCaches, u64Le, vaultValueAt } from "./calder";
import {
  getPerpAppSignerKeypair,
  getPredictionAppSignerKeypair,
  getServerConfig,
} from "./env";
import { fetchPolymarketSnapshot, signVenueUpdate } from "./polymarket";
import { submitSignedTransaction } from "./net";
import { ensureFreshPythPrice, getPythPriceAccount, readOnChainPythAccount } from "./pyth";

function ed25519VerifyIx(pubkey: PublicKey, messageBase64: string, signatureBase64: string) {
  return Ed25519Program.createInstructionWithPublicKey({
    publicKey: pubkey.toBytes(),
    message: Buffer.from(messageBase64, "base64"),
    signature: Buffer.from(signatureBase64, "base64"),
  });
}

function nextNonce(): bigint {
  return BigInt(Date.now()) * 1_000n + BigInt(Math.floor(Math.random() * 1_000));
}

async function resolveRiskGroups(
  program: Awaited<ReturnType<typeof getCalderProgram>>,
  roots: IdlTypes<Calder>["groupKey"][],
) {
  const found = new Map<string, PublicKey>();
  for (let key of roots) {
    const visited = new Set<string>();
    while (true) {
      let group: PublicKey;
      if (key.tag) {
        group = derivePda("group", Buffer.from([1]), Buffer.from(key.tag[0]));
      } else {
        const index = ["crypto", "metals", "fx", "equities"].findIndex(
          (name) => key.assetClass && name in key.assetClass[0],
        );
        if (index < 0) throw new Error("Unknown risk group");
        const payload = Buffer.alloc(32);
        payload[0] = index;
        group = derivePda("group", Buffer.from([0]), payload);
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
}

async function finalizePreparedTx(params: {
  tx: Transaction;
  owner: PublicKey;
  summary: Record<string, string | number>;
  targetAddress?: string;
  nonce?: string;
}): Promise<PrepareTxResponse> {
  const program = await getCalderProgram();
  const connection = program.provider.connection;
  const latest = await connection.getLatestBlockhashAndContext("confirmed");
  params.tx.feePayer = params.owner;
  params.tx.recentBlockhash = latest.value.blockhash;

  return {
    mode: "wallet",
    transactionBase64: params.tx.serialize({ requireAllSignatures: false, verifySignatures: false }).toString("base64"),
    summary: params.summary,
    targetAddress: params.targetAddress,
    nonce: params.nonce,
    blockhash: latest.value.blockhash,
    lastValidBlockHeight: latest.value.lastValidBlockHeight,
    minContextSlot: latest.context.slot,
  };
}

export async function prepareOpenPerpTx(input: {
  ownerStr: string;
  marketStr: string;
  side: "long" | "short";
  collateralUsd: number;
  sizeUsd?: number;
  leverage?: number;
  slippageBps?: number;
  autoRenew?: boolean;
}): Promise<PrepareTxResponse> {
  const cfg = getServerConfig();
  const owner = new PublicKey(input.ownerStr);
  const marketPubkey = new PublicKey(input.marketStr);
  const program = await getCalderProgram();

  const protocol = derivePda("protocol");
  const vault = derivePda("vault");
  const sharedReserve = derivePda("shared-reserve");

  const initialMarket = await program.account.perpMarket.fetch(marketPubkey);
  const initialFeed = await program.account.feed.fetch(initialMarket.feed);
  const pythRes = await ensureFreshPythPrice({ maxAgeSeconds: 1, expectedExponent: initialFeed.exponent });
  const [market, app, feed, vaultState] = await Promise.all([
    program.account.perpMarket.fetch(marketPubkey),
    program.account.app.fetch(initialMarket.app),
    program.account.feed.fetch(initialMarket.feed),
    program.account.vault.fetch(vault),
  ]);

  const appSignerKey = app.authorization && "signer" in app.authorization && app.authorization.signer?.[0];
  const signerKeypair = getPerpAppSignerKeypair();
  if (!signerKeypair || !appSignerKey || !appSignerKey.equals(signerKeypair.publicKey)) {
    throw new Error("Server is missing the authorized signer key for this Perp app");
  }

  const feedHex = Buffer.from(feed.pythFeedId).toString("hex");
  const oracle = await readOnChainPythAccount(pythRes.account, feedHex);
  if (!oracle || !oracle.verified || oracle.exponent !== feed.exponent || oracle.ageSeconds > 5 || oracle.price <= 0) {
    throw new Error("Unable to read the verified Pyth price used by this trade");
  }

  const resolvedSizeUsd = input.sizeUsd && input.sizeUsd > 0 ? input.sizeUsd : input.collateralUsd * (input.leverage ?? 1);
  const collateral = BigInt(Math.round(input.collateralUsd * Number(USDC)));
  const size = BigInt(Math.round(resolvedSizeUsd * Number(USDC)));
  const basePrice = oracle.priceMantissa;
  const minimumConf = (basePrice + 1_999n) / 2_000n;
  const conf = oracle.confMantissa > minimumConf ? oracle.confMantissa : minimumConf;
  const netBefore = BigInt(feed.longSize.toString()) - BigInt(feed.shortSize.toString());
  const netAfter = netBefore + (input.side === "long" ? size : -size);
  const vaultValue = vaultValueAt(vaultState, BigInt(Math.floor(Date.now() / 1000)));
  const feedNetCap = capOf(vaultValue, BigInt(feed.feedNetCapBps.toString()));
  const tier: 1 | 2 | 3 = "one" in (feed.tier as Record<string, unknown>) || "tier1" in (feed.tier as Record<string, unknown>)
    ? 1
    : "two" in (feed.tier as Record<string, unknown>) || "tier2" in (feed.tier as Record<string, unknown>)
      ? 2
      : 3;
  const skew = skewSpread(basePrice, TIERS[tier].maxSkewSpreadBps, netBefore, netAfter, feedNetCap);
  const quotePrice = openPrice(input.side, basePrice, conf, skew);
  const slippageBps = BigInt(Math.max(50, Math.min(500, Math.round(input.slippageBps ?? 200))));
  const autoRenew = input.autoRenew ?? true;
  const nonce = nextNonce();
  const expiresAt = BigInt(Math.floor(Date.now() / 1000) + 45);

  const approval = authorizePerp(cfg.network as Network, signerKeypair, {
    owner,
    market: marketPubkey,
    side: input.side,
    size,
    collateral,
    price: quotePrice,
    autoRenew,
    nonce,
    expiresAt,
  });

  const position = derivePda("cover", market.app.toBuffer(), owner.toBuffer(), u64Le(nonce));
  const escrow = derivePda("escrow", position.toBuffer());
  const fill = derivePda("fill", marketPubkey.toBuffer(), market.fills.toArrayLike(Buffer, "le", 8));
  const ownerUsdc = getAssociatedTokenAddressSync(vaultState.usdcMint, owner);

  const authIx = ed25519VerifyIx(signerKeypair.publicKey, approval.message, approval.signature);
  const bindTx = await program.methods
    .bindPosition(
      {
        side: input.side === "long" ? { long: {} } : { short: {} },
        size: new BN(size.toString()),
        collateral: new BN(collateral.toString()),
        price: new BN(quotePrice.toString()),
        slippageBps: new BN(slippageBps.toString()),
        autoRenew,
        nonce: new BN(nonce.toString()),
      },
      { autoRenew, expiresAt: new BN(expiresAt.toString()) },
    )
    .accountsStrict({
      owner,
      appAddress: null,
      protocol,
      app: market.app,
      backing: derivePda("backing", market.app.toBuffer()),
      market: marketPubkey,
      feed: market.feed,
      vault,
      sharedReserve,
      usdcMint: vaultState.usdcMint,
      position,
      escrow,
      fill,
      ownerUsdc,
      vaultTokens: vaultState.tokens,
      priceUpdate: pythRes.account,
      instructions: SYSVAR_INSTRUCTIONS_PUBKEY,
      tokenProgram: TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
    .preInstructions([ComputeBudgetProgram.setComputeUnitLimit({ units: 450_000 }), authIx])
    .transaction();

  return finalizePreparedTx({
    tx: bindTx,
    owner,
    summary: {
      action: `Open ${input.side.toUpperCase()} SOL-PERP`,
      sizeUsd: resolvedSizeUsd,
      collateralUsd: input.collateralUsd,
      quotePrice: Number(quotePrice) * 10 ** oracle.exponent,
      pythAccount: pythRes.account.toBase58(),
    },
    targetAddress: position.toBase58(),
    nonce: nonce.toString(),
  });
}

export async function prepareAdjustPerpTx(input: {
  ownerStr: string;
  positionStr: string;
  adjustment: "add" | "remove";
  amountUsd: number;
}): Promise<PrepareTxResponse> {
  const owner = new PublicKey(input.ownerStr);
  const positionPubkey = new PublicKey(input.positionStr);
  const program = await getCalderProgram();
  const position = await program.account.position.fetch(positionPubkey);
  if (!position.owner.equals(owner)) {
    throw new Error("Connected wallet does not own this position");
  }
  const amount = BigInt(Math.round(input.amountUsd * Number(USDC)));
  if (amount <= 0n) throw new Error("Enter an amount");

  const vault = derivePda("vault");
  const [feed, vaultState] = await Promise.all([
    program.account.feed.fetch(position.feed),
    program.account.vault.fetch(vault),
  ]);
  const pythRes = await ensureFreshPythPrice({ maxAgeSeconds: 1, expectedExponent: feed.exponent });
  const ownerUsdc = getAssociatedTokenAddressSync(vaultState.usdcMint, owner);
  const value = new BN(amount.toString());

  const tx = await program.methods
    .adjustPosition(input.adjustment === "add" ? { add: [value] } : { remove: [value] })
    .accountsStrict({
      owner,
      position: positionPubkey,
      app: position.app,
      backing: derivePda("backing", position.app.toBuffer()),
      market: position.market,
      feed: position.feed,
      vault,
      sharedReserve: derivePda("shared-reserve"),
      escrow: derivePda("escrow", positionPubkey.toBuffer()),
      ownerUsdc,
      vaultTokens: vaultState.tokens,
      priceUpdate: pythRes.account,
      tokenProgram: TOKEN_PROGRAM_ID,
    })
    .preInstructions([
      ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 }),
      createAssociatedTokenAccountIdempotentInstruction(owner, ownerUsdc, owner, vaultState.usdcMint),
    ])
    .transaction();

  return finalizePreparedTx({
    tx,
    owner,
    summary: {
      action: input.adjustment === "add" ? "Add margin" : "Remove margin",
      position: positionPubkey.toBase58(),
      amountUsd: input.amountUsd,
    },
    targetAddress: positionPubkey.toBase58(),
  });
}

export async function prepareClosePerpTx(input: {
  ownerStr: string;
  positionStr: string;
  sizeUsd?: number;
}): Promise<PrepareTxResponse> {
  const owner = new PublicKey(input.ownerStr);
  const positionPubkey = new PublicKey(input.positionStr);
  const program = await getCalderProgram();

  const position = await program.account.position.fetch(positionPubkey);
  if (!position.owner.equals(owner)) {
    throw new Error("Connected wallet does not own this position");
  }

  const vault = derivePda("vault");
  const sharedReserve = derivePda("shared-reserve");
  const [market, feed, vaultState] = await Promise.all([
    program.account.perpMarket.fetch(position.market),
    program.account.feed.fetch(position.feed),
    program.account.vault.fetch(vault),
  ]);

  const pythRes = await ensureFreshPythPrice({ maxAgeSeconds: 1, expectedExponent: feed.exponent });
  const ownerUsdc = getAssociatedTokenAddressSync(vaultState.usdcMint, owner);
  const fullSize = BigInt(position.size.toString());
  const requested = input.sizeUsd ? BigInt(Math.round(input.sizeUsd * Number(USDC))) : fullSize;
  if (requested <= 0n) throw new Error("Enter a size to close");
  const partial = requested < fullSize;

  const closeTx = await program.methods
    .closePosition(partial ? new BN(requested.toString()) : null, null, null)
    .accountsStrict({
      closer: owner,
      payer: owner,
      position: positionPubkey,
      app: position.app,
      backing: derivePda("backing", position.app.toBuffer()),
      market: position.market,
      feed: position.feed,
      vault,
      sharedReserve,
      escrow: derivePda("escrow", positionPubkey.toBuffer()),
      owner: position.owner,
      ownerUsdc,
      vaultTokens: vaultState.tokens,
      fill: derivePda("fill", position.market.toBuffer(), market.fills.toArrayLike(Buffer, "le", 8)),
      priceUpdate: pythRes.account,
      instructions: SYSVAR_INSTRUCTIONS_PUBKEY,
      tokenProgram: TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
    .preInstructions([
      ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 }),
      createAssociatedTokenAccountIdempotentInstruction(owner, ownerUsdc, owner, vaultState.usdcMint),
    ])
    .transaction();

  return finalizePreparedTx({
    tx: closeTx,
    owner,
    summary: {
      action: partial ? "Reduce SOL-PERP Position" : "Close SOL-PERP Position",
      position: positionPubkey.toBase58(),
      sizeUsd: Number(partial ? requested : fullSize) / Number(USDC),
    },
    targetAddress: positionPubkey.toBase58(),
  });
}

export async function prepareBindEventClaimTx(input: {
  ownerStr: string;
  marketStr: string;
  outcome: "yes" | "no";
  sharesUsd: number;
  slippageBps?: number;
}): Promise<PrepareTxResponse> {
  const cfg = getServerConfig();
  const owner = new PublicKey(input.ownerStr);
  const marketPubkey = new PublicKey(input.marketStr);
  const program = await getCalderProgram();

  const protocol = derivePda("protocol");
  const vault = derivePda("vault");
  const sharedReserve = derivePda("shared-reserve");

  const market = await program.account.eventMarket.fetch(marketPubkey);
  const [app, vaultState, polySnap] = await Promise.all([
    program.account.app.fetch(market.app),
    program.account.vault.fetch(vault),
    fetchPolymarketSnapshot(market.venueMarket),
  ]);

  const appSignerKey = app.authorization && "signer" in app.authorization && app.authorization.signer?.[0];
  const appSigner = getPredictionAppSignerKeypair();
  if (!appSigner || !appSignerKey || !appSignerKey.equals(appSigner.publicKey)) {
    throw new Error("Server is missing the authorized signer key for this Prediction app");
  }

  const venueUpdate = await signVenueUpdate(polySnap);
  const shares = BigInt(Math.round(input.sharesUsd * Number(USDC)));
  const appBacking = BigInt(app.ledger.backing.toString());
  const capLimit =
    appBacking > 0n
      ? (appBacking * 3n * EVENT_LIMITS.perMarketCapBps) / 20_000n
      : 2_000n * USDC;
  const quoted = eventClaimPrice({
    trade: "buy",
    outcome: input.outcome,
    bid: polySnap.bidUnits,
    ask: polySnap.askUnits,
    exposure: BigInt(market.capacity.capacityUsed.toString()),
    exposureCap: capLimit > 0n ? capLimit : 2_000n * USDC,
  });

  const baseCost = claimCost(shares, quoted.price);
  const calderFee = tradingFee(baseCost, calderFeeBps("event", null));
  const appFee = tradingFee(baseCost, BigInt(app.feeBps.toString()));
  const totalBaseCost = baseCost + calderFee + appFee;
  const slippageBps = BigInt(Math.max(100, Math.min(800, Math.round(input.slippageBps ?? 350))));
  const maxCost = totalBaseCost + (totalBaseCost * slippageBps) / 10_000n;
  const boundedMaxCost = maxCost >= shares ? shares : maxCost;
  const nonce = nextNonce();
  const expiresAt = BigInt(Math.floor(Date.now() / 1000) + 45);

  const approval = authorizeClaim(cfg.network as Network, appSigner, {
    owner,
    market: marketPubkey,
    outcome: input.outcome,
    shares,
    maxCost: boundedMaxCost,
    nonce,
    expiresAt,
  });

  const claimPubkey = derivePda("cover", market.app.toBuffer(), owner.toBuffer(), u64Le(nonce));
  const fill = derivePda("fill", marketPubkey.toBuffer(), market.fills.toArrayLike(Buffer, "le", 8));
  const groups = await resolveRiskGroups(program, [
    market.group,
    ...market.tags.map((tag) => ({ tag: [tag] } as IdlTypes<Calder>["groupKey"])),
  ]);

  const appIx = ed25519VerifyIx(appSigner.publicKey, approval.message, approval.signature);
  const relayKey = new PublicKey(venueUpdate.signer);
  const relayIx = ed25519VerifyIx(relayKey, venueUpdate.message, venueUpdate.signature);

  const bindTx = await program.methods
    .bindEventClaim(
      {
        outcome: input.outcome === "yes" ? { yes: {} } : { no: {} },
        shares: new BN(shares.toString()),
        maxCost: new BN(boundedMaxCost.toString()),
        nonce: new BN(nonce.toString()),
      },
      {
        venue: venueUpdate.update.venue,
        venueMarket: venueUpdate.update.venueMarket,
        bid: new BN(venueUpdate.update.bid),
        ask: new BN(venueUpdate.update.ask),
        bidDepth: new BN(venueUpdate.update.bidDepth),
        askDepth: new BN(venueUpdate.update.askDepth),
        readAt: new BN(venueUpdate.update.readAt),
      },
      { expiresAt: new BN(expiresAt.toString()) },
    )
    .accountsStrict({
      owner,
      appAddress: null,
      protocol,
      app: market.app,
      backing: derivePda("backing", market.app.toBuffer()),
      market: marketPubkey,
      relayer: derivePda("relayer", relayKey.toBuffer()),
      vault,
      sharedReserve,
      claim: claimPubkey,
      fill,
      ownerUsdc: getAssociatedTokenAddressSync(vaultState.usdcMint, owner),
      vaultTokens: vaultState.tokens,
      instructions: SYSVAR_INSTRUCTIONS_PUBKEY,
      tokenProgram: TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
    .remainingAccounts(groups)
    .preInstructions([ComputeBudgetProgram.setComputeUnitLimit({ units: 450_000 }), appIx, relayIx])
    .transaction();

  return finalizePreparedTx({
    tx: bindTx,
    owner,
    summary: {
      action: `Buy ${input.outcome.toUpperCase()} Claim`,
      sharesUsd: input.sharesUsd,
      quotePrice: Number(quoted.price) / Number(PRICE_SCALE),
      maxCostUsd: Number(boundedMaxCost) / Number(USDC),
    },
    targetAddress: claimPubkey.toBase58(),
    nonce: nonce.toString(),
  });
}

export async function prepareSellEventClaimTx(input: {
  ownerStr: string;
  claimStr: string;
  sharesUsd?: number;
  slippageBps?: number;
}): Promise<PrepareTxResponse> {
  const owner = new PublicKey(input.ownerStr);
  const claimPubkey = new PublicKey(input.claimStr);
  const program = await getCalderProgram();
  const vault = derivePda("vault");

  const claim = await program.account.claim.fetch(claimPubkey);
  if (!claim.owner.equals(owner)) {
    throw new Error("Connected wallet does not own this claim");
  }
  const market = await program.account.eventMarket.fetch(claim.market);
  const [app, vaultState, polySnap] = await Promise.all([
    program.account.app.fetch(claim.app),
    program.account.vault.fetch(vault),
    fetchPolymarketSnapshot(market.venueMarket),
  ]);

  const held = BigInt(claim.shares.toString());
  const requested = input.sharesUsd ? BigInt(Math.round(input.sharesUsd * Number(USDC))) : held;
  const shares = requested > held ? held : requested;
  if (shares <= 0n) throw new Error("Enter shares to sell");

  const outcome: "yes" | "no" = "yes" in (claim.outcome as Record<string, unknown>) ? "yes" : "no";
  const venueUpdate = await signVenueUpdate(polySnap);
  const appBacking = BigInt(app.ledger.backing.toString());
  const capLimit = appBacking > 0n ? (appBacking * 3n * EVENT_LIMITS.perMarketCapBps) / 20_000n : 2_000n * USDC;
  const quoted = eventClaimPrice({
    trade: "sell",
    outcome,
    bid: polySnap.bidUnits,
    ask: polySnap.askUnits,
    exposure: BigInt(market.capacity.capacityUsed.toString()),
    exposureCap: capLimit > 0n ? capLimit : 2_000n * USDC,
  });
  const proceeds = claimProceeds(shares, quoted.price);
  const slippageBps = BigInt(Math.max(100, Math.min(800, Math.round(input.slippageBps ?? 350))));
  const minProceeds = proceeds - (proceeds * slippageBps) / 10_000n;

  const groups = await resolveRiskGroups(program, [
    market.group,
    ...market.tags.map((tag) => ({ tag: [tag] } as IdlTypes<Calder>["groupKey"])),
  ]);
  const relayKey = new PublicKey(venueUpdate.signer);
  const relayIx = ed25519VerifyIx(relayKey, venueUpdate.message, venueUpdate.signature);
  const ownerUsdc = getAssociatedTokenAddressSync(vaultState.usdcMint, owner);

  const tx = await program.methods
    .sellEventClaim(new BN(shares.toString()), new BN(minProceeds.toString()), {
      venue: venueUpdate.update.venue,
      venueMarket: venueUpdate.update.venueMarket,
      bid: new BN(venueUpdate.update.bid),
      ask: new BN(venueUpdate.update.ask),
      bidDepth: new BN(venueUpdate.update.bidDepth),
      askDepth: new BN(venueUpdate.update.askDepth),
      readAt: new BN(venueUpdate.update.readAt),
    })
    .accountsStrict({
      owner,
      claim: claimPubkey,
      app: claim.app,
      backing: derivePda("backing", claim.app.toBuffer()),
      market: claim.market,
      relayer: derivePda("relayer", relayKey.toBuffer()),
      vault,
      sharedReserve: derivePda("shared-reserve"),
      fill: derivePda("fill", claim.market.toBuffer(), market.fills.toArrayLike(Buffer, "le", 8)),
      ownerUsdc,
      vaultTokens: vaultState.tokens,
      instructions: SYSVAR_INSTRUCTIONS_PUBKEY,
      tokenProgram: TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
    .remainingAccounts(groups)
    .preInstructions([
      ComputeBudgetProgram.setComputeUnitLimit({ units: 450_000 }),
      createAssociatedTokenAccountIdempotentInstruction(owner, ownerUsdc, owner, vaultState.usdcMint),
      relayIx,
    ])
    .transaction();

  return finalizePreparedTx({
    tx,
    owner,
    summary: {
      action: `Sell ${outcome.toUpperCase()} Claim`,
      sharesUsd: Number(shares) / Number(USDC),
      quotePrice: Number(quoted.price) / Number(PRICE_SCALE),
      minProceedsUsd: Number(minProceeds) / Number(USDC),
    },
    targetAddress: claimPubkey.toBase58(),
  });
}

export async function prepareRedeemClaimTx(input: {
  ownerStr: string;
  claimStr: string;
}): Promise<PrepareTxResponse> {
  const owner = new PublicKey(input.ownerStr);
  const claimPubkey = new PublicKey(input.claimStr);
  const program = await getCalderProgram();
  const vault = derivePda("vault");

  const [claim, vaultState] = await Promise.all([
    program.account.claim.fetch(claimPubkey),
    program.account.vault.fetch(vault),
  ]);
  if (!claim.owner.equals(owner)) {
    throw new Error("Connected wallet does not own this claim");
  }

  const ownerUsdc = getAssociatedTokenAddressSync(vaultState.usdcMint, owner);
  const tx = await program.methods
    .redeemClaim()
    .accountsStrict({
      owner,
      claim: claimPubkey,
      market: claim.market,
      vault,
      ownerUsdc,
      vaultTokens: vaultState.tokens,
      tokenProgram: TOKEN_PROGRAM_ID,
    })
    .preInstructions([createAssociatedTokenAccountIdempotentInstruction(owner, ownerUsdc, owner, vaultState.usdcMint)])
    .transaction();

  return finalizePreparedTx({
    tx,
    owner,
    summary: {
      action: "Redeem Prediction Claim",
      claim: claimPubkey.toBase58(),
    },
    targetAddress: claimPubkey.toBase58(),
  });
}

export async function prepareVaultActionTx(input: {
  action: "deposit_lp" | "request_lp_withdraw" | "cancel_lp_withdraw" | "deposit_backing" | "request_backing_withdraw" | "cancel_backing_withdraw";
  ownerStr: string;
  amountUsd?: number;
  shares?: number;
  minAmountUsd?: number | null;
  appAddressStr?: string;
  requestAddressStr?: string;
}): Promise<PrepareTxResponse> {
  const owner = new PublicKey(input.ownerStr);
  const program = await getCalderProgram();
  const vault = derivePda("vault");
  const sharedReserve = derivePda("shared-reserve");
  const vaultState = await program.account.vault.fetch(vault);
  const ownerUsdc = getAssociatedTokenAddressSync(vaultState.usdcMint, owner);
  const ownerShares = getAssociatedTokenAddressSync(vaultState.shareMint, owner);

  if (input.action === "deposit_lp") {
    const units = BigInt(Math.round((input.amountUsd ?? 0) * Number(USDC)));
    if (units <= 0n) throw new Error("Deposit amount must be positive");
    const tx = await program.methods
      .deposit(new BN(units.toString()))
      .accountsStrict({
        owner,
        vault,
        sharedReserve,
        vaultTokens: vaultState.tokens,
        shareMint: vaultState.shareMint,
        ownerUsdc,
        ownerShares,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .preInstructions([createAssociatedTokenAccountIdempotentInstruction(owner, ownerShares, owner, vaultState.shareMint)])
      .transaction();

    return finalizePreparedTx({
      tx,
      owner,
      summary: { action: "Deposit USDC to Shared Vault", amountUsd: input.amountUsd ?? 0 },
    });
  }

  if (input.action === "request_lp_withdraw") {
    const rawShares = BigInt(Math.round((input.shares ?? 0) * 1_000_000));
    if (rawShares <= 0n) throw new Error("Withdrawal shares must be positive");
    const minOut = input.minAmountUsd && input.minAmountUsd > 0 ? new BN(Math.round(input.minAmountUsd * Number(USDC))) : null;
    const requestPda = derivePda("withdrawal", vault.toBuffer(), vaultState.queue.nextId.toArrayLike(Buffer, "le", 8));
    const tx = await program.methods
      .requestWithdrawal(new BN(rawShares.toString()), minOut)
      .accountsStrict({
        owner,
        vault,
        ownerShares,
        lockedShares: vaultState.lockedShares,
        request: requestPda,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .transaction();

    return finalizePreparedTx({
      tx,
      owner,
      summary: { action: "Queue Vault Share Withdrawal", shares: input.shares ?? 0 },
      targetAddress: requestPda.toBase58(),
    });
  }

  if (input.action === "cancel_lp_withdraw") {
    if (!input.requestAddressStr) throw new Error("Missing withdrawal request address");
    const requestPubkey = new PublicKey(input.requestAddressStr);
    const tx = await program.methods
      .cancelWithdrawal()
      .accountsStrict({
        owner,
        vault,
        request: requestPubkey,
        lockedShares: vaultState.lockedShares,
        ownerShares,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .transaction();

    return finalizePreparedTx({
      tx,
      owner,
      summary: { action: "Cancel Vault Withdrawal", request: requestPubkey.toBase58() },
      targetAddress: requestPubkey.toBase58(),
    });
  }

  if (!input.appAddressStr) throw new Error("Missing app address for backing action");
  const appPubkey = new PublicKey(input.appAddressStr);
  const backingPubkey = derivePda("backing", appPubkey.toBuffer());
  const backingState = await program.account.backing.fetch(backingPubkey);
  const ownerBackingTokens = getAssociatedTokenAddressSync(backingState.mint, owner);

  if (input.action === "deposit_backing") {
    const units = BigInt(Math.round((input.amountUsd ?? 0) * Number(USDC)));
    if (units <= 0n) throw new Error("Backing amount must be positive");
    const tx = await program.methods
      .depositBacking(new BN(units.toString()))
      .accountsStrict({
        owner,
        app: appPubkey,
        backing: backingPubkey,
        backingMint: backingState.mint,
        vault,
        sharedReserve,
        vaultTokens: vaultState.tokens,
        ownerUsdc,
        ownerTokens: ownerBackingTokens,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .preInstructions([createAssociatedTokenAccountIdempotentInstruction(owner, ownerBackingTokens, owner, backingState.mint)])
      .transaction();

    return finalizePreparedTx({
      tx,
      owner,
      summary: { action: "Deposit App First-Loss Backing", amountUsd: input.amountUsd ?? 0, app: appPubkey.toBase58() },
    });
  }

  if (input.action === "request_backing_withdraw") {
    const rawTokens = BigInt(Math.round((input.shares ?? 0) * 1_000_000));
    if (rawTokens <= 0n) throw new Error("Withdrawal amount must be positive");
    const minOut = input.minAmountUsd && input.minAmountUsd > 0 ? new BN(Math.round(input.minAmountUsd * Number(USDC))) : null;
    const requestPda = derivePda("withdrawal", backingPubkey.toBuffer(), backingState.queue.nextId.toArrayLike(Buffer, "le", 8));
    const tx = await program.methods
      .requestBackingWithdrawal(new BN(rawTokens.toString()), minOut)
      .accountsStrict({
        owner,
        backing: backingPubkey,
        ownerTokens: ownerBackingTokens,
        lockedBacking: backingState.lockedTokens,
        request: requestPda,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .transaction();

    return finalizePreparedTx({
      tx,
      owner,
      summary: { action: "Queue App Backing Withdrawal", shares: input.shares ?? 0 },
      targetAddress: requestPda.toBase58(),
    });
  }

  if (!input.requestAddressStr) throw new Error("Missing backing withdrawal request address");
  const requestPubkey = new PublicKey(input.requestAddressStr);
  const tx = await program.methods
    .cancelBackingWithdrawal()
    .accountsStrict({
      owner,
      backing: backingPubkey,
      request: requestPubkey,
      lockedBacking: backingState.lockedTokens,
      ownerTokens: ownerBackingTokens,
      tokenProgram: TOKEN_PROGRAM_ID,
    })
    .transaction();

  return finalizePreparedTx({
    tx,
    owner,
    summary: { action: "Cancel Backing Withdrawal", request: requestPubkey.toBase58() },
    targetAddress: requestPubkey.toBase58(),
  });
}

export async function broadcastSignedClientTx(
  signedTransactionBase64: string,
  minContextSlot?: number,
  lastValidBlockHeight?: number,
): Promise<{ signature: string }> {
  const raw = Buffer.from(signedTransactionBase64, "base64");
  const tx = Transaction.from(raw);
  const sigBytes = tx.signature;
  if (!sigBytes || sigBytes.every((b) => b === 0)) {
    throw new Error("Signed transaction does not contain a valid signature");
  }
  const pythAccount = getPythPriceAccount();
  const usesPythAccount = tx.compileMessage().staticAccountKeys.some((key) => key.equals(pythAccount));
  const program = await getCalderProgram();
  const connection = program.provider.connection;
  if (lastValidBlockHeight !== undefined) {
    const currentBlockHeight = await connection.getBlockHeight("confirmed");
    if (currentBlockHeight > lastValidBlockHeight) {
      throw new Error("This transaction expired before broadcast. Please prepare it again.");
    }
  }
  if (usesPythAccount) {
    await ensureFreshPythPrice({ maxAgeSeconds: 1, expectedExponent: -8 });
  }

  if (lastValidBlockHeight !== undefined) {
    const currentBlockHeight = await connection.getBlockHeight("confirmed");
    if (currentBlockHeight > lastValidBlockHeight) {
      throw new Error("This transaction expired before broadcast. Please prepare it again.");
    }
  }

  const signature = utils.bytes.bs58.encode(sigBytes);
  const submitOptions: SendOptions = {
    preflightCommitment: "confirmed",
    ...(minContextSlot === undefined ? {} : { minContextSlot }),
  };
  try {
    await submitSignedTransaction(connection, raw, signature, "confirmed", submitOptions, lastValidBlockHeight);
  } catch (error) {
    const errorText = error instanceof Error ? error.message : String(error);
    const blockhashUnavailable = /blockhash not found/i.test(errorText);
    if (!blockhashUnavailable || lastValidBlockHeight === undefined) throw error;

    const currentBlockHeight = await connection.getBlockHeight("confirmed");
    if (currentBlockHeight > lastValidBlockHeight) {
      throw new Error("This transaction expired before broadcast. Please prepare it again.");
    }

    // Some RPC preflight backends do not have the fetched confirmed blockhash in
    // their local bank yet. If the blockhash is still within its validity window,
    // relay it once without simulation and rely on on-chain confirmation/errors.
    await submitSignedTransaction(
      connection,
      raw,
      signature,
      "confirmed",
      { ...submitOptions, skipPreflight: true, maxRetries: 3 },
      lastValidBlockHeight,
    );
  }
  invalidateReadCaches();
  return { signature };
}
