import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { setTimeout as delay } from "node:timers/promises";
import { Wallet } from "@coral-xyz/anchor";
import { pythPriceSource } from "@calder/sdk";
import { Keypair, PublicKey, SYSVAR_CLOCK_PUBKEY } from "@solana/web3.js";
import type { Signer, VersionedTransaction } from "@solana/web3.js";
import { getPythPayerKeypair, getServerConfig } from "./env";
import { CalderRpcConnection, getRpcConnection, resilientFetch, submitSignedTransaction } from "./net";

const { PythSolanaReceiver } = createRequire(import.meta.url)(
  "@pythnetwork/pyth-solana-receiver",
) as typeof import("@pythnetwork/pyth-solana-receiver");

const PYTH_RECEIVER_PROGRAM = new PublicKey("rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ");
const PRICE_UPDATE_V2_DISC = createHash("sha256").update("account:PriceUpdateV2").digest().subarray(0, 8);

export interface PythOracleReading {
  price: number;
  conf: number;
  publishTime: number;
  ageSeconds: number;
  account: string;
  exponent: number;
  status: "live" | "stale" | "unavailable";
  onChainPrice: number;
  onChainPublishTime: number;
  onChainAgeSeconds: number;
}

let inFlightPublish: Promise<{ account: PublicKey; signatures: string[]; publishTime: number }> | null = null;
let lastPublishedTime = 0;

export function getPythPriceAccount(feedIdHex?: string, shardOverride?: number): PublicKey {
  const cfg = getServerConfig();
  const feedId = (feedIdHex ?? cfg.pythFeedId).replace(/^0x/i, "").toLowerCase();
  const shard = shardOverride ?? cfg.pythShard;
  const payer = getPythPayerKeypair();
  const dummyWallet = new Wallet(payer ?? Keypair.generate());
  const receiver = new PythSolanaReceiver({
    connection: getRpcConnection(),
    wallet: dummyWallet,
    treasuryId: 0,
  });
  return receiver.getPriceFeedAccountAddress(shard, feedId);
}

export async function fetchHermesLatestPrice(feedIdHex?: string): Promise<{
  price: number;
  conf: number;
  publishTime: number;
  exponent: number;
  binaryBase64: string;
}> {
  const cfg = getServerConfig();
  if (!cfg.pythApiKey) {
    throw new Error("PYTH_API_KEY is not configured in root .env");
  }
  const feedId = (feedIdHex ?? cfg.pythFeedId).replace(/^0x/i, "").toLowerCase();
  const url = new URL("https://pyth.dourolabs.app/hermes/v2/updates/price/latest");
  url.searchParams.set("ids[]", feedId);
  url.searchParams.set("encoding", "base64");

  const response = await resilientFetch(url, {
    headers: { authorization: `Bearer ${cfg.pythApiKey}` },
    timeoutMs: 6_000,
  });
  if (!response.ok) {
    throw new Error(`Pyth Hermes returned HTTP ${response.status}`);
  }
  const payload = (await response.json()) as {
    binary?: { encoding?: unknown; data?: unknown };
    parsed?: Array<{
      id?: string;
      price?: { price?: string; conf?: string; expo?: number; publish_time?: number };
    }>;
  };
  const entry = payload.parsed?.[0];
  const binaryBase64 = Array.isArray(payload.binary?.data) ? payload.binary.data[0] : undefined;
  if (!entry?.price || typeof binaryBase64 !== "string") {
    throw new Error("Invalid Pyth Hermes payload");
  }
  const expo = Number(entry.price.expo ?? -8);
  const scale = 10 ** Math.abs(expo);
  const rawPrice = Number(entry.price.price);
  const rawConf = Number(entry.price.conf);
  const publishTime = Number(entry.price.publish_time);
  return {
    price: expo < 0 ? rawPrice / scale : rawPrice * 10 ** expo,
    conf: expo < 0 ? rawConf / scale : rawConf * 10 ** expo,
    publishTime,
    exponent: expo,
    binaryBase64,
  };
}

