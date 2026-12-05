import { readFile } from "node:fs/promises";

export type Network = "mainnet" | "devnet" | "testnet";

export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Set ${name}`);
  return value;
}

export function network(): Network {
  const value = process.env.CALDER_NETWORK;
  if (value !== "mainnet" && value !== "devnet" && value !== "testnet") throw new Error("Set CALDER_NETWORK to match the deployed program");
  return value;
}

export function port(name: string, fallback: number): number {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isInteger(value) || value < 1 || value > 65_535) throw new Error(`Invalid ${name}`);
  return value;
}

export interface ReviewedMarket {
  id: string;
  fingerprint: string;
  category: string;
  closesAt: number;
  tags: string[];
  assetClass?: "crypto" | "metals" | "fx" | "equities";
}

function review(value: unknown): ReviewedMarket {
  const item = value as Partial<ReviewedMarket> | null;
  if (!item || typeof item.id !== "string" || !/^[1-9][0-9]{0,31}$/.test(item.id) ||
      typeof item.fingerprint !== "string" || !/^[0-9a-f]{64}$/.test(item.fingerprint) ||
      typeof item.category !== "string" || !/^[a-z0-9-]{1,32}$/.test(item.category) ||
      typeof item.closesAt !== "number" || !Number.isSafeInteger(item.closesAt) || item.closesAt <= 0 ||
      !Array.isArray(item.tags) || item.tags.length > 8 || item.tags.some((tag) => typeof tag !== "string" || !/^[a-z0-9-]{1,64}$/.test(tag)) ||
      new Set(item.tags).size !== item.tags.length ||
      (item.assetClass !== undefined && !["crypto", "metals", "fx", "equities"].includes(item.assetClass))) {
    throw new Error("Invalid entry in CALDER_REVIEWED_MARKETS_FILE");
  }
  return { id: item.id, fingerprint: item.fingerprint, category: item.category, closesAt: item.closesAt,
    tags: item.tags.length ? item.tags : ["unclassified"], assetClass: item.assetClass };
}

export async function reviewedMarkets(): Promise<Map<string, ReviewedMarket>> {
  const data: unknown = JSON.parse(await readFile(requireEnv("CALDER_REVIEWED_MARKETS_FILE"), "utf8"));
  if (!Array.isArray(data)) throw new Error("Expected a list of reviewed Polymarket markets");
  const result = new Map<string, ReviewedMarket>();
  for (const item of data.map(review)) {
    if (result.has(item.id)) throw new Error(`Duplicate reviewed market ID ${item.id}`);
    result.set(item.id, item);
  }
  return result;
}
