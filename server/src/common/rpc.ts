import { AnchorProvider, Wallet } from "@coral-xyz/anchor";
import { loadCalderProgram } from "@calder/bindings";
import { Connection, PublicKey, SYSVAR_CLOCK_PUBKEY } from "@solana/web3.js";
import type { Keypair } from "@solana/web3.js";
import { requireEnv } from "./config.ts";

export function calderProgram(wallet?: Keypair) {
  const connection = new Connection(requireEnv("CALDER_RPC_URL"), "confirmed");
  const provider = wallet ? new AnchorProvider(connection, new Wallet(wallet), {
    commitment: "confirmed", preflightCommitment: "confirmed",
  }) : { connection };
  return loadCalderProgram(provider);
}

export function pda(programId: PublicKey, seed: string, ...seeds: (Buffer | Uint8Array)[]) {
  return PublicKey.findProgramAddressSync([Buffer.from(seed), ...seeds], programId)[0];
}

export async function chainTime(connection: Connection): Promise<number> {
  const clock = await connection.getAccountInfo(SYSVAR_CLOCK_PUBKEY);
  if (!clock || clock.data.length < 40) throw new Error("Solana Clock account is unavailable");
  return Number(clock.data.readBigInt64LE(32));
}
