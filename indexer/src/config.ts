export function indexerConfig(env = process.env) {
  const rpcUrl = env.CALDER_RPC_URL;
  const mongoUri = env.CALDER_MONGODB_URI;
  const startSlot = Number(env.CALDER_START_SLOT);
  const pollMs = Number(env.CALDER_POLL_MS ?? 5_000);
  if (!rpcUrl || !mongoUri) throw new Error("Set CALDER_RPC_URL and CALDER_MONGODB_URI");
  if (!env.CALDER_START_SLOT?.trim() || !Number.isSafeInteger(startSlot) || startSlot < 0) {
    throw new Error("Set CALDER_START_SLOT to the first slot to index");
  }
  if (!Number.isSafeInteger(pollMs) || pollMs <= 0) throw new Error("Invalid CALDER_POLL_MS");
  return { rpcUrl, rpcWsUrl: env.CALDER_RPC_WS_URL || undefined, mongoUri, startSlot, pollMs, database: env.CALDER_MONGODB_DB || "calder" };
}
