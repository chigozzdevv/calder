import assert from "node:assert/strict";
import test from "node:test";
import { SendTransactionError } from "@solana/web3.js";
import type { Connection } from "@solana/web3.js";
import { submitSignedTransaction, TransactionUnconfirmedError } from "../src/transaction.ts";

const raw = Buffer.from([1, 2, 3]);
const signature = "expected-signature";

test("checks the original signature when the submission response is lost", async () => {
  const connection = {
    async sendRawTransaction(bytes: Buffer) { assert.deepEqual(bytes, raw); throw new Error("connection reset"); },
    async getSignatureStatuses(ids: string[]) {
      assert.deepEqual(ids, [signature]);
      return { context: { slot: 10 }, value: [{ confirmationStatus: "confirmed", err: null }] };
    },
  } as unknown as Connection;
  assert.equal(await submitSignedTransaction(connection, raw, signature, "confirmed", {}), signature);
});

test("returns a definitive preflight error without retrying", async () => {
  let sent = 0;
  const error = new SendTransactionError({ action: "simulate", signature: "", transactionMessage: "StaleOracle", logs: ["StaleOracle"] });
  const connection = {
    async sendRawTransaction() { sent++; throw error; },
    async getSignatureStatuses() { throw new Error("unexpected status request"); },
  } as unknown as Connection;
  await assert.rejects(submitSignedTransaction(connection, raw, signature, "confirmed", {}), error);
  assert.equal(sent, 1);
});

test("exposes the original signature if an RPC responds with a different one", async () => {
  const connection = { async sendRawTransaction() { return "different"; } } as unknown as Connection;
  await assert.rejects(submitSignedTransaction(connection, raw, signature, "confirmed", {}), (error: unknown) => {
    assert.ok(error instanceof TransactionUnconfirmedError);
    assert.equal(error.signature, signature);
    return true;
  });
});

test("waits for the requested commitment before treating a processed failure as final", async () => {
  let checks = 0;
  const connection = {
    async sendRawTransaction() { return signature; },
    async getSignatureStatuses() {
      checks++;
      return { context: { slot: 10 }, value: [
        checks === 1 ? { confirmationStatus: "processed", err: "AccountNotFound" } :
          { confirmationStatus: "confirmed", err: null },
      ] };
    },
  } as unknown as Connection;
  assert.equal(await submitSignedTransaction(connection, raw, signature, "confirmed", {}), signature);
  assert.equal(checks, 2);
});
