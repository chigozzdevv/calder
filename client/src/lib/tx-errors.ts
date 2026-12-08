const PROGRAM_ERRORS: Record<number, string> = {
  6000: "This trade would exceed the market's current capacity. Try a smaller size.",
  6001: "This market only accepts closes and sales right now.",
  6002: "Trading on this market is closed.",
  6004: "Trading is paused.",
  6005: "The Pyth price went stale before the transaction landed. Please retry.",
  6006: "The Polymarket quote went stale before the transaction landed. Please retry.",
  6007: "Polymarket's book is too thin to quote this market right now.",
  6008: "Leverage is above this market's maximum.",
  6009: "Margin is below the minimum.",
  6010: "This market isn't accepting new claims right now.",
  6016: "Price moved past your slippage limit. Retry or increase slippage.",
  6017: "The quote expired before the transaction was signed. Please retry.",
  6018: "This wallet doesn't own that position.",
  6019: "The position's profit doesn't cover its renewal costs.",
  6020: "This withdrawal isn't ready yet.",
  6021: "Not enough USDC for margin and fees.",
  6022: "The trade approval was rejected. Please retry.",
  6026: "That amount is out of range.",
};

export function friendlyTxError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error ?? "");
  if (/user rejected|rejected the request|request was rejected|declined|cancelled|canceled/i.test(message)) {
    return "Signature request was cancelled.";
  }
  if (/no record of a prior credit|insufficient lamports|insufficient funds for fee/i.test(message)) {
    return "This wallet needs devnet SOL for fees. Get some at faucet.solana.com.";
  }
  if (/Unexpected token|is not valid JSON|Unexpected end of JSON/i.test(message)) {
    return "The server didn't respond in time. Please retry.";
  }
  if (/blockhash not found|block height exceeded|expired/i.test(message) && !/Error Number/i.test(message)) {
    return "The transaction expired before it landed. Please retry.";
  }
  const code = Number(
    /Error Number:\s*(\d+)/i.exec(message)?.[1] ??
      /"Custom":\s*(\d+)/.exec(message)?.[1] ??
      Number.parseInt(/custom program error:\s*0x([0-9a-f]+)/i.exec(message)?.[1] ?? "", 16),
  );
  if (code === 1 && /Tokenkeg|token program|custom program error:\s*0x1\b/i.test(message)) {
    return "Not enough USDC in this wallet.";
  }
  if (PROGRAM_ERRORS[code]) return PROGRAM_ERRORS[code];
  if (code >= 6000) return `Calder rejected this transaction (error ${code}).`;
  const firstLine = message.split("\n")[0]?.replace(/\s*Catch the `SendTransactionError`.*$/i, "").trim() ?? "";
  return firstLine.length > 160 ? `${firstLine.slice(0, 157)}…` : firstLine || "Transaction failed. Please retry.";
}
