"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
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
import { friendlyTxError } from "@/lib/tx-errors";
import { api } from "@/lib/api";

type LegacyWalletKind = "phantom" | "solflare" | "backpack";
export type WalletKind = LegacyWalletKind | `standard:${string}`;

interface WalletStandardAccount {
  address: string;
  publicKey: Uint8Array;
  chains: readonly string[];
}

interface WalletStandardWallet {
  name: string;
  icon?: string;
  chains: readonly string[];
  accounts: readonly WalletStandardAccount[];
  features: Record<string, unknown>;
}

interface WalletStandardConnectFeature {
  connect(input?: { silent?: boolean }): Promise<{ accounts: readonly WalletStandardAccount[] }>;
}

interface WalletStandardDisconnectFeature {
  disconnect(): Promise<void>;
}

interface WalletStandardSignTransactionFeature {
  signTransaction(input: {
    account: WalletStandardAccount;
    chain: string;
    transaction: Uint8Array;
  }): Promise<readonly { signedTransaction: Uint8Array }[]>;
}

interface BrowserWalletOption {
  kind: WalletKind;
  label: string;
  icon?: string;
  standardWallet?: WalletStandardWallet;
}

interface BrowserSolanaProvider {
  icon?: string;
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
  availableBrowserWallets: BrowserWalletOption[];
  walletDiscoveryComplete: boolean;
  setModalOpen: (open: boolean) => void;
  connectBrowserWallet: (kind: WalletKind, silent?: boolean) => Promise<void>;
  disconnect: () => Promise<void>;
  refreshData: () => Promise<void>;
  executePreparedTx: (preparePromise: Promise<Response>) => Promise<{ signature: string }>;
  pushToast: (toast: Omit<ToastItem, "id">) => void;
}

const WalletContext = createContext<WalletContextValue | null>(null);

