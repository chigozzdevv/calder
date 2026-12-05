import { createHash, createPrivateKey, sign } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { IdlTypes, Program } from "@coral-xyz/anchor";
import type { Calder } from "@calder/bindings";
import { Keypair } from "@solana/web3.js";
import type { Network } from "./config.ts";
import { requireEnv } from "./config.ts";

export async function loadKeypair(env: string): Promise<Keypair> {
  const bytes: unknown = JSON.parse(await readFile(requireEnv(env), "utf8"));
  if (!Array.isArray(bytes) || bytes.length !== 64 || bytes.some((byte) => !Number.isInteger(byte) || byte < 0 || byte > 255)) {
    throw new Error(`Invalid Solana keypair file configured by ${env}`);
  }
  return Keypair.fromSecretKey(Uint8Array.from(bytes));
}

type SignedTypes = Pick<IdlTypes<Calder>, "listing" | "signedUpdate">;

export function calderSigner(program: Program<Calder>, network: Network, keypair: Keypair) {
  const key = createPrivateKey({ type: "pkcs8", format: "der", key: Buffer.concat([
    Buffer.from("302e020100300506032b657004220420", "hex"), keypair.secretKey.subarray(0, 32),
  ]) });
  return <K extends keyof SignedTypes>(name: K, fields: SignedTypes[K]) => {
    const kind = name === "listing" ? "listing" : "update";
    const digest = createHash("sha256").update(program.coder.types.encode(name, fields)).digest();
    const message = Buffer.concat([Buffer.from(`calder.markets/${network}/${kind}`), digest]);
    return { signer: keypair.publicKey.toBase58(), message: message.toString("base64"), signature: sign(null, message, key).toString("base64") };
  };
}

export type CalderSigner = ReturnType<typeof calderSigner>;
