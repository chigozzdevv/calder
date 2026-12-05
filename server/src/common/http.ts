import { createServer } from "node:http";
import { MarketUnavailable } from "../relayer/venues/polymarket.ts";

export function serveJson(port: number, handle: (url: URL) => Promise<unknown | undefined>) {
  createServer(async (request, response) => {
    const reply = (status: number, payload: unknown) => {
      response.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
      response.end(JSON.stringify(payload));
    };
    if (request.method !== "GET") return reply(405, { error: "Use GET" });
    try {
      const url = new URL(request.url || "/", "http://localhost");
      if (url.pathname === "/health") return reply(200, { ok: true });
      const data = await handle(url);
      if (data === undefined) return reply(404, { error: "Route not found" });
      reply(200, data);
    } catch (error) {
      if (error instanceof MarketUnavailable) return reply(422, { error: error.message });
      console.error(error instanceof Error ? error.message : error);
      reply(502, { error: "Unable to serve the market request" });
    }
  }).listen(port, "127.0.0.1", () => console.log(`Listening on 127.0.0.1:${port}`));
}
