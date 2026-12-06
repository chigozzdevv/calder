import assert from "node:assert/strict";
import test from "node:test";
import { AnchorProvider } from "@coral-xyz/anchor";
import { Keypair, Transaction, TransactionExpiredTimeoutError } from "@solana/web3.js";
import type { SignatureStatus, SignatureStatusConfig } from "@solana/web3.js";
import { calderProgram } from "../src/common/rpc.ts";

test("checks HTTP confirmation when the WebSocket times out", async ({ mock }) => {
  process.env.CALDER_RPC_URL ??= "http://127.0.0.1:8899";
  const signature = "test-signature";
  const timeout = new TransactionExpiredTimeoutError(signature, 30);
  mock.method(AnchorProvider.prototype, "sendAndConfirm", async () => { throw timeout; });
  const { provider } = await calderProgram(Keypair.generate());
  assert.ok(provider.sendAndConfirm);
  const send = provider.sendAndConfirm.bind(provider);

  let status: SignatureStatus | null = { slot: 1, confirmations: 1, err: null, confirmationStatus: "confirmed" };
  mock.method(provider.connection, "getSignatureStatuses", async (signatures: string[], options?: SignatureStatusConfig) => {
    assert.deepEqual(signatures, [signature]);
    assert.deepEqual(options, { searchTransactionHistory: true });
    return { context: { slot: 1 }, value: [status] };
  });

  const transaction = new Transaction();
  assert.equal(await send(transaction), signature);
  await assert.rejects(() => send(transaction, [], { commitment: "finalized" }), timeout);
  status = { ...status, confirmationStatus: "finalized", confirmations: null };
  assert.equal(await send(transaction, [], { commitment: "finalized" }), signature);
  status = { ...status, err: "AccountNotFound" };
  await assert.rejects(() => send(transaction), timeout);
  status = null;
  await assert.rejects(() => send(transaction), timeout);
});
