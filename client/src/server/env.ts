import fs from "node:fs";
import path from "node:path";
import { Keypair, PublicKey } from "@solana/web3.js";
import type { Network } from "@calder/sdk";

const SOL_PYTH_FEED_ID_DEFAULT = "ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d";

let envLoaded = false;

export function getRepoRoot(): string {
  const candidates = [process.cwd(), path.resolve(process.cwd(), "..")];
  for (const candidate of candidates) {
    if (fs.existsSync(path.join(candidate, "contracts/target/idl/calder.json"))) {
      return candidate;
    }
  }
  return path.resolve(process.cwd(), "..");
}

function parseEnvFile(content: string): void {
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIndex = line.indexOf("=");
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();
    if ((value.startsWith("\"") && value.endsWith("\"")) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (!process.env[key]) {
      process.env[key] = value;
    }
  }
}

export function ensureServerEnv(): void {
  const root = getRepoRoot();
  if (!envLoaded) {
    const envPath = path.join(root, ".env");
    if (fs.existsSync(envPath)) {
      parseEnvFile(fs.readFileSync(envPath, "utf8"));
    }
    envLoaded = true;
  }
  if (!process.env.CALDER_IDL_PATH) {
    process.env.CALDER_IDL_PATH = path.join(root, "contracts/target/idl/calder.json");
  }
}

export const CALDER_PROGRAM_ID = new PublicKey("9aoAZYDb1nEBgymJ96EBze4iRmM6WnKfma2kAPVUS7m1");
export const DEVNET_USDC_MINT = new PublicKey("4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU");
export const DEFAULT_PYTH_LOOKUP_TABLE = new PublicKey("29T8pB4P7K1b6J4P7pK74H3R9vU2B8C1f2G3H4J5K6L7");

export interface ServerConfig {
  network: Network;
  rpcUrl: string;
  rpcWsUrl?: string;
  rpcLabel: string;
  pythApiKey?: string;
  pythFeedId: string;
  pythShard: number;
  pythLookupTable?: PublicKey;
  demoEnabled: boolean;
}

export function getServerConfig(): ServerConfig {
  ensureServerEnv();
  const rawNetwork = process.env.CALDER_NETWORK ?? "devnet";
  const network: Network = rawNetwork === "mainnet" || rawNetwork === "testnet" ? rawNetwork : "devnet";
  const rpcUrl = process.env.CALDER_RPC_URL || "https://api.devnet.solana.com";
  const rpcWsUrl = process.env.CALDER_RPC_WS_URL || undefined;
  let rpcLabel = "Solana Devnet";
  try {
    const host = new URL(rpcUrl).hostname;
    rpcLabel = host.includes("helius") ? `Helius (${network})` : host;
  } catch {
    rpcLabel = network;
  }
  const pythFeedId = (process.env.CALDER_PYTH_FEED_ID || SOL_PYTH_FEED_ID_DEFAULT)
    .replace(/^0x/i, "")
    .toLowerCase();
  const parsedShard = Number(process.env.CALDER_PYTH_SHARD || "40541");
  const pythShard = Number.isInteger(parsedShard) && parsedShard > 0 ? parsedShard : 40541;
  const lookupStr = process.env.CALDER_PYTH_LOOKUP_TABLE?.trim();
  const pythLookupTable = lookupStr ? new PublicKey(lookupStr) : undefined;
  const demoTrader = loadOptionalKeypair("CALDER_DEMO_TRADER_KEYPAIR", ".keys/devnet-deployer.json");

  return {
    network,
    rpcUrl,
    rpcWsUrl,
    rpcLabel,
    pythApiKey: process.env.PYTH_API_KEY?.trim() || undefined,
    pythFeedId,
    pythShard,
    pythLookupTable,
    demoEnabled: Boolean(demoTrader) && process.env.CALDER_DISABLE_DEMO_TRADER !== "true",
  };
}

const keypairCache = new Map<string, Keypair>();

export function loadOptionalKeypair(envVar: string, fallbackRelativePath?: string): Keypair | null {
  ensureServerEnv();
  const rawPath = process.env[envVar]?.trim() || fallbackRelativePath;
  if (!rawPath) return null;
  const root = getRepoRoot();
  const resolved = path.isAbsolute(rawPath) ? rawPath : path.resolve(root, rawPath);
  const cached = keypairCache.get(resolved);
  if (cached) return cached;
  if (!fs.existsSync(resolved)) return null;
  const bytes = JSON.parse(fs.readFileSync(resolved, "utf8")) as unknown;
  if (!Array.isArray(bytes) || bytes.length < 32) {
    throw new Error(`Invalid keypair file for ${envVar}`);
  }
  const keypair = Keypair.fromSecretKey(Uint8Array.from(bytes as number[]));
  keypairCache.set(resolved, keypair);
  return keypair;
}

export function getPythPayerKeypair(): Keypair | null {
  return loadOptionalKeypair("CALDER_PYTH_PAYER_KEYPAIR", ".keys/devnet-deployer.json");
}

export function getRelayerKeypair(): Keypair | null {
  return loadOptionalKeypair("CALDER_RELAYER_KEYPAIR", ".keys/devnet-prediction-relayer-one.json");
}

export function getPerpAppSignerKeypair(): Keypair | null {
  return loadOptionalKeypair("CALDER_PERPS_SIGNER_KEYPAIR", ".keys/devnet-deployer.json");
}

export function getPredictionAppSignerKeypair(): Keypair | null {
  return loadOptionalKeypair("CALDER_PREDICTION_SIGNER_KEYPAIR", ".keys/devnet-prediction-app.json");
}

export function getDemoTraderKeypair(): Keypair | null {
  if (process.env.CALDER_DISABLE_DEMO_TRADER === "true") return null;
  return loadOptionalKeypair("CALDER_DEMO_TRADER_KEYPAIR", ".keys/devnet-deployer.json");
}

export function isDemoExecutionAllowed(request: Request): boolean {
  if (process.env.CALDER_DISABLE_DEMO_TRADER === "true") return false;
  if (process.env.CALDER_ALLOW_REMOTE_DEMO === "true") return true;
  const host = request.headers.get("host")?.toLowerCase() ?? "";
  return host.startsWith("localhost:") || host.startsWith("127.0.0.1:") || host === "localhost" || host === "127.0.0.1";
}
