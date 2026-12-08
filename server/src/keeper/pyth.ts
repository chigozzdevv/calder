import { createRequire } from "node:module";
import type { AnchorProvider, Wallet } from "@coral-xyz/anchor";
import { PublicKey } from "@solana/web3.js";
import type { Signer, VersionedTransaction } from "@solana/web3.js";
import { requireEnv } from "../common/config.ts";
import { PythBuildConnection } from "../oracle/build-connection.ts";

// Use the CommonJS entry because the Pyth SDK's ESM dependency has an extensionless import.
const { PythSolanaReceiver } = createRequire(import.meta.url)("@pythnetwork/pyth-solana-receiver") as typeof import("@pythnetwork/pyth-solana-receiver");

const HERMES = "https://pyth.dourolabs.app/hermes/v2/updates/price/latest";

export type PythQuote = { feedId: string; price: bigint; exponent: number; publishTime: number; update: string };

export async function latestPrice(feedId: string): Promise<PythQuote> {
  const url = new URL(HERMES);
  url.searchParams.set("ids[]", feedId);
  url.searchParams.set("encoding", "base64");
  const response = await fetch(url, {
    headers: { authorization: `Bearer ${requireEnv("PYTH_API_KEY")}` },
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) throw new Error(`Pyth Hermes returned HTTP ${response.status}`);
  const body = await response.json() as {
    binary?: { data?: string[] };
    parsed?: { id: string; price: { price: string; expo: number; publish_time: number } }[];
  };
  const parsed = body.parsed?.find((entry) => entry.id === feedId);
  const update = body.binary?.data?.[0];
  if (!parsed || !update) throw new Error(`Pyth Hermes returned no update for ${feedId}`);
  return {
    feedId,
    price: BigInt(parsed.price.price),
    exponent: parsed.price.expo,
    publishTime: parsed.price.publish_time,
    update,
  };
}

// Write the update to the shared Pyth price account that Calder trades read, and return that account.
export async function postPrice(provider: AnchorProvider, quote: PythQuote): Promise<PublicKey> {
  const shard = Number(requireEnv("CALDER_PYTH_SHARD"));
  const connection = new PythBuildConnection(provider.connection.rpcEndpoint, "confirmed");
  const lookupAddress = process.env.CALDER_PYTH_LOOKUP_TABLE;
  const lookupTable = lookupAddress
    ? (await connection.getAddressLookupTable(new PublicKey(lookupAddress))).value ?? undefined
    : undefined;
  const receiver = new PythSolanaReceiver({ connection, wallet: provider.wallet as Wallet, treasuryId: 0 });
  const builder = receiver.newTransactionBuilder({ closeUpdateAccounts: true }, lookupTable);
  await builder.addUpdatePriceFeed([quote.update], shard);
  const account = builder.getPriceUpdateAccount(`0x${quote.feedId}`);
  const transactions: { tx: VersionedTransaction; signers: Signer[] }[] =
    await builder.buildVersionedTransactions({ computeUnitPriceMicroLamports: 10_000 });
  for (const [index, { tx, signers }] of transactions.entries()) {
    const last = index === transactions.length - 1;
    await provider.sendAndConfirm!(tx, signers, {
      commitment: last ? "processed" : "confirmed",
      preflightCommitment: "processed",
    });
  }
  return account;
}
