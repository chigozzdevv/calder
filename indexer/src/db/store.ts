import type { Db, MongoClient } from "mongodb";
import type { DecodedEvent } from "../solana/events.ts";

export interface Cursor {
  signature: string | null;
  slot: number;
}

interface Checkpoint extends Cursor {
  _id: string;
}

interface IndexedEvent extends DecodedEvent {
  genesisHash: string;
  programId: string;
  signature: string;
  slot: number;
  blockTime: number | null;
}

export class EventStore {
  private readonly client: MongoClient;
  private readonly db: Db;
  private readonly scope: Pick<IndexedEvent, "genesisHash" | "programId">;
  private readonly checkpointId: string;

  constructor(client: MongoClient, db: Db, genesisHash: string, programId: string) {
    this.client = client;
    this.db = db;
    this.scope = { genesisHash, programId };
    this.checkpointId = `${genesisHash}:${programId}`;
  }

  async checkpoint(startSlot: number): Promise<Cursor> {
    const current = await this.db.collection<Checkpoint>("checkpoints").findOne({ _id: this.checkpointId });
    return current ?? { slot: startSlot, signature: null };
  }

  async commit(previous: Cursor, next: { signature: string; slot: number }, blockTime: number | null, events: DecodedEvent[]) {
    await this.client.withSession((session) => session.withTransaction(async () => {
      const checkpoints = this.db.collection<Checkpoint>("checkpoints");
      const updated = await checkpoints.updateOne(
        { _id: this.checkpointId, signature: previous.signature, slot: previous.slot },
        { $set: next },
        { session, upsert: previous.signature === null },
      );
      if (!updated.matchedCount && !updated.upsertedCount) throw new Error("Indexer checkpoint changed; reload it before retrying");

      if (events.length) {
        await this.db.collection<IndexedEvent>("events").bulkWrite(events.map((event) => ({
          updateOne: {
            filter: { ...this.scope, signature: next.signature, eventIndex: event.eventIndex },
            update: { $setOnInsert: { ...this.scope, ...next, blockTime, ...event } },
            upsert: true,
          },
        })), { session });
      }
    }, { readConcern: { level: "snapshot" }, writeConcern: { w: "majority" } }));
  }
}
