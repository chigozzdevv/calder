import type { CandleInterval, CandlePoint } from "@/lib/types";

const HL_WS_URL = "wss://api.hyperliquid.xyz/ws";
const HEARTBEAT_MS = 5_000;
const MAX_SILENCE_MS = 25_000;

interface StreamClient {
  coin: string;
  interval: CandleInterval;
  controller: ReadableStreamDefaultController<Uint8Array>;
}

/** Shared server-side Hyperliquid WebSocket multiplexer emitting SSE candle updates. */
class CalderCandleStream {
  private readonly clients = new Map<number, StreamClient>();
  private readonly subscriptions = new Map<string, { type: "candle"; coin: string; interval: CandleInterval }>();
  private readonly confirmed = new Set<string>();
  private readonly encoder = new TextEncoder();
  private socket?: WebSocket;
  private heartbeat?: ReturnType<typeof setInterval>;
  private reconnectTimer?: ReturnType<typeof setTimeout>;
  private lastReplyAt = 0;
  private reconnectMs = 1_000;
  private nextClientId = 0;

  stream(coin: string, interval: CandleInterval, signal?: AbortSignal): Response {
    let clientId = 0;
    const cleanup = () => this.removeClient(clientId);

    const body = new ReadableStream<Uint8Array>({
      start: (controller) => {
        clientId = ++this.nextClientId;
        this.clients.set(clientId, { coin, interval, controller });
        controller.enqueue(this.encoder.encode("retry: 1500\n\n"));
        if (signal?.aborted) {
          this.removeClient(clientId);
          return;
        }
        signal?.addEventListener("abort", cleanup, { once: true });
        this.ensureSocket();
        this.syncSubscriptions();
      },
      cancel: () => {
        signal?.removeEventListener("abort", cleanup);
        this.removeClient(clientId);
      },
    });

    return new Response(body, {
      headers: {
        "cache-control": "no-cache, no-transform",
        "content-type": "text/event-stream; charset=utf-8",
        "x-accel-buffering": "no",
      },
    });
  }

  private removeClient(id: number): void {
    this.clients.delete(id);
    if (this.clients.size === 0) {
      this.disconnect();
    } else {
      this.syncSubscriptions();
    }
  }

