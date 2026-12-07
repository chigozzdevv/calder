import { SendTransactionError } from "@solana/web3.js";
import type { Commitment, Connection, SendOptions } from "@solana/web3.js";

export class TransactionUnconfirmedError extends Error {
  readonly signature: string;

  constructor(signature: string, cause?: unknown) {
    super(`Could not confirm transaction ${signature}. Check its status before retrying`, { cause });
    this.name = "TransactionUnconfirmedError";
    this.signature = signature;
  }
}

export async function submitSignedTransaction(
  connection: Connection, raw: Buffer, signature: string, commitment: Commitment, options: SendOptions,
): Promise<string> {
  const target = commitment === "max" || commitment === "root" ? "finalized" :
    commitment === "recent" ? "processed" :
    commitment === "single" || commitment === "singleGossip" ? "confirmed" : commitment;
  const deadline = Date.now() + 90_000;
  let lastError: unknown;
  let mayHaveBeenSubmitted = false;
  let lastBroadcast = 0;
  while (Date.now() < deadline) {
    if (Date.now() - lastBroadcast >= 2_000) {
      lastBroadcast = Date.now();
      try {
        const returned = await connection.sendRawTransaction(raw, options);
        mayHaveBeenSubmitted = true;
        if (returned !== signature) throw new TransactionUnconfirmedError(signature, new Error("RPC returned an unexpected transaction signature"));
      } catch (error) {
        if (error instanceof TransactionUnconfirmedError) throw error;
        if (error instanceof SendTransactionError && error.logs && !mayHaveBeenSubmitted) throw error;
        mayHaveBeenSubmitted = true;
        lastError = error;
      }
    }
    try {
      const { value: [status] } = await connection.getSignatureStatuses([signature], { searchTransactionHistory: true });
      const reachedCommitment = status?.confirmationStatus === "finalized" ||
          (target !== "finalized" && status?.confirmationStatus === "confirmed") ||
          (target === "processed" && status?.confirmationStatus === "processed");
      if (reachedCommitment && status?.err) throw new SendTransactionError({
        action: "send", signature, transactionMessage: `Transaction failed: ${JSON.stringify(status.err)}`,
      });
      if (reachedCommitment && status?.err === null) return signature;
    } catch (error) {
      if (error instanceof SendTransactionError) throw error;
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  }
  throw new TransactionUnconfirmedError(signature, lastError);
}
