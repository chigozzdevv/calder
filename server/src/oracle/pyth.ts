import { createRequire } from "node:module";
import { setTimeout as delay } from "node:timers/promises";
import { Wallet } from "@coral-xyz/anchor";
import { createCalder, pythPriceSource } from "@calder/sdk";
import { PublicKey } from "@solana/web3.js";
import type { Signer, VersionedTransaction } from "@solana/web3.js";
import { network, requireEnv } from "../common/config.ts";
import { pda } from "../common/rpc.ts";
import { loadKeypair } from "../common/signer.ts";
import { PythBuildConnection } from "./build-connection.ts";

// Use the CommonJS entry because the Pyth SDK's ESM dependency has an extensionless import.
const { PythSolanaReceiver } = createRequire(import.meta.url)("@pythnetwork/pyth-solana-receiver") as typeof import("@pythnetwork/pyth-solana-receiver");

const feedId = requireEnv("CALDER_PYTH_FEED_ID").replace(/^0x/, "").toLowerCase();
const shard = Number(requireEnv("CALDER_PYTH_SHARD"));
if (!/^[a-f0-9]{64}$/.test(feedId) || !Number.isInteger(shard) || shard < 1 || shard > 65_535) {
  throw new Error("Set a valid CALDER_PYTH_FEED_ID and nonzero CALDER_PYTH_SHARD");
}

const apiKey = requireEnv("PYTH_API_KEY");
const cluster = network();
const genesis = { devnet: "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG", mainnet: "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp" };
if (cluster === "testnet") throw new Error("The Pyth Core publisher supports Devnet and Mainnet");
const wallet = new Wallet(await loadKeypair("CALDER_PYTH_PAYER_KEYPAIR"));
const { program } = await createCalder({ network: cluster, wallet,
  rpcUrl: requireEnv("CALDER_RPC_URL"), rpcWsUrl: process.env.CALDER_RPC_WS_URL || undefined,
});
const { connection } = program.provider;
if (await connection.getGenesisHash() !== genesis[cluster]) throw new Error("RPC cluster does not match CALDER_NETWORK");
const lookupAddress = process.env.CALDER_PYTH_LOOKUP_TABLE;
const lookupTable = lookupAddress ? (await connection.getAddressLookupTable(new PublicKey(lookupAddress))).value : undefined;
if (lookupAddress && (!lookupTable || !lookupTable.isActive())) throw new Error("The Pyth lookup table is missing or inactive");
const builderConnection = new PythBuildConnection(connection.rpcEndpoint, "confirmed");
const receiver = new PythSolanaReceiver({ connection: builderConnection, wallet, treasuryId: 0 });
const account = receiver.getPriceFeedAccountAddress(shard, feedId);
const feed = await program.account.feed.fetch(pda(program.programId, "feed", Buffer.from(feedId, "hex")));
if (!feed.approved) throw new Error("Calder has not approved this Pyth feed");
const verifyPrice = pythPriceSource(connection, {
  feedId: Buffer.from(feedId, "hex"), exponent: feed.exponent, accounts: [account], attempts: 1,
});
const url = new URL("https://pyth.dourolabs.app/hermes/v2/updates/price/latest");
url.searchParams.set("ids[]", feedId);
url.searchParams.set("encoding", "base64");
const stop = new AbortController();
for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => stop.abort());
const watch = process.argv.includes("--watch");
let lastPublished = 0;

async function fetchHermes(): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetch(url, {
        headers: { authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.any([stop.signal, AbortSignal.timeout(8_000)]),
        redirect: "error",
      });
      if (response.ok) return response;
      if (attempt === 2 || (response.status !== 429 && response.status < 500)) {
        throw new Error(`Pyth Hermes returned HTTP ${response.status}`);
      }
      await response.body?.cancel();
    } catch (error) {
      if (stop.signal.aborted) throw error;
      if (!(error instanceof TypeError) && !(error instanceof Error && error.name === "TimeoutError")) throw error;
      if (attempt === 2) throw new Error("Pyth Hermes is unreachable after three attempts", { cause: error });
    }
    await delay(500 * (attempt + 1));
  }
}

async function publish() {
  const [response] = await Promise.all([fetchHermes(), builderConnection.getLatestBlockhash("confirmed")]);
  const { binary, parsed } = await response.json() as {
    binary?: { encoding?: unknown; data?: unknown };
    parsed?: { id?: unknown; price?: { publish_time?: unknown } }[];
  };
  if (binary?.encoding !== "base64" || !Array.isArray(binary.data) || binary.data.length !== 1 ||
    typeof binary.data[0] !== "string" || parsed?.[0]?.id !== feedId) {
    throw new Error("Pyth Hermes did not return one signed update for the configured feed");
  }
  const publishTime = parsed[0].price?.publish_time;
  if (typeof publishTime !== "number" || !Number.isSafeInteger(publishTime)) throw new Error("Invalid Pyth publish time");
  const age = Math.floor(Date.now() / 1_000) - publishTime;
  if (age < -1 || age > 5) throw new Error("Pyth Hermes returned an out-of-date price");
  if (publishTime <= lastPublished) return;

  const builder = receiver.newTransactionBuilder({ closeUpdateAccounts: true }, lookupTable ?? undefined);
  await builder.addUpdatePriceFeed(binary.data, shard);
  if (!builder.getPriceUpdateAccount(`0x${feedId}`).equals(account)) throw new Error("Unexpected Pyth price account");
  const transactions: { tx: VersionedTransaction; signers: Signer[] }[] =
    await builder.buildVersionedTransactions({ computeUnitPriceMicroLamports: 1_000 });
  const signatures: string[] = [];
  const temporaryAccounts = transactions.flatMap(({ signers }) => signers.map(({ publicKey }) => publicKey.toBase58()));
  try {
    for (const { tx, signers } of transactions) {
      signatures.push(await program.provider.sendAndConfirm!(tx, signers, {
        commitment: "confirmed", preflightCommitment: "processed",
      }));
    }
  } catch (error) {
    console.error(JSON.stringify({ signatures, temporaryAccounts }));
    throw error;
  }
  lastPublished = publishTime;
  console.log(JSON.stringify({ account: account.toBase58(), publishTime, signatures }));
  if (!watch) {
    const price = await verifyPrice();
    console.log(JSON.stringify({ price: price.price.toString(), publishTime: price.publishTime.toString(), slot: price.minContextSlot }));
  }
}

do {
  try {
    await publish();
  } catch (error) {
    if (stop.signal.aborted && error === stop.signal.reason) break;
    throw error;
  }
  if (!watch || stop.signal.aborted) break;
  await delay(1_000, undefined, { signal: stop.signal }).catch((error: unknown) => {
    if (!stop.signal.aborted) throw error;
  });
} while (!stop.signal.aborted);