  private ensureSocket(): void {
    if (this.socket || this.reconnectTimer || this.clients.size === 0) return;
    let ws: WebSocket;
    try {
      ws = new WebSocket(HL_WS_URL);
    } catch {
      this.scheduleReconnect();
      return;
    }
    this.socket = ws;
    this.lastReplyAt = Date.now();
    this.heartbeat = setInterval(() => {
      if (Date.now() - this.lastReplyAt > MAX_SILENCE_MS) {
        this.disconnect(ws);
        this.scheduleReconnect();
      } else if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ method: "ping" }));
      }
    }, HEARTBEAT_MS);
    this.heartbeat.unref?.();

    ws.onopen = () => {
      if (this.socket !== ws) return;
      this.lastReplyAt = Date.now();
      this.syncSubscriptions(true);
      ws.send(JSON.stringify({ method: "ping" }));
    };

    ws.onmessage = (event) => {
      if (this.socket !== ws || typeof event.data !== "string") return;
      try {
        const msg = JSON.parse(event.data) as { channel?: string; data?: unknown };
        if (msg.channel === "pong") {
          this.lastReplyAt = Date.now();
          this.reconnectMs = 1_000;
          this.broadcastHealth(true);
          return;
        }
        if (msg.channel === "subscriptionResponse") {
          const data = msg.data as { method?: string; subscription?: { coin?: string; interval?: string; type?: string } };
          if (data?.method === "subscribe" && data.subscription?.type === "candle") {
            const key = `${data.subscription.coin}:${data.subscription.interval}`;
            if (this.subscriptions.has(key)) {
              this.confirmed.add(key);
              this.lastReplyAt = Date.now();
              this.broadcastHealth(true);
            }
          }
          return;
        }
        if (msg.channel === "candle") {
          const rows = Array.isArray(msg.data) ? msg.data : [msg.data];
          for (const row of rows) {
            if (!row || typeof row !== "object") continue;
            const r = row as { t?: number; o?: string; h?: string; l?: string; c?: string; v?: string; s?: string; i?: string };
            const key = `${r.s}:${r.i}`;
            if (!this.subscriptions.has(key)) continue;
            const candle: CandlePoint = {
              time: Math.floor(Number(r.t) / 1000),
              open: Number(r.o),
              high: Number(r.h),
              low: Number(r.l),
              close: Number(r.c),
              volume: Number(r.v ?? 0),
            };
            if (!Number.isFinite(candle.time) || !Number.isFinite(candle.open) || !Number.isFinite(candle.close)) continue;
            this.confirmed.add(key);
            this.lastReplyAt = Date.now();
            this.reconnectMs = 1_000;
            const checkedAt = Date.now();
            for (const [id, client] of this.clients) {
              if (`${client.coin}:${client.interval}` === key) {
                this.send(id, "candle", {
                  candle,
                  checkedAt,
                  interval: client.interval,
                  symbol: client.coin,
                });
              }
            }
          }
        }
      } catch {
        // Ignore malformed websocket messages.
      }
    };

    ws.onerror = () => {
      this.disconnect(ws);
      this.scheduleReconnect();
    };
    ws.onclose = () => {
      this.disconnect(ws);
      this.scheduleReconnect();
    };
  }

  private syncSubscriptions(forceResend = false): void {
    const needed = new Map<string, { type: "candle"; coin: string; interval: CandleInterval }>();
    for (const client of this.clients.values()) {
      const key = `${client.coin}:${client.interval}`;
      needed.set(key, { type: "candle", coin: client.coin, interval: client.interval });
    }
    const ws = this.socket;
    const isOpen = ws?.readyState === WebSocket.OPEN;

    for (const [key, sub] of this.subscriptions) {
      if (!needed.has(key)) {
        this.subscriptions.delete(key);
        this.confirmed.delete(key);
        if (isOpen) ws.send(JSON.stringify({ method: "unsubscribe", subscription: sub }));
      }
    }
    for (const [key, sub] of needed) {
      const alreadyHad = this.subscriptions.has(key);
      if (!alreadyHad) this.subscriptions.set(key, sub);
      if (isOpen && (!alreadyHad || forceResend)) {
        ws.send(JSON.stringify({ method: "subscribe", subscription: sub }));
      }
    }
  }

  private disconnect(target?: WebSocket): void {
    if (target && this.socket !== target) return;
    if (this.heartbeat) clearInterval(this.heartbeat);
    this.heartbeat = undefined;
    const ws = this.socket;
    this.socket = undefined;
    this.confirmed.clear();
    try {
      ws?.close();
    } catch {
      // Ignore close errors.
    }
    if (this.clients.size > 0) this.broadcastHealth(false);
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer || this.clients.size === 0) return;
    const wait = this.reconnectMs;
    this.reconnectMs = Math.min(15_000, wait * 2);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = undefined;
      this.ensureSocket();
    }, wait);
    this.reconnectTimer.unref?.();
  }

  private broadcastHealth(available: boolean): void {
    const checkedAt = Date.now();
    for (const id of this.clients.keys()) {
      this.send(id, "health", { available, checkedAt });
    }
  }

  private send(id: number, event: string, data: unknown): void {
    const client = this.clients.get(id);
    if (!client) return;
    try {
      client.controller.enqueue(this.encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
    } catch {
      this.removeClient(id);
    }
  }
}

const g = globalThis as { __calderCandleStream?: CalderCandleStream };

export function getCalderCandleStream(): CalderCandleStream {
  if (!g.__calderCandleStream) {
    g.__calderCandleStream = new CalderCandleStream();
  }
  return g.__calderCandleStream;
}