export async function readOnChainPythAccount(accountAddress: PublicKey, expectedFeedIdHex?: string): Promise<{
  price: number;
  conf: number;
  priceMantissa: bigint;
  confMantissa: bigint;
  exponent: number;
  publishTime: number;
  ageSeconds: number;
  verified: boolean;
} | null> {
  const cfg = getServerConfig();
  const expectedFeed = Buffer.from((expectedFeedIdHex ?? cfg.pythFeedId).replace(/^0x/i, "").toLowerCase(), "hex");
  const connection = getRpcConnection("processed");
  const infos = await connection.getMultipleAccountsInfo([SYSVAR_CLOCK_PUBKEY, accountAddress], "processed");
  const clock = infos[0];
  const account = infos[1];
  if (!clock || clock.data.length < 40 || !account || !account.owner.equals(PYTH_RECEIVER_PROGRAM) || account.data.length < 101) {
    return null;
  }
  const data = account.data;
  if (!data.subarray(0, 8).equals(PRICE_UPDATE_V2_DISC) || !data.subarray(41, 73).equals(expectedFeed)) {
    return null;
  }
  const nowSec = Number(clock.data.readBigInt64LE(32));
  const verified = data[40] === 1;
  const priceMantissa = data.readBigInt64LE(73);
  const confMantissa = data.readBigUInt64LE(81);
  const exponent = data.readInt32LE(89);
  const publishTime = Number(data.readBigInt64LE(93));
  const factor = exponent < 0 ? 10 ** Math.abs(exponent) : 10 ** exponent;
  const rawPrice = Number(priceMantissa);
  const rawConf = Number(confMantissa);
  const price = exponent < 0 ? rawPrice / factor : rawPrice * factor;
  const conf = exponent < 0 ? rawConf / factor : rawConf * factor;
  return {
    price,
    conf,
    priceMantissa,
    confMantissa,
    exponent,
    publishTime,
    ageSeconds: Math.max(0, nowSec - publishTime),
    verified,
  };
}

export async function readLivePythOracle(expectedExponent = -8, feedIdHex?: string): Promise<PythOracleReading> {
  const cfg = getServerConfig();
  const account = getPythPriceAccount(feedIdHex);
  const [onChainResult, hermesResult] = await Promise.allSettled([
    readOnChainPythAccount(account, feedIdHex ?? cfg.pythFeedId),
    fetchHermesLatestPrice(feedIdHex ?? cfg.pythFeedId),
  ]);

  const onChain = onChainResult.status === "fulfilled" ? onChainResult.value : null;
  const hermes = hermesResult.status === "fulfilled" ? hermesResult.value : null;
  const nowSec = Math.floor(Date.now() / 1000);

  if (onChain && onChain.verified && onChain.ageSeconds <= 5) {
    return {
      price: onChain.price,
      conf: onChain.conf,
      publishTime: onChain.publishTime,
      ageSeconds: onChain.ageSeconds,
      account: account.toBase58(),
      exponent: onChain.exponent,
      status: "live",
      onChainPrice: onChain.price,
      onChainPublishTime: onChain.publishTime,
      onChainAgeSeconds: onChain.ageSeconds,
    };
  }

  if (hermes) {
    return {
      price: hermes.price,
      conf: hermes.conf,
      publishTime: hermes.publishTime,
      ageSeconds: Math.max(0, nowSec - hermes.publishTime),
      account: account.toBase58(),
      exponent: hermes.exponent,
      status: "live",
      onChainPrice: onChain?.price ?? hermes.price,
      onChainPublishTime: onChain?.publishTime ?? 0,
      onChainAgeSeconds: onChain?.ageSeconds ?? 9_999,
    };
  }

  if (onChain) {
    return {
      price: onChain.price,
      conf: onChain.conf,
      publishTime: onChain.publishTime,
      ageSeconds: onChain.ageSeconds,
      account: account.toBase58(),
      exponent: onChain.exponent,
      status: onChain.verified && onChain.ageSeconds <= 5 ? "live" : "stale",
      onChainPrice: onChain.price,
      onChainPublishTime: onChain.publishTime,
      onChainAgeSeconds: onChain.ageSeconds,
    };
  }

  return {
    price: 0,
    conf: 0,
    publishTime: 0,
    ageSeconds: 9_999,
    account: account.toBase58(),
    exponent: expectedExponent,
    status: "unavailable",
    onChainPrice: 0,
    onChainPublishTime: 0,
    onChainAgeSeconds: 9_999,
  };
}

