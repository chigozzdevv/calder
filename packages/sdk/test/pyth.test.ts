import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { Keypair, PublicKey, SendTransactionError } from "@solana/web3.js";
import type { Connection } from "@solana/web3.js";
import { PythPriceUnavailableError, pythPriceSource, withFreshOracleRetry } from "../src/pyth.ts";
import { TransactionUnconfirmedError } from "../src/transaction.ts";

const receiver = new PublicKey("rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ");
const feedId = Buffer.alloc(32, 3);
const address = Keypair.generate().publicKey;
function update(publish: bigint, full = true) {
  const data = Buffer.alloc(134);
  createHash("sha256").update("account:PriceUpdateV2").digest().copy(data, 0, 0, 8);
  data[40] = full ? 1 : 0;
  feedId.copy(data, 41);
  data.writeBigInt64LE(100n, 73);
  data.writeInt32LE(-8, 89);
  data.writeBigInt64LE(publish, 93);
  return { owner: receiver, data };
}
function connection(prices: ReturnType<typeof update>[], slots = prices.map(() => 6)) {
  const clock = Buffer.alloc(40);
  clock.writeBigInt64LE(1000n, 32);
  let index = 0;
  return {
    async getLatestBlockhashAndContext() { return { context: { slot: 5 }, value: { blockhash: "blockhash", lastValidBlockHeight: 90 } }; },
    async getMultipleAccountsInfoAndContext(_keys: unknown, options: { minContextSlot?: number }) {
      assert.ok(options.minContextSlot === undefined || options.minContextSlot === 5);
      const slot = slots[index] ?? 6;
      return { context: { slot }, value: [{ data: clock }, prices[index++]] };
    },
  } as unknown as Connection;
}

test("accepts a fully verified Pyth update within the freshness margin", async () => {
  const source = pythPriceSource(connection([update(999n)]), { feedId, exponent: -8, accounts: [address], attempts: 1 });
  const result = await source();
  assert.ok(result.address.equals(address));
  assert.equal(result.blockhash, "blockhash");
  assert.equal(result.minContextSlot, 6);
});

test("rejects old, future, and partially verified prices", async () => {
  const wrongFeed = update(999n);
  wrongFeed.data[41] = 9;
  const wrongOwner = { ...update(999n), owner: Keypair.generate().publicKey };
  const wrongDiscriminator = update(999n);
  wrongDiscriminator.data[0] = 0;
  for (const price of [update(997n), update(1001n), update(999n, false), wrongFeed, wrongOwner, wrongDiscriminator]) {
    const source = pythPriceSource(connection([price]), { feedId, exponent: -8, accounts: [address], attempts: 1 });
    await assert.rejects(source(), /No fully verified fresh Pyth update/);
  }
});

test("recovers from a transient RPC failure", async () => {
  const live = connection([update(999n), update(999n)]);
  const load = live.getLatestBlockhashAndContext.bind(live);
  let calls = 0;
  live.getLatestBlockhashAndContext = async (...args) => {
    if (++calls === 1) throw new TypeError("fetch failed");
    return load(...args);
  };
  const source = pythPriceSource(live, { feedId, exponent: -8, accounts: [address], attempts: 2 });
  assert.ok((await source()).address.equals(address));
  assert.equal(calls, 2);
});

test("refreshes a snapshot behind the blockhash slot and reuses the blockhash", async ({ mock }) => {
  const live = connection([update(998n), update(999n), update(1000n)], [4, 6, 7]);
  const hash = mock.method(live, "getLatestBlockhashAndContext");
  const snapshot = mock.method(live, "getMultipleAccountsInfoAndContext");
  const source = pythPriceSource(live, { feedId, exponent: -8, accounts: [address], attempts: 1 });
  assert.equal((await source()).publishTime, 999n);
  assert.equal((await source()).publishTime, 1000n);
  assert.equal(hash.mock.callCount(), 1);
  const slotLimits = snapshot.mock.calls.map(({ arguments: [, options] }) =>
    typeof options === "object" ? options.minContextSlot : undefined,
  );
  assert.deepEqual(slotLimits, [undefined, 5, 5]);
});

test("retries stale-oracle errors only for dynamic price sources and never on unconfirmed txs", async () => {
  let dynamicAttempts = 0;
  const recovered = await withFreshOracleRetry(true, async () => {
    dynamicAttempts++;
    if (dynamicAttempts === 1) throw new PythPriceUnavailableError(3n);
    if (dynamicAttempts === 2) {
      throw new SendTransactionError({ action: "send", signature: "sig", transactionMessage: "Transaction failed: {\"InstructionError\":[1,{\"Custom\":6005}]}" });
    }
    return "ok";
  });
  assert.equal(recovered, "ok");
  assert.equal(dynamicAttempts, 3);

  let unconfirmedAttempts = 0;
  await assert.rejects(withFreshOracleRetry(true, async () => {
    unconfirmedAttempts++;
    throw new TransactionUnconfirmedError("ambiguous-sig");
  }), TransactionUnconfirmedError);
  assert.equal(unconfirmedAttempts, 1);

  let staticAttempts = 0;
  await assert.rejects(withFreshOracleRetry(false, async () => {
    staticAttempts++;
    throw new SendTransactionError({ action: "simulate", signature: "", transactionMessage: "StaleOracle", logs: ["Error Code: StaleOracle."] });
  }), SendTransactionError);
  assert.equal(staticAttempts, 1);
});
