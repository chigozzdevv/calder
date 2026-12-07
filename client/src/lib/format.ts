export function formatUsd(value: number, opts?: { compact?: boolean; signed?: boolean; decimals?: number }): string {
  const decimals = opts?.decimals ?? (Math.abs(value) >= 1_000 ? 2 : Math.abs(value) >= 1 ? 2 : 4);
  if (opts?.compact && Math.abs(value) >= 1_000) {
    const formatted = new Intl.NumberFormat("en-US", {
      notation: "compact",
      maximumFractionDigits: 2,
    }).format(Math.abs(value));
    const prefix = value < 0 ? "-$" : opts?.signed && value > 0 ? "+$" : "$";
    return `${prefix}${formatted}`;
  }
  const formatted = new Intl.NumberFormat("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(Math.abs(value));
  const prefix = value < 0 ? "-$" : opts?.signed && value > 0 ? "+$" : "$";
  return `${prefix}${formatted}`;
}

export function formatPrice(value: number, mode: "perp" | "event" = "perp"): string {
  if (!Number.isFinite(value) || value <= 0) return mode === "event" ? "$0.000" : "$0.00";
  if (mode === "event") {
    return `${(value * 100).toFixed(1)}¢`;
  }
  if (value >= 1_000) return `$${value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  if (value >= 1) return `$${value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 3 })}`;
  return `$${value.toFixed(4)}`;
}

export function formatPercent(value: number, opts?: { signed?: boolean; decimals?: number }): string {
  const decimals = opts?.decimals ?? 2;
  const prefix = opts?.signed && value > 0 ? "+" : value < 0 ? "-" : "";
  return `${prefix}${Math.abs(value).toFixed(decimals)}%`;
}

export function formatBps(bps: number): string {
  return `${(bps / 100).toFixed(2)}%`;
}

export function shortenAddress(address: string, head = 4, tail = 4): string {
  if (address.length <= head + tail + 3) return address;
  return `${address.slice(0, head)}…${address.slice(-tail)}`;
}

export function formatRelativeTime(unixSeconds: number, nowSeconds = Math.floor(Date.now() / 1000)): string {
  const diff = nowSeconds - unixSeconds;
  if (diff < 0) {
    const ahead = Math.abs(diff);
    if (ahead < 60) return `in ${ahead}s`;
    if (ahead < 3_600) return `in ${Math.floor(ahead / 60)}m`;
    if (ahead < 86_400) return `in ${Math.floor(ahead / 3_600)}h`;
    return `in ${Math.floor(ahead / 86_400)}d`;
  }
  if (diff < 5) return "just now";
  if (diff < 60) return `${diff}s ago`;
  if (diff < 3_600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86_400) return `${Math.floor(diff / 3_600)}h ago`;
  return `${Math.floor(diff / 86_400)}d ago`;
}

export function formatDateTime(unixSeconds: number): string {
  if (!unixSeconds) return "—";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(unixSeconds * 1000));
}

export function explorerTxUrl(signature: string, network = "devnet"): string {
  const cluster = network === "mainnet" ? "" : `?cluster=${network}`;
  return `https://explorer.solana.com/tx/${signature}${cluster}`;
}

export function explorerAddressUrl(address: string, network = "devnet"): string {
  const cluster = network === "mainnet" ? "" : `?cluster=${network}`;
  return `https://explorer.solana.com/address/${address}${cluster}`;
}