function getProviderForKind(kind: LegacyWalletKind): BrowserSolanaProvider | null {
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

function getWalletStandardFeature<T>(wallet: WalletStandardWallet, name: string): T | null {
  return (wallet.features[name] as T | undefined) ?? null;
}

function walletStandardKind(name: string): WalletKind {
  const normalized = name.toLowerCase();
  if (normalized.includes("phantom")) return "phantom";
  if (normalized.includes("solflare")) return "solflare";
  if (normalized.includes("backpack")) return "backpack";
  return `standard:${name}`;
}

function supportsCalderWalletFlow(wallet: WalletStandardWallet): boolean {
  const connect = getWalletStandardFeature<WalletStandardConnectFeature>(wallet, "standard:connect");
  const sign = getWalletStandardFeature<WalletStandardSignTransactionFeature>(wallet, "solana:signTransaction");
  return wallet.chains.some((chain) => chain.startsWith("solana:")) &&
    typeof connect?.connect === "function" && typeof sign?.signTransaction === "function";
}

function chainForNetwork(network: string | undefined): string {
  const cluster = network === "mainnet" || network === "testnet" ? network : "devnet";
  return `solana:${cluster}`;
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
  const [availableBrowserWallets, setAvailableBrowserWallets] = useState<BrowserWalletOption[]>([]);
  const [walletDiscoveryComplete, setWalletDiscoveryComplete] = useState(false);
  const autoConnectAttempted = useRef(false);

  const pushToast = useCallback((toast: Omit<ToastItem, "id">) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { ...toast, id }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 6_500);
  }, []);

  const fetchOverview = useCallback(async () => {
    try {
      const res = await fetch(api("/api/overview"), { cache: "no-store" });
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
      const res = await fetch(api("/api/orders"), { cache: "no-store" });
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
      const res = await fetch(api(`/api/portfolio?owner=${encodeURIComponent(owner)}`), { cache: "no-store" });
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
        fetch(api("/api/markets/perp"), { cache: "no-store" }),
        fetch(api("/api/markets/event"), { cache: "no-store" }),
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
    const standardWallets = new Map<string, WalletStandardWallet>();
    const detect = () => {
      const list: BrowserWalletOption[] = [...standardWallets.values()]
        .filter(supportsCalderWalletFlow)
        .map((wallet) => ({
          kind: walletStandardKind(wallet.name),
          label: wallet.name,
          icon: wallet.icon,
          standardWallet: wallet,
        }));
      const registeredKinds = new Set(list.map((wallet) => wallet.kind));
      const legacyWallets: Array<{ kind: LegacyWalletKind; label: string }> = [
        { kind: "phantom", label: "Phantom" },
        { kind: "solflare", label: "Solflare" },
        { kind: "backpack", label: "Backpack" },
      ];
      for (const wallet of legacyWallets) {
        const provider = getProviderForKind(wallet.kind);
        if (!registeredKinds.has(wallet.kind) && provider) list.push({ ...wallet, icon: provider.icon });
      }
      setAvailableBrowserWallets(list);
      setWalletDiscoveryComplete(true);
    };

    const registerWallets = (...wallets: WalletStandardWallet[]) => {
      for (const wallet of wallets) {
        if (supportsCalderWalletFlow(wallet)) standardWallets.set(wallet.name, wallet);
      }
      detect();
    };
    const handleWalletRegistration = (event: Event) => {
      const callback = (event as CustomEvent<(api: { register: typeof registerWallets }) => void>).detail;
      if (typeof callback === "function") callback({ register: registerWallets });
    };

    window.addEventListener("wallet-standard:register-wallet", handleWalletRegistration);
    window.dispatchEvent(new CustomEvent("wallet-standard:app-ready", { detail: { register: registerWallets } }));
    window.addEventListener("focus", detect);
    detect();
    let attempts = 0;
    const timer = window.setInterval(() => {
      detect();
      attempts += 1;
      if (attempts >= 10) window.clearInterval(timer);
    }, 300);
    return () => {
      window.removeEventListener("wallet-standard:register-wallet", handleWalletRegistration);
      window.removeEventListener("focus", detect);
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    void prefetchMarkets();
    void fetchOrders();
    void fetchOverview();
  }, [fetchOrders, fetchOverview, prefetchMarkets]);

  useEffect(() => {
    void fetchPortfolio(walletAddress);
  }, [walletAddress, fetchPortfolio]);

  // 10s background poll while tab is visible so landing markets, orders, and vault stats stay live.
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      void fetchOverview();
      void fetchOrders();
      if (walletAddress) {
        void fetchPortfolio(walletAddress);
      }
    }, 10_000);
    return () => window.clearInterval(timer);
  }, [fetchOrders, fetchOverview, fetchPortfolio, walletAddress]);

  const connectBrowserWallet = useCallback(
    async (kind: WalletKind, silent = false) => {
      const option = availableBrowserWallets.find((wallet) => wallet.kind === kind);
      const standardWallet = option?.standardWallet;
      const provider = standardWallet ? null : getProviderForKind(kind as LegacyWalletKind);
      if (!standardWallet && !provider) {
        if (!silent) pushToast({ kind: "error", title: "Wallet not detected" });
        return;
      }
      setConnecting(true);
      try {
        let key: string | undefined;
        if (standardWallet) {
          const connectFeature = getWalletStandardFeature<WalletStandardConnectFeature>(standardWallet, "standard:connect");
          if (!connectFeature) throw new Error("Wallet does not support connection");
          const targetChain = chainForNetwork(overview?.network);
          const result = await connectFeature.connect(silent ? { silent: true } : undefined);
          const account = result.accounts.find((candidate) => candidate.chains.includes(targetChain));
          if (!account) throw new Error(`Wallet has no account for ${targetChain}`);
          key = account.address;
        } else {
          const res = await provider!.connect(silent ? { onlyIfTrusted: true } : undefined);
          key = res?.publicKey?.toBase58() ?? provider!.publicKey?.toBase58();
        }
        if (!key) throw new Error("Wallet did not return a public key");
        setWalletKind(kind);
        setWalletAddress(key);
        window.localStorage.setItem("calder:walletKind", kind);
        setModalOpen(false);
        if (!silent) pushToast({ kind: "success", title: "Wallet connected", detail: key });
      } catch (err) {
        if (silent) {
          window.localStorage.removeItem("calder:walletKind");
        } else {
          pushToast({
            kind: "error",
            title: "Connection rejected",
            detail: err instanceof Error ? err.message : "Could not connect wallet",
          });
        }
      } finally {
        setConnecting(false);
      }
    },
    [availableBrowserWallets, overview?.network, pushToast],
  );

  useEffect(() => {
    if (!overview || walletAddress || connecting || autoConnectAttempted.current) return;
    const savedKind = window.localStorage.getItem("calder:walletKind");
    if (savedKind === "demo") {
      window.localStorage.removeItem("calder:walletKind");
      autoConnectAttempted.current = true;
      return;
    }
    const savedWallet = availableBrowserWallets.find((wallet) => wallet.kind === savedKind);
    if (!savedWallet) return;
    autoConnectAttempted.current = true;
    void connectBrowserWallet(savedWallet.kind, true);
  }, [availableBrowserWallets, connectBrowserWallet, connecting, overview, walletAddress]);

  const disconnect = useCallback(async () => {
    if (walletKind) {
      try {
        const standardWallet = availableBrowserWallets.find((wallet) => wallet.kind === walletKind)?.standardWallet;
        const disconnectFeature = standardWallet && getWalletStandardFeature<WalletStandardDisconnectFeature>(standardWallet, "standard:disconnect");
        if (disconnectFeature) await disconnectFeature.disconnect();
        else await getProviderForKind(walletKind as LegacyWalletKind)?.disconnect();
      } catch {
        // Ignore disconnect cleanup error.
      }
    }
    setWalletKind(null);
    setWalletAddress(null);
    setPortfolio(null);
    window.localStorage.removeItem("calder:walletKind");
  }, [availableBrowserWallets, walletKind]);

  const executePreparedTx = useCallback(
    async (preparePromise: Promise<Response>) => {
      try {
        const response = await preparePromise;
        const body = (await response.json()) as PrepareTxResponse | { error?: string };
        if (!response.ok || !("mode" in body) || body.mode !== "wallet") {
          throw new Error(("error" in body && body.error) || "Transaction preparation failed");
        }

        if (!walletKind) {
          throw new Error("Connect a Solana browser wallet to sign this transaction");
        }
        const rawBytes = Uint8Array.from(atob(body.transactionBase64), (c) => c.charCodeAt(0));
        const tx = Transaction.from(rawBytes);
        const option = availableBrowserWallets.find((wallet) => wallet.kind === walletKind);
        const standardWallet = option?.standardWallet;
        let signed: Transaction;
        if (standardWallet) {
          const chain = chainForNetwork(overview?.network);
          const account = standardWallet.accounts.find((candidate) => candidate.address === walletAddress && candidate.chains.includes(chain));
          if (!account) throw new Error("Wallet account changed or is not available on the connected network");
          const signFeature = getWalletStandardFeature<WalletStandardSignTransactionFeature>(standardWallet, "solana:signTransaction");
          if (!signFeature) throw new Error("Wallet no longer supports transaction signing");
          const [result] = await signFeature.signTransaction({
            account,
            chain,
            transaction: Uint8Array.from(tx.serialize({ requireAllSignatures: false, verifySignatures: false })),
          });
          if (!result?.signedTransaction) throw new Error("Wallet did not return a signed transaction");
          signed = Transaction.from(result.signedTransaction);
        } else {
          const provider = getProviderForKind(walletKind as LegacyWalletKind);
          if (!provider) throw new Error("Wallet provider disconnected");
          signed = await provider.signTransaction(tx);
        }
        const serialized = signed.serialize();
        let binary = "";
        for (let i = 0; i < serialized.length; i++) {
          binary += String.fromCharCode(serialized[i]!);
        }
        const signedTransactionBase64 = btoa(binary);

        const submitRes = await fetch(api("/api/tx/submit"), {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            signedTransactionBase64,
            minContextSlot: body.minContextSlot,
            lastValidBlockHeight: body.lastValidBlockHeight,
          }),
        });
        const submitJson = (await submitRes.json()) as { signature?: string; error?: string };
        if (!submitRes.ok || !submitJson.signature) {
          throw new Error(submitJson.error || "Transaction submission failed");
        }

        pushToast({
          kind: "success",
          title: String(body.summary.action ?? "Transaction confirmed"),
          txSignature: submitJson.signature,
        });
        void refreshData();
        return { signature: submitJson.signature };
      } catch (error) {
        throw new Error(friendlyTxError(error));
      }
    },
    [availableBrowserWallets, overview?.network, pushToast, refreshData, walletAddress, walletKind],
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
      walletDiscoveryComplete,
      setModalOpen,
      connectBrowserWallet,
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
      walletDiscoveryComplete,
      connectBrowserWallet,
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
