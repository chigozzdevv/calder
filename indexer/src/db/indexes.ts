import { MongoServerError } from "mongodb";
import type { Db } from "mongodb";

export async function ensureIndexes(db: Db): Promise<void> {
  const events = db.collection("events");
  await events.createIndex({ genesisHash: 1, programId: 1, signature: 1, eventIndex: 1 }, { unique: true });
  await events.createIndex({ genesisHash: 1, programId: 1, name: 1, slot: -1 });
  try {
    await db.createCollection("checkpoints");
  } catch (error) {
    if (!(error instanceof MongoServerError) || error.code !== 48) throw error;
  }
}
