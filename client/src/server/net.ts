import { Resolver } from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import { Connection, SendTransactionError } from "@solana/web3.js";
import type { BlockhashWithExpiryBlockHeight, Commitment, GetLatestBlockhashConfig, SendOptions } from "@solana/web3.js";
import { getServerConfig } from "./env";

const dnsResolver = new Resolver();
const httpsKeepAliveAgent = new https.Agent({ keepAlive: true });
const httpKeepAliveAgent = new http.Agent({ keepAlive: true });
const ipv4Cache = new Map<string, { addresses: string[]; expiresAt: number }>();
const stickyIpv4Hosts = new Set<string>();

async function resolveIpv4(hostname: string): Promise<string[]> {
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(hostname)) return [hostname];
  const cached = ipv4Cache.get(hostname);
  if (cached && cached.expiresAt > Date.now()) return cached.addresses;
  const addresses = await dnsResolver.resolve4(hostname);
  if (!addresses.length) throw new Error(`No IPv4 addresses resolved for ${hostname}`);
  ipv4Cache.set(hostname, { addresses, expiresAt: Date.now() + 60_000 });
  return addresses;
}

function isDnsOrTransportError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const cause = "cause" in error ? (error as { cause?: { code?: string; message?: string } }).cause : undefined;
  const code = cause?.code ?? "";
  const msg = `${error.message} ${cause?.message ?? ""}`;
  return (
    code === "ENOTFOUND" ||
    code === "EAI_AGAIN" ||
    code === "ECONNRESET" ||
    code === "ETIMEDOUT" ||
    /ENOTFOUND|EAI_AGAIN|fetch failed|ECONNRESET|ETIMEDOUT|timeout|timed out/i.test(msg)
  );
}

async function toRequestBody(body: BodyInit | null | undefined): Promise<Buffer | undefined> {
  if (body == null) return undefined;
  if (typeof body === "string") return Buffer.from(body, "utf8");
  if (Buffer.isBuffer(body)) return body;
  if (body instanceof Uint8Array) return Buffer.from(body);
  if (body instanceof ArrayBuffer) return Buffer.from(body);
  return Buffer.from(await new Response(body).arrayBuffer());
}

function normalizeHeaders(headers?: HeadersInit): Record<string, string> {
  const out: Record<string, string> = {};
  if (!headers) return out;
  new Headers(headers).forEach((value, key) => {
    out[key] = value;
  });
  return out;
}

async function nodeHttpFallback(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const target = new URL(typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url);
  const ips = target.hostname === "localhost" || target.hostname === "127.0.0.1"
    ? ["127.0.0.1"]
    : await resolveIpv4(target.hostname);
  const body = await toRequestBody(init?.body);
  const headers = normalizeHeaders(init?.headers);
  if (body && !Object.keys(headers).some((k) => k.toLowerCase() === "content-length")) {
    headers["content-length"] = String(body.byteLength);
  }
  const client = target.protocol === "http:" ? http : https;
  const agent = target.protocol === "http:" ? httpKeepAliveAgent : httpsKeepAliveAgent;

  return await new Promise<Response>((resolve, reject) => {
    const req = client.request(
      {
        protocol: target.protocol,
        hostname: target.hostname,
        port: target.port || undefined,
        path: `${target.pathname}${target.search}`,
        method: init?.method ?? "GET",
        headers,
        agent,
        lookup: (_host, opts, cb) =>
          opts && typeof opts === "object" && "all" in opts && opts.all
            ? cb(null, ips.map((address) => ({ address, family: 4 })))
            : cb(null, ips[0]!, 4),
        signal: init?.signal ?? undefined,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer | string) => {
          chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
        });
        res.on("end", () => {
          const responseHeaders = new Headers();
          for (const [k, v] of Object.entries(res.headers)) {
            if (typeof v === "string") responseHeaders.set(k, v);
            else if (Array.isArray(v)) responseHeaders.set(k, v.join(", "));
          }
          resolve(
            new Response(Buffer.concat(chunks), {
              status: res.statusCode ?? 500,
              statusText: res.statusMessage ?? "",
              headers: responseHeaders,
            }),
          );
        });
      },
    );
    req.on("error", (err) => {
      ipv4Cache.delete(target.hostname);
      reject(err);
    });
    if (body) req.write(body);
    req.end();
  });
}

