import type { ConfirmedSignatureInfo, Connection, PublicKey } from "@solana/web3.js";
import type { Cursor, EventStore } from "../db/store.ts";
import type { DecodedEvent } from "./events.ts";

export async function pendingSignatures(
  rpc: Pick<Connection, "getSignaturesForAddress" | "getFirstAvailableBlock">,
  programId: PublicKey,
  cursor: Cursor,
): Promise<ConfirmedSignatureInfo[]> {
  const pending: ConfirmedSignatureInfo[] = [];
  let before: string | undefined;
  if (!cursor.signature && await rpc.getFirstAvailableBlock() > cursor.slot) {
    throw new Error(`RPC history does not reach start slot ${cursor.slot}`);
  }

  while (true) {
    const page = await rpc.getSignaturesForAddress(programId, { before, limit: 1_000 }, "finalized");
    for (const entry of page) {
      if (entry.signature === cursor.signature || (!cursor.signature && entry.slot < cursor.slot)) return pending.reverse();
      if (entry.slot < cursor.slot) throw new Error(`Checkpoint ${cursor.signature} is missing from RPC history`);
      pending.push(entry);
    }
    const last = page.at(-1);
    if (!last) break;
    if (last.signature === before) throw new Error("RPC signature pagination did not advance");
    before = last.signature;
  }

  if (cursor.signature) throw new Error(`Checkpoint ${cursor.signature} is missing from RPC history`);
  return pending.reverse();
}

export async function indexTransactions(
  rpc: Connection,
  programId: PublicKey,
  store: Pick<EventStore, "checkpoint" | "commit">,
  startSlot: number,
  decode: (logs: string[]) => DecodedEvent[],
  signal: AbortSignal,
): Promise<number> {
  let cursor = await store.checkpoint(startSlot);
  let indexed = 0;
  for (const entry of await pendingSignatures(rpc, programId, cursor)) {
    if (signal.aborted) break;
    const next = { signature: entry.signature, slot: entry.slot };
    let events: DecodedEvent[] = [];
    if (!entry.err) {
      const transaction = await rpc.getTransaction(entry.signature, { commitment: "finalized", maxSupportedTransactionVersion: 0 });
      if (!transaction?.meta?.logMessages || transaction.slot !== entry.slot || transaction.meta.err) {
        throw new Error(`Finalized transaction ${entry.signature} is missing its expected logs or status`);
      }
      events = decode(transaction.meta.logMessages);
    }
    await store.commit(cursor, next, entry.blockTime ?? null, events);
    cursor = next;
    indexed += events.length;
  }
  return indexed;
}
