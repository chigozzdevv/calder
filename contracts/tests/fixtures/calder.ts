import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { TestContext } from "node:test";
import { AnchorProvider, BN, BorshAccountsCoder, Program, Wallet } from "@coral-xyz/anchor";
import { MintLayout, MINT_SIZE, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { Ed25519Program, PublicKey } from "@solana/web3.js";
import type { Keypair } from "@solana/web3.js";
import type { Calder } from "../../target/types/calder.ts";
import { startValidator } from "./localnet.ts";
import type { GenesisAccount } from "./localnet.ts";

export const USDC_MINT = new PublicKey("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");
export const UPGRADEABLE_LOADER = new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111");
export const USDC = 1_000_000n;

export const bn = (value: bigint) => new BN(value.toString());
export const amount = (value: BN) => BigInt(value.toString());
export const hash = (value: string | Buffer) => createHash("sha256").update(value).digest();

export function u64(value: bigint): Buffer {
  const buffer = Buffer.alloc(8);
  buffer.writeBigUInt64LE(value);
  return buffer;
}

export function signCalderMessage(signer: Keypair, kind: string, fields: Buffer) {
  return Ed25519Program.createInstructionWithPrivateKey({
    privateKey: signer.secretKey,
    message: Buffer.concat([Buffer.from(`calder.markets/mainnet/${kind}`), hash(fields)]),
  });
}

export async function readCalderIdl(): Promise<Calder> {
  return JSON.parse(await readFile(new URL("../../target/idl/calder.json", import.meta.url), "utf8")) as Calder;
}

export async function localCalder(t: TestContext, idl: Calder, payer: Keypair, accounts: GenesisAccount[]) {
  const { connection, stop } = await startValidator(t, new PublicKey(idl.address), payer.publicKey, accounts);
  const provider = new AnchorProvider(connection, new Wallet(payer), {
    commitment: "confirmed", preflightCommitment: "confirmed",
  });
  return { connection, provider, program: new Program<Calder>(idl, provider), stop };
}

export function usdcAccount(authority: PublicKey): GenesisAccount {
  const data = Buffer.alloc(MINT_SIZE);
  MintLayout.encode({
    mintAuthorityOption: 1,
    mintAuthority: authority,
    supply: 0n,
    decimals: 6,
    isInitialized: true,
    freezeAuthorityOption: 0,
    freezeAuthority: PublicKey.default,
  }, data);
  return { address: USDC_MINT, owner: TOKEN_PROGRAM_ID, data };
}

export async function readyChange(idl: Calder, id: bigint, action: Record<string, unknown>): Promise<GenesisAccount> {
  const owner = new PublicKey(idl.address);
  const [address, bump] = PublicKey.findProgramAddressSync([Buffer.from("change"), u64(id)], owner);
  return {
    address,
    owner,
    data: await new BorshAccountsCoder(idl).encode("Change", {
      id: bn(id), action, queued_at: bn(0n), ready_at: bn(0n), cancellable: true, bump,
    }),
  };
}
