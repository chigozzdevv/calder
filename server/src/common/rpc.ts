import { AnchorProvider, Wallet } from "@coral-xyz/anchor";
import { loadCalderProgram } from "@calder/bindings";
import { Connection, PublicKey, SYSVAR_CLOCK_PUBKEY, TransactionExpiredTimeoutError } from "@solana/web3.js";
import type { Keypair } from "@solana/web3.js";
import { requireEnv } from "./config.ts";

class CalderProvider extends AnchorProvider {
  override async sendAndConfirm(...args: Parameters<AnchorProvider["sendAndConfirm"]>): Promise<string> {
    try {
      return await super.sendAndConfirm(...args);
    } catch (error) {
      if (!(error instanceof TransactionExpiredTimeoutError)) throw error;
      const commitment = args[2]?.commitment ?? this.opts.commitment;
      if (commitment !== "confirmed" && commitment !== "finalized") throw error;
      const { value: [status] } = await this.connection.getSignatureStatuses(
        [error.signature], { searchTransactionHistory: true },
      ).catch(() => { throw error; });
      if (status?.err === null && (status.confirmationStatus === "finalized" ||
        (commitment === "confirmed" && status.confirmationStatus === "confirmed"))) {
        return error.signature;
      }
      throw error;
    }
  }
}

export function calderProgram(wallet?: Keypair) {
  const connection = new Connection(requireEnv("CALDER_RPC_URL"), {
    commitment: "confirmed", wsEndpoint: process.env.CALDER_RPC_WS_URL || undefined,
  });
  const provider = wallet ? new CalderProvider(connection, new Wallet(wallet), {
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
