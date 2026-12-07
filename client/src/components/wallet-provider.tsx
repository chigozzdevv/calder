"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { Transaction } from "@solana/web3.js";
import type {
  EventMarketDetailResponse,
  OrdersResponse,
  OverviewResponse,
  PerpMarketDetailResponse,
  PortfolioResponse,
  PrepareTxResponse,
} from "@/lib/types";
import { explorerTxUrl } from "@/lib/format";

export type WalletKind = "phantom" | "solflare" | "backpack" | "demo";

interface BrowserSolanaProvider {
  publicKey?: { toBase58(): string };
  isConnected?: boolean;
  connect(opts?: { onlyIfTrusted?: boolean }): Promise<{ publicKey: { toBase58(): string } }>;
  disconnect(): Promise<void>;
  signTransaction(tx: Transaction): Promise<Transaction>;
}

interface ToastItem {
  id: string;
  title: string;
  detail?: string;
  kind: "info" | "success" | "error";
  txSignature?: string;
}

interface WalletContextValue {
  overview: OverviewResponse | null;
  orders: OrdersResponse | null;
  portfolio: PortfolioResponse | null;
  prefetchedPerp: PerpMarketDetailResponse | null;
  prefetchedEvent: EventMarketDetailResponse | null;
  walletAddress: string | null;
  walletKind: WalletKind | null;
  connecting: boolean;
  modalOpen: boolean;
  availableBrowserWallets: Array<{ kind: Exclude<WalletKind, "demo">; label: string }>;
  setModalOpen: (open: boolean) => void;
  connectBrowserWallet: (kind: Exclude<WalletKind, "demo">) => Promise<void>;
  connectDemoWallet: () => Promise<void>;
  disconnect: () => Promise<void>;
  refreshData: () => Promise<void>;
  executePreparedTx: (preparePromise: Promise<Response>) => Promise<{ signature: string; pythPublished?: boolean }>;
  pushToast: (toast: Omit<ToastItem, "id">) => void;
}

const WalletContext = createContext<WalletContextValue | null>(null);

function getProviderForKind(kind: Exclude<WalletKind, "demo">): BrowserSolanaProvider | null {
  if (typeof window === "undefined") return null;
  const win = window as unknown as {
    phantom?: { solana?: BrowserSolanaProvider };
    solflare?: BrowserSolanaProvider;
    backpack?: { solana?: BrowserSolanaProvider } | BrowserSolanaProvider;
    solana?: BrowserSolanaProvider & { isPhantom?: boolean; isBackpack?: boolean; isSolflare?: boolean };
  };
  if (kind === "phantom") {
    return win.phantom?.solana ?? (win.solana?.isPhantom ? win.solana : null);
  }
  if (kind === "solflare") {
    return win.solflare ?? (win.solana?.isSolflare ? win.solana : null);
  }
  if (kind === "backpack") {
    const bp = win.backpack;
    if (bp && "solana" in bp && bp.solana) return bp.solana;
    if (bp && "connect" in bp) return bp as BrowserSolanaProvider;
    return win.solana?.isBackpack ? win.solana : null;
  }
  return null;
}