async function publishFreshPythOnce(
  maxAgeSeconds: number,
  expectedExponent: number,
): Promise<{ account: PublicKey; signatures: string[]; publishTime: number }> {
  const cfg = getServerConfig();
  const payer = getPythPayerKeypair();
  if (!payer) throw new Error("Pyth payer keypair is not configured on the server");
  if (!cfg.pythApiKey) throw new Error("PYTH_API_KEY is missing from .env");

  const account = getPythPriceAccount(cfg.pythFeedId, cfg.pythShard);
  const existing = await readOnChainPythAccount(account, cfg.pythFeedId);
  if (existing && existing.verified && existing.ageSeconds <= maxAgeSeconds) {
    return { account, signatures: [], publishTime: existing.publishTime };
  }

  const wallet = new Wallet(payer);
  const buildConnection = new CalderRpcConnection(cfg.rpcUrl, "confirmed", cfg.rpcWsUrl);
  const lookupTable = cfg.pythLookupTable
    ? (await buildConnection.getAddressLookupTable(cfg.pythLookupTable)).value ?? undefined
    : undefined;
  const receiver = new PythSolanaReceiver({ connection: buildConnection, wallet, treasuryId: 0 });
  const verifyPrice = pythPriceSource(buildConnection, {
    feedId: Buffer.from(cfg.pythFeedId, "hex"),
    exponent: expectedExponent,
    accounts: [account],
    maxAgeSeconds: 5,
    attempts: 6,
  });

  for (let round = 0; round < 3; round++) {
    const [hermes] = await Promise.all([
      fetchHermesLatestPrice(cfg.pythFeedId),
      buildConnection.getLatestBlockhash("confirmed"),
    ]);
    const age = Math.floor(Date.now() / 1000) - hermes.publishTime;
    if (age > 4) {
      await delay(250);
      continue;
    }
    if (hermes.publishTime <= lastPublishedTime) {
      const latestOnChain = await readOnChainPythAccount(account, cfg.pythFeedId);
      if (latestOnChain && latestOnChain.verified && latestOnChain.ageSeconds <= maxAgeSeconds + 1) {
        return { account, signatures: [], publishTime: latestOnChain.publishTime };
      }
    }

    const builder = receiver.newTransactionBuilder({ closeUpdateAccounts: true }, lookupTable);
    await builder.addUpdatePriceFeed([hermes.binaryBase64], cfg.pythShard);
    const txs: Array<{ tx: VersionedTransaction; signers: Signer[] }> =
      await builder.buildVersionedTransactions({ computeUnitPriceMicroLamports: 15_000 });

    const signatures: string[] = [];
    for (let i = 0; i < txs.length; i++) {
      const item = txs[i]!;
      item.tx.sign([payer, ...item.signers]);
      const sigBytes = item.tx.signatures[0];
      if (!sigBytes) throw new Error("Failed to sign Pyth update transaction");
      const { bs58 } = (await import("@coral-xyz/anchor")).utils.bytes;
      const sig = bs58.encode(sigBytes);
      const txCommitment = i === txs.length - 1 ? "processed" : "confirmed";
      await submitSignedTransaction(buildConnection, Buffer.from(item.tx.serialize()), sig, txCommitment, {
        preflightCommitment: "processed",
      });
      signatures.push(sig);
    }

    lastPublishedTime = hermes.publishTime;
    await verifyPrice();
    return { account, signatures, publishTime: hermes.publishTime };
  }

  throw new Error("Unable to publish a fresh Pyth update within retry limit");
}

export async function ensureFreshPythPrice(options?: {
  maxAgeSeconds?: number;
  expectedExponent?: number;
}): Promise<{ account: PublicKey; signatures: string[]; publishTime: number }> {
  const maxAgeSeconds = options?.maxAgeSeconds ?? 1;
  const expectedExponent = options?.expectedExponent ?? -8;
  if (!inFlightPublish) {
    inFlightPublish = publishFreshPythOnce(maxAgeSeconds, expectedExponent).finally(() => {
      inFlightPublish = null;
    });
  }
  return inFlightPublish;
}
