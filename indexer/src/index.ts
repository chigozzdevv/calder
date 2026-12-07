import { setTimeout as delay } from "node:timers/promises";
import { loadCalderIdl } from "@calder/bindings";
import { Connection, PublicKey } from "@solana/web3.js";
import { indexerConfig } from "./config.ts";
import { mongoClient } from "./db/client.ts";
import { ensureIndexes } from "./db/indexes.ts";
import { EventStore } from "./db/store.ts";
import { calderEvents } from "./solana/events.ts";
import { indexTransactions } from "./solana/transactions.ts";

const config = indexerConfig();
const idl = await loadCalderIdl();
const rpc = new Connection(config.rpcUrl, { commitment: "finalized", wsEndpoint: config.rpcWsUrl });
const programId = new PublicKey(idl.address);
const decode = calderEvents(idl);
const client = mongoClient(config.mongoUri);
const stop = new AbortController();
for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => stop.abort());

try {
  const db = (await client.connect()).db(config.database);
  await ensureIndexes(db);
  const store = new EventStore(client, db, await rpc.getGenesisHash(), idl.address);
  const once = process.argv.includes("--once");
  while (!stop.signal.aborted) {
    try {
      const count = await indexTransactions(rpc, programId, store, config.startSlot, decode, stop.signal);
      if (once || count) console.log(`Indexed ${count} Calder events`);
    } catch (error) {
      if (once) throw error;
      console.error(error instanceof Error ? error.message : error);
    }
    if (once) break;
    await delay(config.pollMs, undefined, { signal: stop.signal }).catch((error: unknown) => {
      if (!stop.signal.aborted) throw error;
    });
  }
} finally {
  await client.close();
}
