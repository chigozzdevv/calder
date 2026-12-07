import { Connection } from "@solana/web3.js";
import type { BlockhashWithExpiryBlockHeight, Commitment, GetLatestBlockhashConfig } from "@solana/web3.js";
import { setTimeout as delay } from "node:timers/promises";

async function readRpc<T>(read: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await read();
    } catch (error) {
      if (attempt === 2 || !(error instanceof Error) ||
          !/429|502|503|504|fetch failed|timeout|timed out|ECONNRESET|ETIMEDOUT/i.test(error.message)) throw error;
      await delay(300 * (attempt + 1));
    }
  }
}

export class PythBuildConnection extends Connection {
  private rent = new Map<string, { expires: number; lamports: number }>();
  private blockhash?: { expires: number; value: Promise<BlockhashWithExpiryBlockHeight> };

  override async getMinimumBalanceForRentExemption(bytes: number, commitment?: Commitment): Promise<number> {
    const key = `${bytes}:${commitment ?? this.commitment}`;
    const hit = this.rent.get(key);
    if (hit && hit.expires > Date.now()) return hit.lamports;
    const lamports = await readRpc(() => super.getMinimumBalanceForRentExemption(bytes, commitment));
    if (lamports <= 0) throw new Error("Unable to read Pyth account rent");
    this.rent.set(key, { lamports, expires: Date.now() + 60_000 });
    return lamports;
  }

  override async getLatestBlockhash(config?: Commitment | GetLatestBlockhashConfig): Promise<BlockhashWithExpiryBlockHeight> {
    const commitment = typeof config === "string" ? config : config?.commitment;
    if (commitment !== "confirmed" || (typeof config === "object" && config.minContextSlot !== undefined)) {
      return super.getLatestBlockhash(config);
    }
    if (this.blockhash && this.blockhash.expires > Date.now()) return this.blockhash.value;
    const entry = { expires: Date.now() + 12_000, value: readRpc(() => super.getLatestBlockhash(config)) };
    this.blockhash = entry;
    try {
      return await entry.value;
    } catch (error) {
      if (this.blockhash === entry) this.blockhash = undefined;
      throw error;
    }
  }
}
