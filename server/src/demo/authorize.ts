import { createServer } from "node:http";
import { Wallet } from "@coral-xyz/anchor";
import { createCalder } from "@calder/sdk";
import { PublicKey } from "@solana/web3.js";
import { network, port, requireEnv, reviewedMarkets } from "../common/config.ts";
import { loadKeypair } from "../common/signer.ts";
import { requireOpen, requireReview } from "../listing/event-listing.ts";
import { MarketUnavailable, Polymarket } from "../relayer/venues/polymarket.ts";

const signer = await loadKeypair("CALDER_DEMO_SIGNER_KEYPAIR");
const appAddress = new PublicKey(requireEnv("CALDER_DEMO_APP"));
const reviews = await reviewedMarkets();
const venue = new Polymarket();
const calder = await createCalder({ network: network(), wallet: new Wallet(signer),
  rpcUrl: requireEnv("CALDER_RPC_URL"), rpcWsUrl: process.env.CALDER_RPC_WS_URL || undefined });
const app = await calder.apps.get(appAddress);

function integer(value: unknown): bigint {
  if (typeof value !== "string" || !/^(0|[1-9][0-9]{0,19})$/.test(value)) throw new Error("Invalid integer");
  const parsed = BigInt(value);
  if (parsed > 18_446_744_073_709_551_615n) throw new Error("Integer out of range");
  return parsed;
}

createServer(async (request, response) => {
  const reply = (status: number, payload: unknown) => {
    response.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
    response.end(JSON.stringify(payload));
  };
  if (request.method !== "POST" || request.url !== "/authorize") return reply(404, { error: "Route not found" });
  try {
    let body = "";
    for await (const part of request) {
      body += part.toString();
      if (body.length > 4096) throw new Error("Request too large");
    }
    const input = JSON.parse(body);
    const owner = new PublicKey(input.owner);
    const market = new PublicKey(input.market);
    if (input.outcome !== "yes" && input.outcome !== "no") throw new Error("Invalid outcome");
    const shares = integer(input.shares);
    const maxCost = integer(input.maxCost);
    const nonce = integer(input.nonce);
    if (shares === 0n) throw new Error("Invalid claim amount");
    const chainMarket = await calder.program.account.eventMarket.fetch(market);
    const [polymarket] = PublicKey.findProgramAddressSync(
      [Buffer.from("venue"), Buffer.from("polymarket")], calder.program.programId,
    );
    if (!chainMarket.venue.equals(polymarket) || !chainMarket.phase.listed) throw new Error("Market is not open on Polymarket");
    const source = await venue.market(chainMarket.venueMarket);
    const approved = requireReview(source, reviews);
    requireOpen(source, approved, Math.floor(Date.now() / 1000));
    if (chainMarket.venueClosesAt.toString() !== String(source.endTime) ||
        chainMarket.closesAt.toString() !== String(approved.closesAt)) throw new Error("Market listing has changed");
    const approval = await app.authorize({
      owner, market, outcome: input.outcome, shares, maxCost, nonce,
      expiresAt: () => BigInt(Math.floor(Date.now() / 1000) + 30),
    }, signer);
    reply(200, approval);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    if (error instanceof MarketUnavailable) return reply(422, { error: error.message });
    if (error instanceof Error && /unavailable|fetch failed|429|502|503|504|ECONNRESET|ETIMEDOUT/i.test(error.message)) {
      return reply(503, { error: "Market data or RPC is temporarily unavailable" });
    }
    reply(400, { error: "Unable to authorize claim" });
  }
}).listen(port("CALDER_DEMO_PORT", 8790), "127.0.0.1", () => console.log("Demo authorization server listening on localhost"));
