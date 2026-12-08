import assert from "node:assert/strict";
import test from "node:test";
import { Ed25519Program, Keypair } from "@solana/web3.js";
import { calderProgram } from "../src/common/rpc.ts";
import { calderSigner } from "../src/common/signer.ts";
import { eventListing, requireReview } from "../src/listing/event-listing.ts";
import { signedQuote } from "../src/relayer/prices.ts";
import { fingerprint, Polymarket } from "../src/relayer/venues/polymarket.ts";

const conditionId = `0x${"aa".repeat(32)}`;
const gamma = {
  id: "123", conditionId, question: "Will A win?", description: "Resolves from the official result.",
  endDate: "2099-01-01T00:00:00Z", outcomes: '["No","Yes"]', clobTokenIds: '["1","2"]', version: "v1",
  closed: false, acceptingOrders: true, enableOrderBook: true,
};

test("signs only reviewed listings and depth-averages the YES order book", async () => {
  const venue = new Polymarket(async (input) => {
    const url = new URL(input.toString());
    if (url.hostname === "gamma-api.polymarket.com") return Response.json(gamma);
    assert.equal(url.searchParams.get("token_id"), "2");
    return Response.json({ market: conditionId, asset_id: "2", timestamp: Date.now().toString(),
      bids: [{ price: "0.30", size: "1" }, { price: "0.40", size: "1000" }],
      asks: [{ price: "0.60", size: "1000" }, { price: "0.50", size: "500" }],
    });
  });
  process.env.CALDER_RPC_URL ??= "http://127.0.0.1:8899";
  const program = await calderProgram();
  const key = Keypair.generate();
  const sign = calderSigner(program, "mainnet", key);
  const market = await venue.market("123");
  const approved = { id: market.id, category: "sports", fingerprint: fingerprint(market), closesAt: market.endTime, tags: ["sports-a"] };
  const reviews = new Map([[approved.id, approved]]);
  assert.throws(() => requireReview({ ...market, rules: "Amended wording" }, reviews), /review/);
  const listing = eventListing(key.publicKey, market, approved, Math.floor(Date.now() / 1_000), sign);
  assert.equal(listing.listing.venueMarket, "123");
  const quote = await signedQuote("123", venue, reviews, sign);
  assert.equal(quote.update.bid, 399_900);
  assert.equal(quote.update.bidDepth, 400_300_000);
  assert.equal(quote.update.ask, 545_455);
  assert.equal(quote.update.askDepth, 500_000_000);
  const message = Buffer.from(quote.message, "base64");
  assert.ok(message.subarray(0, -32).equals(Buffer.from("calder.markets/mainnet/update")));
  const instruction = Ed25519Program.createInstructionWithPrivateKey({ privateKey: key.secretKey, message });
  assert.deepEqual(Buffer.from(quote.signature, "base64"), instruction.data.subarray(48, 112));
});

test("requires a final resolution for the same condition and checks the YES fraction", async () => {
  let row = { condition_id: conditionId, status: "posed", payouts: [750_000, 250_000] };
  const venue = new Polymarket(async (input) => new URL(input.toString()).hostname === "gamma-api.polymarket.com"
    ? Response.json({ ...gamma, closed: true, outcomePrices: '["0.75","0.25"]', umaResolutionStatus: "resolved" })
    : Response.json({ data: [row] }));
  const market = await venue.market("123");
  assert.equal(await venue.finalResult(market), null);
  row = { ...row, status: "resolved" };
  assert.equal(await venue.finalResult(market), 250_000n);
  row = { ...row, payouts: [250_000, 750_000] };
  await assert.rejects(venue.finalResult(market), /differs/);
  row = { ...row, payouts: [750_000, 250_001] };
  await assert.rejects(venue.finalResult(market), /differs/);
});

test("reads v2 results from resolutionStatus but keeps v2 markets out of quoting", async () => {
  let record: Record<string, unknown> = { ...gamma, version: "v2", resolutionStatus: "active", outcomePrices: '["0.75","0.25"]' };
  let row = { condition_id: conditionId, status: "resolved", payouts: [750_000, 250_000] };
  const venue = new Polymarket(async (input) => new URL(input.toString()).hostname === "gamma-api.polymarket.com"
    ? Response.json(record)
    : Response.json({ data: [row] }));
  await assert.rejects(venue.market("123"), /Unsupported Polymarket market version/);
  const reviewed = await venue.market("123", { forResult: true });
  assert.equal(reviewed.version, "v2");
  assert.equal(fingerprint(reviewed), fingerprint({ ...reviewed, version: "v1" }));
  assert.equal(await venue.finalResult(reviewed), null);
  record = { ...record, closed: true, umaResolutionStatus: "resolved" };
  assert.equal(await venue.finalResult(await venue.market("123", { forResult: true })), null);
  record = { ...record, resolutionStatus: "resolved" };
  assert.equal(await venue.finalResult(await venue.market("123", { forResult: true })), 250_000n);
  row = { ...row, payouts: [250_000, 750_000] };
  await assert.rejects(venue.finalResult(await venue.market("123", { forResult: true })), /differs/);
  record = { ...record, version: "v3" };
  await assert.rejects(venue.market("123", { forResult: true }), /Unsupported Polymarket market version/);
});

test("retries transient venue failures without signing stale prices", async () => {
  let calls = 0;
  const venue = new Polymarket(async () => {
    calls++;
    if (calls === 1) throw new TypeError("fetch failed");
    if (calls === 2) return new Response(null, { status: 503 });
    return Response.json(gamma);
  });
  assert.equal((await venue.market("123")).id, "123");
  assert.equal(calls, 3);
});

test("refuses an old or cached order book response and accepts unchanged live books", async () => {
  let mode: "stale-date" | "cache-hit" | "quiet-live" = "stale-date";
  const venue = new Polymarket(async (input) => {
    if (new URL(input.toString()).hostname === "gamma-api.polymarket.com") return Response.json(gamma);
    const body = {
      market: conditionId, asset_id: "2", timestamp: (Date.now() - 30_000).toString(),
      bids: [{ price: "0.40", size: "1000" }], asks: [{ price: "0.50", size: "1000" }],
    };
    if (mode === "stale-date") {
      return Response.json(body, { headers: { date: new Date(Date.now() - 30_000).toUTCString() } });
    }
    if (mode === "cache-hit") {
      return Response.json(body, { headers: { "cf-cache-status": "HIT" } });
    }
    return Response.json(body, { headers: { "cf-cache-status": "DYNAMIC", date: new Date().toUTCString() } });
  });
  process.env.CALDER_RPC_URL ??= "http://127.0.0.1:8899";
  const program = await calderProgram();
  const key = Keypair.generate();
  const market = await venue.market("123");
  const reviews = new Map([[market.id, {
    id: market.id, category: "sports", fingerprint: fingerprint(market), closesAt: market.endTime, tags: [],
  }]]);
  const sign = calderSigner(program, "mainnet", key);
  await assert.rejects(signedQuote("123", venue, reviews, sign), /freshness window/);
  mode = "cache-hit";
  await assert.rejects(signedQuote("123", venue, reviews, sign), /served from cache/);
  mode = "quiet-live";
  const quote = await signedQuote("123", venue, reviews, sign);
  assert.ok(Math.abs(quote.update.readAt - Math.floor(Date.now() / 1_000)) <= 2);
});