export function WalletProvider({ children }: { children: React.ReactNode }) {
  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [orders, setOrders] = useState<OrdersResponse | null>(null);
  const [portfolio, setPortfolio] = useState<PortfolioResponse | null>(null);
  const [prefetchedPerp, setPrefetchedPerp] = useState<PerpMarketDetailResponse | null>(null);
  const [prefetchedEvent, setPrefetchedEvent] = useState<EventMarketDetailResponse | null>(null);
  const [walletAddress, setWalletAddress] = useState<string | null>(null);
  const [walletKind, setWalletKind] = useState<WalletKind | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [availableBrowserWallets, setAvailableBrowserWallets] = useState<
    Array<{ kind: Exclude<WalletKind, "demo">; label: string }>
  >([]);

  const pushToast = useCallback((toast: Omit<ToastItem, "id">) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { ...toast, id }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 6_500);
  }, []);

  const fetchOverview = useCallback(async () => {
    try {
      const res = await fetch("/api/overview", { cache: "no-store" });
      if (!res.ok) return null;
      const data = (await res.json()) as OverviewResponse;
      setOverview(data);
      return data;
    } catch {
      return null;
    }
  }, []);

  const fetchOrders = useCallback(async () => {
    try {
      const res = await fetch("/api/orders", { cache: "no-store" });
      if (!res.ok) return null;
      const data = (await res.json()) as OrdersResponse;
      setOrders(data);
      return data;
    } catch {
      return null;
    }
  }, []);

  const fetchPortfolio = useCallback(async (owner: string | null) => {
    if (!owner) {
      setPortfolio(null);
      return;
    }
    try {
      const res = await fetch(`/api/portfolio?owner=${encodeURIComponent(owner)}`, { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as PortfolioResponse;
      setPortfolio(data);
    } catch {
      // Ignore transient poll errors.
    }
  }, []);

  const prefetchMarkets = useCallback(async () => {
    try {
      const [perpRes, eventRes] = await Promise.allSettled([
        fetch("/api/markets/perp", { cache: "no-store" }),
        fetch("/api/markets/event", { cache: "no-store" }),
      ]);
      if (perpRes.status === "fulfilled" && perpRes.value.ok) {
        setPrefetchedPerp((await perpRes.value.json()) as PerpMarketDetailResponse);
      }
      if (eventRes.status === "fulfilled" && eventRes.value.ok) {
        setPrefetchedEvent((await eventRes.value.json()) as EventMarketDetailResponse);
      }
    } catch {
      // Background prefetch best-effort only.
    }
  }, []);

  const refreshData = useCallback(async () => {
    await Promise.all([fetchOverview(), fetchOrders(), fetchPortfolio(walletAddress), prefetchMarkets()]);
  }, [fetchOverview, fetchOrders, fetchPortfolio, prefetchMarkets, walletAddress]);

  useEffect(() => {
    const detect = () => {
      const list: Array<{ kind: Exclude<WalletKind, "demo">; label: string }> = [];
      if (getProviderForKind("phantom")) list.push({ kind: "phantom", label: "Phantom" });
      if (getProviderForKind("solflare")) list.push({ kind: "solflare", label: "Solflare" });
      if (getProviderForKind("backpack")) list.push({ kind: "backpack", label: "Backpack" });
      setAvailableBrowserWallets(list);
    };
    detect();
    const timer = setTimeout(detect, 600);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    void prefetchMarkets();
    void fetchOrders();
    void fetchOverview().then(async (ov) => {
      const savedKind = window.localStorage.getItem("calder:walletKind") as WalletKind | null;
      if (savedKind === "demo" && ov?.demoEnabled && ov.demoWalletPubkey) {
        setWalletKind("demo");
        setWalletAddress(ov.demoWalletPubkey);
        return;
      }
      if (savedKind && savedKind !== "demo") {
        const provider = getProviderForKind(savedKind);
        if (provider) {
          try {
            const connected = await provider.connect({ onlyIfTrusted: true });
            const key = connected?.publicKey?.toBase58() ?? provider.publicKey?.toBase58() ?? null;
            if (key) {
              setWalletKind(savedKind);
              setWalletAddress(key);
            }
          } catch {
            // Silent auto-connect failure.
          }
        }
      }
    });
    }, [fetchOrders, fetchOverview, prefetchMarkets]);

  useEffect(() => {
    void fetchPortfolio(walletAddress);
  }, [walletAddress, fetchPortfolio]);

  const connectBrowserWallet = useCallback(
    async (kind: Exclude<WalletKind, "demo">) => {
      const provider = getProviderForKind(kind);
      if (!provider) {
        pushToast({
          kind: "error",
          title: `${kind.charAt(0).toUpperCase() + kind.slice(1)} extension not detected`,
          detail: "Install a Solana browser wallet or select Devnet Demo Wallet.",
        });
        return;
      }
      setConnecting(true);
      try {
        const res = await provider.connect();
        const key = res?.publicKey?.toBase58() ?? provider.publicKey?.toBase58();
        if (!key) throw new Error("Wallet did not return a public key");
        setWalletKind(kind);
        setWalletAddress(key);
        window.localStorage.setItem("calder:walletKind", kind);
        setModalOpen(false);
        pushToast({ kind: "success", title: "Wallet connected", detail: key });
      } catch (err) {
        pushToast({
          kind: "error",
          title: "Connection rejected",
          detail: err instanceof Error ? err.message : "Could not connect wallet",
        });
      } finally {
        setConnecting(false);
      }
    },
    [pushToast],
  );

  const connectDemoWallet = useCallback(async () => {
    if (!overview?.demoEnabled || !overview.demoWalletPubkey) {
      pushToast({
        kind: "error",
        title: "Demo wallet unavailable",
        detail: "Start client on localhost with local Devnet signer keys.",
      });
      return;
    }
    setWalletKind("demo");
    setWalletAddress(overview.demoWalletPubkey);
    window.localStorage.setItem("calder:walletKind", "demo");
    setModalOpen(false);
    pushToast({
      kind: "success",
      title: "Devnet Demo Wallet connected",
      detail: overview.demoWalletPubkey,
    });
  }, [overview, pushToast]);

  const disconnect = useCallback(async () => {
    if (walletKind && walletKind !== "demo") {
      try {
        await getProviderForKind(walletKind)?.disconnect();
      } catch {
        // Ignore disconnect cleanup error.
      }
    }
    setWalletKind(null);
    setWalletAddress(null);
    setPortfolio(null);
    window.localStorage.removeItem("calder:walletKind");
  }, [walletKind]);

  const executePreparedTx = useCallback(
    async (preparePromise: Promise<Response>) => {
      const response = await preparePromise;
      const body = (await response.json()) as PrepareTxResponse | { error?: string };
      if (!response.ok || !("mode" in body)) {
        throw new Error(("error" in body && body.error) || "Transaction preparation failed");
      }

      if (body.mode === "demo") {
        await refreshData();
        pushToast({
          kind: "success",
          title: String(body.summary.action ?? "Transaction confirmed"),
          detail: body.pythPublished ? "Auto-published fresh Pyth price on-chain" : "Confirmed on Solana Devnet",
          txSignature: body.signature,
        });
        return { signature: body.signature, pythPublished: body.pythPublished };
      }

      if (!walletKind || walletKind === "demo") {
        throw new Error("Connect a Solana browser wallet to sign this transaction");
      }
      const provider = getProviderForKind(walletKind);
      if (!provider) {
        throw new Error("Wallet provider disconnected");
      }

      const rawBytes = Uint8Array.from(atob(body.transactionBase64), (c) => c.charCodeAt(0));
      const tx = Transaction.from(rawBytes);
      const signed = await provider.signTransaction(tx);
      const serialized = signed.serialize();
      let binary = "";
      for (let i = 0; i < serialized.length; i++) {
        binary += String.fromCharCode(serialized[i]!);
      }
      const signedTransactionBase64 = btoa(binary);

      const submitRes = await fetch("/api/tx/submit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ signedTransactionBase64 }),
      });
      const submitJson = (await submitRes.json()) as { signature?: string; error?: string; pythRefreshed?: boolean };
      if (!submitRes.ok || !submitJson.signature) {
        throw new Error(submitJson.error || "Transaction submission failed");
      }

      await refreshData();
      pushToast({
        kind: "success",
        title: String(body.summary.action ?? "Transaction confirmed"),
        detail: submitJson.pythRefreshed ? "Pyth refreshed right before broadcast" : "Confirmed on Solana Devnet",
        txSignature: submitJson.signature,
      });
      return { signature: submitJson.signature, pythPublished: body.pythPublished || submitJson.pythRefreshed };
    },
    [pushToast, refreshData, walletKind],
  );

  const value = useMemo<WalletContextValue>(
    () => ({
      overview,
      orders,
      portfolio,
      prefetchedPerp,
      prefetchedEvent,
      walletAddress,
      walletKind,
      connecting,
      modalOpen,
      availableBrowserWallets,
      setModalOpen,
      connectBrowserWallet,
      connectDemoWallet,
      disconnect,
      refreshData,
      executePreparedTx,
      pushToast,
    }),
    [
      overview,
      orders,
      portfolio,
      prefetchedPerp,
      prefetchedEvent,
      walletAddress,
      walletKind,
      connecting,
      modalOpen,
      availableBrowserWallets,
      connectBrowserWallet,
      connectDemoWallet,
      disconnect,
      refreshData,
      executePreparedTx,
      pushToast,
    ],
  );

  return (
    <WalletContext.Provider value={value}>
      {children}

      {toasts.length > 0 && (
        <div className="fixed bottom-4 right-4 z-50 flex w-full max-w-sm flex-col gap-2 px-4 sm:px-0">
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className={`rounded-xl border px-4 py-3 shadow-2xl backdrop-blur-md ${
                toast.kind === "error"
                  ? "border-[#F43F5E]/40 bg-[#1B1216]/95 text-[#FFE4E8]"
                  : toast.kind === "success"
                    ? "border-[#10B981]/35 bg-[#0F1B17]/95 text-[#E8FFF6]"
                    : "border-[#323248] bg-[#171725]/95 text-[#F3F4F8]"
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-semibold">{toast.title}</div>
                  {toast.detail && <div className="mt-0.5 truncate text-[11px] opacity-80">{toast.detail}</div>}
                  {toast.txSignature && (
                    <a
                      href={explorerTxUrl(toast.txSignature, overview?.network ?? "devnet")}
                      target="_blank"
                      rel="noreferrer"
                      className="mt-1.5 inline-flex items-center gap-1 font-mono-num text-[11px] font-medium text-[#EA6A32] hover:underline"
                    >
                      View on Explorer ↗
                    </a>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setToasts((prev) => prev.filter((item) => item.id !== toast.id))}
                  className="text-xs opacity-60 hover:opacity-100"
                >
                  ✕
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </WalletContext.Provider>
  );
}

export function useWallet() {
  const ctx = useContext(WalletContext);
  if (!ctx) throw new Error("useWallet must be used inside WalletProvider");
  return ctx;
}
