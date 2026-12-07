import assert from "node:assert/strict";
import test from "node:test";
import { Connection } from "@solana/web3.js";
import { PythBuildConnection } from "../src/oracle/build-connection.ts";

test("reuses builder reads while honoring a minimum RPC slot", async ({ mock }) => {
  const rent = mock.method(Connection.prototype, "getMinimumBalanceForRentExemption", async (bytes: number) => bytes * 10);
  const hash = mock.method(Connection.prototype, "getLatestBlockhash", async () => ({ blockhash: "hash", lastValidBlockHeight: 10 }));
  const connection = new PythBuildConnection("http://127.0.0.1:8899", "confirmed");

  await Promise.all([connection.getLatestBlockhash("confirmed"), connection.getLatestBlockhash({ commitment: "confirmed" })]);
  assert.equal(hash.mock.callCount(), 1);
  await connection.getLatestBlockhash({ commitment: "confirmed", minContextSlot: 4 });
  assert.equal(hash.mock.callCount(), 2);

  assert.equal(await connection.getMinimumBalanceForRentExemption(300), 3_000);
  assert.equal(await connection.getMinimumBalanceForRentExemption(300), 3_000);
  assert.equal(await connection.getMinimumBalanceForRentExemption(301), 3_010);
  assert.equal(rent.mock.callCount(), 2);
});
