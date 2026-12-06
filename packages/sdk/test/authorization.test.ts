import assert from "node:assert/strict";
import { createHash, createPublicKey, verify } from "node:crypto";
import test from "node:test";
import { Keypair } from "@solana/web3.js";
import { authorizeClaim } from "../src/index.ts";

test("claim authorization signs the exact on-chain payload", () => {
  const signer = Keypair.generate();
  const owner = Keypair.generate().publicKey;
  const market = Keypair.generate().publicKey;
  const amounts = [20_000n, 10_000n, 3n, 1_800_000_000n];
  const encoded = amounts.map((amount) => {
    const bytes = Buffer.alloc(8);
    bytes.writeBigUInt64LE(amount);
    return bytes;
  });
  const payload = Buffer.concat([owner.toBuffer(), market.toBuffer(), Buffer.from([0]), ...encoded]);
  const expected = Buffer.concat([Buffer.from("calder.markets/devnet/claim"), createHash("sha256").update(payload).digest()]);
  const result = authorizeClaim("devnet", signer, {
    owner, market, outcome: "yes", shares: amounts[0]!, maxCost: amounts[1]!, nonce: amounts[2]!, expiresAt: amounts[3]!,
  });
  const publicKey = createPublicKey({ type: "spki", format: "der", key: Buffer.concat([
    Buffer.from("302a300506032b6570032100", "hex"), signer.publicKey.toBuffer(),
  ]) });
  assert.deepEqual(Buffer.from(result.message, "base64"), expected);
  assert.ok(verify(null, expected, publicKey, Buffer.from(result.signature, "base64")));
  assert.equal(result.publicKey, signer.publicKey.toBase58());
});
