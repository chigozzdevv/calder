import { MongoClient } from "mongodb";

export function mongoClient(uri: string): MongoClient {
  return new MongoClient(uri, { serverSelectionTimeoutMS: 10_000 });
}
