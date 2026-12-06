import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { Wallet } from "@coral-xyz/anchor";
import { Keypair } from "@solana/web3.js";
import { createCalder } from "../src/index.ts";

const keyPath = process.env.CALDER_DEVNET_TEST_WALLET;
const rpcUrl = process.env.CALDER_DEVNET_TEST_RPC;

test("registers an app through the SDK on Devnet", { skip: !keyPath || !rpcUrl, timeout: 120_000 }, async () => {
  assert.ok(keyPath && rpcUrl);
  const payer = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(await readFile(keyPath, "utf8"))));
  const signer = Keypair.generate();
  const client = await createCalder({ network: "devnet", wallet: new Wallet(payer), rpcUrl });
  assert.equal(await client.program.provider.connection.getGenesisHash(), "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG");
  const app = await client.apps.create({ name: "Calder SDK test", feeBps: 2, publicKey: signer.publicKey });
  assert.ok(app.account.authority.equals(payer.publicKey));
  assert.ok(app.account.authorization.signer?.[0].equals(signer.publicKey));
  console.log(JSON.stringify({ app: app.address.toBase58(), signature: app.signature }));
});