export async function resilientFetch(input: RequestInfo | URL, init?: RequestInit & { timeoutMs?: number }): Promise<Response> {
  const timeoutMs = init?.timeoutMs ?? 8_000;
  const signal = init?.signal
    ? AbortSignal.any([init.signal, AbortSignal.timeout(timeoutMs)])
    : AbortSignal.timeout(timeoutMs);
  const urlObj = new URL(typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url);

  if (stickyIpv4Hosts.has(urlObj.hostname)) {
    return await nodeHttpFallback(input, { ...init, signal });
  }

  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await fetch(input, { ...init, signal, cache: init?.cache ?? "no-store" });
      return response;
    } catch (error) {
      lastError = error;
      if (!isDnsOrTransportError(error)) throw error;
      stickyIpv4Hosts.add(urlObj.hostname);
      try {
        return await nodeHttpFallback(input, { ...init, signal });
      } catch (fallbackError) {
        lastError = fallbackError;
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Network request failed");
}

export async function fetchJson<T>(url: string | URL, init?: RequestInit & { timeoutMs?: number }): Promise<T> {
  const response = await resilientFetch(url, init);
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} from ${new URL(url.toString()).hostname}`);
  }
  return (await response.json()) as T;
}

export class CalderRpcConnection extends Connection {
  private rentCache = new Map<string, { lamports: number; expires: number }>();
  private blockhashCache?: { expires: number; value: Promise<BlockhashWithExpiryBlockHeight> };

  constructor(endpoint: string, commitment: Commitment = "confirmed", wsEndpoint?: string) {
    super(endpoint, {
      commitment,
      wsEndpoint,
      fetch: (url, opts) => resilientFetch(url, { ...opts, timeoutMs: 12_000 }),
    });
  }

  override async getMinimumBalanceForRentExemption(bytes: number, commitment?: Commitment): Promise<number> {
    const key = `${bytes}:${commitment ?? this.commitment ?? "confirmed"}`;
    const hit = this.rentCache.get(key);
    if (hit && hit.expires > Date.now()) return hit.lamports;
    const lamports = await super.getMinimumBalanceForRentExemption(bytes, commitment);
    if (lamports > 0) this.rentCache.set(key, { lamports, expires: Date.now() + 60_000 });
    return lamports;
  }

  override async getLatestBlockhash(
    commitmentOrConfig?: Commitment | GetLatestBlockhashConfig,
  ): Promise<BlockhashWithExpiryBlockHeight> {
    const commitment = typeof commitmentOrConfig === "string" ? commitmentOrConfig : commitmentOrConfig?.commitment;
    if (commitment !== "confirmed" || (typeof commitmentOrConfig === "object" && commitmentOrConfig.minContextSlot !== undefined)) {
      return super.getLatestBlockhash(commitmentOrConfig);
    }
    if (this.blockhashCache && this.blockhashCache.expires > Date.now()) {
      return this.blockhashCache.value;
    }
    const entry = {
      expires: Date.now() + 8_000,
      value: super.getLatestBlockhash(commitmentOrConfig),
    };
    this.blockhashCache = entry;
    try {
      return await entry.value;
    } catch (error) {
      if (this.blockhashCache === entry) this.blockhashCache = undefined;
      throw error;
    }
  }
}

let sharedConnection: CalderRpcConnection | null = null;

export async function submitSignedTransaction(
  connection: Connection,
  raw: Buffer,
  signature: string,
  commitment: Commitment,
  options: SendOptions,
  lastValidBlockHeight?: number,
): Promise<string> {
  const target =
    commitment === "max" || commitment === "root"
      ? "finalized"
      : commitment === "recent"
        ? "processed"
        : commitment === "single" || commitment === "singleGossip"
          ? "confirmed"
          : commitment;
  const deadline = Date.now() + 90_000;
  let lastError: unknown;
  let mayHaveBeenSubmitted = false;
  let lastBroadcast = 0;
  let lastExpiryCheck = 0;

  while (Date.now() < deadline) {
    if (Date.now() - lastBroadcast >= 2_000) {
      lastBroadcast = Date.now();
      try {
        const returned = await connection.sendRawTransaction(raw, options);
        mayHaveBeenSubmitted = true;
        if (returned !== signature) {
          throw new Error(`RPC returned unexpected signature (${returned})`);
        }
      } catch (error) {
        if (error instanceof SendTransactionError && error.logs && !mayHaveBeenSubmitted) throw error;
        mayHaveBeenSubmitted = true;
        lastError = error;
      }
    }
    try {
      const {
        value: [status],
      } = await connection.getSignatureStatuses([signature], { searchTransactionHistory: true });
      const reached =
        status?.confirmationStatus === "finalized" ||
        (target !== "finalized" && status?.confirmationStatus === "confirmed") ||
        (target === "processed" && status?.confirmationStatus === "processed");
      if (reached && status?.err) {
        throw new SendTransactionError({
          action: "send",
          signature,
          transactionMessage: `Transaction failed: ${JSON.stringify(status.err)}`,
        });
      }
      if (reached && status?.err === null) return signature;
    } catch (error) {
      if (error instanceof SendTransactionError) throw error;
      lastError = error;
    }
    if (lastValidBlockHeight !== undefined && Date.now() - lastExpiryCheck >= 2_000) {
      lastExpiryCheck = Date.now();
      const currentBlockHeight = await connection.getBlockHeight(commitment);
      if (currentBlockHeight > lastValidBlockHeight) {
        throw new Error(`Transaction ${signature} expired before confirmation. Check Explorer before retrying.`);
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw lastError instanceof Error ? lastError : new Error(`Transaction confirmation timeout: ${signature}`);
}

export function getRpcConnection(commitment: Commitment = "confirmed"): CalderRpcConnection {
  const { rpcUrl, rpcWsUrl } = getServerConfig();
  if (!sharedConnection || sharedConnection.rpcEndpoint !== rpcUrl) {
    sharedConnection = new CalderRpcConnection(rpcUrl, commitment, rpcWsUrl);
  }
  return sharedConnection;
}
