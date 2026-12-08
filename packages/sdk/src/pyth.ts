import { createHash } from "node:crypto";
import { PublicKey, SendTransactionError, SYSVAR_CLOCK_PUBKEY } from "@solana/web3.js";
import type { Connection } from "@solana/web3.js";
import { TransactionUnconfirmedError } from "./transaction.ts";

const receiver = new PublicKey("rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ");
const discriminator = createHash("sha256").update("account:PriceUpdateV2").digest().subarray(0, 8);

export class PythPriceUnavailableError extends Error {
  readonly youngestAgeSeconds: bigint | undefined;

  constructor(youngestAgeSeconds: bigint | undefined, cause?: unknown) {
    const detail = youngestAgeSeconds === undefined ? "" : `; youngest verified price age was ${youngestAgeSeconds}s`;
    super(`No fully verified fresh Pyth update is available for this feed${detail}`, { cause });
    this.name = "PythPriceUnavailableError";
    this.youngestAgeSeconds = youngestAgeSeconds;
  }
}

export function pythPriceSource(connection: Connection, options: {
  feedId: Uint8Array;
  exponent: number;
  accounts: PublicKey[];
  maxAgeSeconds?: number;
  attempts?: number;
}) {
  const { feedId, exponent, accounts, maxAgeSeconds = 5, attempts = 24 } = options;
  if (feedId.length !== 32 || !Number.isSafeInteger(exponent) || !accounts.length || accounts.length > 99 ||
      !Number.isInteger(maxAgeSeconds) || maxAgeSeconds < 0 || maxAgeSeconds > 5 ||
      !Number.isInteger(attempts) || attempts < 1 || attempts > 100) throw new Error("Invalid Pyth source configuration");
  const expectedFeed = Buffer.from(feedId);
  let blockhash: Awaited<ReturnType<Connection["getLatestBlockhashAndContext"]>> | undefined;
  let blockhashReadAt = 0;
  const readSnapshot = (minContextSlot?: number) => connection.getMultipleAccountsInfoAndContext(
    [SYSVAR_CLOCK_PUBKEY, ...accounts], { commitment: "processed", minContextSlot },
  );
  return async () => {
    let lastError: unknown;
    let youngestAge: bigint | undefined;
    for (let attempt = 0; attempt < attempts; attempt++) {
      let snapshot: Awaited<ReturnType<Connection["getMultipleAccountsInfoAndContext"]>>;
      let recent = blockhash;
      try {
        if (!recent || Date.now() - blockhashReadAt >= 15_000) {
          [recent, snapshot] = await Promise.all([
            connection.getLatestBlockhashAndContext("confirmed"), readSnapshot(),
          ]);
          blockhash = recent;
          blockhashReadAt = Date.now();
          if (snapshot.context.slot < recent.context.slot) snapshot = await readSnapshot(recent.context.slot);
        } else {
          snapshot = await readSnapshot(recent.context.slot);
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (!/429|502|503|504|ECONNRESET|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|fetch failed|timed out/i.test(message)) throw error;
        lastError = error;
        if (attempt + 1 < attempts) await new Promise((resolve) => setTimeout(resolve, 250));
        continue;
      }
      const clock = snapshot.value[0];
      if (!clock || clock.data.length < 40) throw new Error("Solana Clock account is unavailable");
      const now = clock.data.readBigInt64LE(32);
      let best: { address: PublicKey; publishTime: bigint; price: bigint; confidence: bigint } | undefined;
      for (let index = 0; index < accounts.length; index++) {
        const account = snapshot.value[index + 1];
        if (!account || !account.owner.equals(receiver) || account.data.length < 101) continue;
        const data = account.data;
        if (!data.subarray(0, 8).equals(discriminator) || data[40] !== 1 ||
            !data.subarray(41, 73).equals(expectedFeed) || data.readInt32LE(89) !== exponent || data.readBigInt64LE(73) <= 0n) continue;
        const publishTime = data.readBigInt64LE(93);
        const age = now - publishTime;
        if (age < 0n) continue;
        if (youngestAge === undefined || age < youngestAge) youngestAge = age;
        if (age > BigInt(maxAgeSeconds) || (best && best.publishTime >= publishTime)) continue;
        best = { address: accounts[index]!, publishTime, price: data.readBigInt64LE(73), confidence: data.readBigUInt64LE(81) };
      }
      if (best) return { ...best, exponent, blockhash: recent.value.blockhash, minContextSlot: snapshot.context.slot };
      if (attempt + 1 < attempts) await new Promise((resolve) => setTimeout(resolve, 250));
    }
    throw new PythPriceUnavailableError(youngestAge, lastError);
  };
}

export function isStaleOracleFailure(error: unknown): boolean {
  if (error instanceof TransactionUnconfirmedError) return false;
  if (error instanceof PythPriceUnavailableError) return true;
  if (!(error instanceof SendTransactionError)) return false;
  const details = `${error.message}\n${error.logs?.join("\n") ?? ""}`;
  return /\b(StaleOracle|SourceStale)\b|"Custom":600[56]\b|custom program error: 0x177[56]\b/i.test(details);
}

export async function withFreshOracleRetry<T>(isDynamicSource: boolean, run: () => Promise<T>, maxAttempts = 4): Promise<T> {
  const limit = isDynamicSource ? maxAttempts : 1;
  for (let attempt = 1; ; attempt++) {
    try {
      return await run();
    } catch (error) {
      if (attempt >= limit || !isStaleOracleFailure(error)) throw error;
    }
  }
}
