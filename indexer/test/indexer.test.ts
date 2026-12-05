import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { loadCalderIdl } from "@calder/bindings";
import { BN, BorshCoder } from "@coral-xyz/anchor";
import { Keypair, PublicKey } from "@solana/web3.js";
import { mongoClient } from "../src/db/client.ts";
import { ensureIndexes } from "../src/db/indexes.ts";
import { EventStore } from "../src/db/store.ts";
import { calderEvents } from "../src/solana/events.ts";
import { pendingSignatures } from "../src/solana/transactions.ts";

test("paginates finalized signatures and refuses to advance past a missing checkpoint", async () => {
  const entries = [
    { signature: "c", slot: 11, err: null, memo: null },
    { signature: "b", slot: 10, err: null, memo: null },
    { signature: "a", slot: 10, err: null, memo: null },
  ];
  const pages = new Map([[undefined, entries.slice(0, 2)], ["b", entries.slice(2)]]);
  const rpc: Parameters<typeof pendingSignatures>[0] = {
    getFirstAvailableBlock: async () => 1,
    getSignaturesForAddress: async (_address, options, commitment) => {
      assert.equal(commitment, "finalized");
      return pages.get(options?.before) ?? [];
    },
  };
  const programId = Keypair.generate().publicKey;
  assert.deepEqual((await pendingSignatures(rpc, programId, { signature: "a", slot: 10 })).map(({ signature }) => signature), ["b", "c"]);
  await assert.rejects(pendingSignatures(rpc, programId, { signature: "missing", slot: 10 }), /missing from RPC history/);
});

test("decodes Calder events from program logs and preserves integers exactly", async () => {
  const idl = await loadCalderIdl();
  const rawName = idl.events?.find((event) => event.name.toLowerCase() === "claimredeemed");
  assert.ok(rawName);
  const claim = Keypair.generate().publicKey;
  const bytes = new BorshCoder(idl).types.encode(rawName.name, { claim, shares: new BN(1), paid: new BN("9007199254740993"), haircut: new BN(0) });
  const event = Buffer.concat([Buffer.from(rawName.discriminator), bytes]).toString("base64");
  const unrelated = PublicKey.default.toBase58();
  const decode = calderEvents(idl);
  assert.deepEqual(decode([
    `Program ${unrelated} invoke [1]`, `Program data: ${event}`, `Program ${unrelated} success`,
    `Program ${idl.address} invoke [1]`, `Program data: ${event}`, `Program ${idl.address} success`,
  ]), [{ name: rawName.name, eventIndex: 0, data: { claim: claim.toBase58(), shares: "1", paid: "9007199254740993", haircut: "0" } }]);
  assert.throws(() => decode(["Log truncated"]), /truncated/);
});

const uri = process.env.CALDER_TEST_MONGODB_URI;
test("commits events and the cursor together and prevents conflicting writers", { skip: !uri }, async () => {
  assert.ok(uri);
  const client = mongoClient(uri);
  const db = client.db(`calder_test_${randomUUID().replaceAll("-", "")}`);
  try {
    await client.connect();
    await ensureIndexes(db);
    await ensureIndexes(db);
    const store = new EventStore(client, db, "test-chain", "test-program");
    const initial = await store.checkpoint(42);
    const event = { name: "ClaimRedeemed", eventIndex: 0, data: { paid: "10000000" } };
    const next = { signature: "first", slot: 42 };
    await store.commit(initial, next, null, [event]);
    assert.deepEqual(await store.checkpoint(0).then(({ signature, slot }) => ({ signature, slot })), next);
    const writes = await Promise.allSettled(["second", "conflict"].map((signature) => store.commit(next, { signature, slot: 43 }, null, [event])));
    assert.equal(writes.filter((write) => write.status === "fulfilled").length, 1);
    assert.equal(await db.collection("events").countDocuments(), 2);
    const cursor = await store.checkpoint(0);
    assert.equal(cursor.slot, 43);
    assert.equal(await db.collection("events").countDocuments({ signature: cursor.signature }), 1);

    await db.command({ collMod: "events", validator: { name: { $eq: "ClaimRedeemed" } } });
    await assert.rejects(store.commit(cursor, { signature: "rejected", slot: 44 }, null, [{ ...event, name: "Invalid" }]));
    assert.equal((await store.checkpoint(0)).signature, cursor.signature);
    assert.equal(await db.collection("events").countDocuments({ signature: "rejected" }), 0);
  } finally {
    await db.dropDatabase();
    await client.close();
  }
});
