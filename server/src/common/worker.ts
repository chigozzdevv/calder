import { setTimeout as delay } from "node:timers/promises";

export async function runWorker(run: () => Promise<void>): Promise<void> {
  const interval = Number(process.env.CALDER_POLL_MS ?? 15_000);
  if (!Number.isSafeInteger(interval) || interval <= 0) throw new Error("Invalid CALDER_POLL_MS");
  const stop = new AbortController();
  for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => stop.abort());
  const once = process.argv.includes("--once");
  while (!stop.signal.aborted) {
    try {
      await run();
    } catch (error) {
      if (once) throw error;
      console.error(error instanceof Error ? error.message : error);
    }
    if (once || stop.signal.aborted) break;
    await delay(interval, undefined, { signal: stop.signal }).catch((error: unknown) => {
      if (!stop.signal.aborted) throw error;
    });
  }
}
