import { createHash } from "node:crypto";
import { BN } from "@coral-xyz/anchor";
import type { PublicKey } from "@solana/web3.js";
import type { ReviewedMarket } from "../common/config.ts";
import type { CalderSigner } from "../common/signer.ts";
import { fingerprint, MarketUnavailable, VENUE } from "../relayer/venues/polymarket.ts";
import type { Market } from "../relayer/venues/polymarket.ts";

export function requireReview(market: Market, reviews: Map<string, ReviewedMarket>): ReviewedMarket {
  const approved = reviews.get(market.id);
  if (!approved || approved.fingerprint !== fingerprint(market)) throw new MarketUnavailable("Market metadata needs a Calder listing review");
  return approved;
}

export function requireOpen(market: Market, approved: ReviewedMarket, now: number): void {
  if (!market.open || approved.closesAt <= now || approved.closesAt > Math.min(market.endTime, market.gameStartTime ?? market.endTime)) {
    throw new MarketUnavailable("Market is outside its approved trading window");
  }
}

export function eventListing(app: PublicKey, market: Market, approved: ReviewedMarket, now: number, sign: CalderSigner) {
  requireOpen(market, approved, now);
  const assets = { crypto: { crypto: {} }, metals: { metals: {} }, fx: { fx: {} }, equities: { equities: {} } };
  const listing = {
    app, venue: VENUE, venueMarket: market.id, category: approved.category,
    venueClosesAt: new BN(market.endTime), closesAt: new BN(approved.closesAt),
    tags: approved.tags.map((tag) => [...createHash("sha256").update(`calder-event/${tag}`).digest()]),
    assetClass: approved.assetClass ? assets[approved.assetClass] : null,
    expiresAt: new BN(Math.min(now + 60, approved.closesAt)),
  };
  return { listing: { ...listing, app: app.toBase58(), venueClosesAt: market.endTime, closesAt: approved.closesAt,
    expiresAt: listing.expiresAt.toNumber() }, ...sign("listing", listing) };
}
