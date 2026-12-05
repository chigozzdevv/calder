import { BN } from "@coral-xyz/anchor";
import type { ReviewedMarket } from "../common/config.ts";
import type { CalderSigner } from "../common/signer.ts";
import { requireOpen, requireReview } from "../listing/event-listing.ts";
import { MarketUnavailable, VENUE } from "./venues/polymarket.ts";
import type { Polymarket } from "./venues/polymarket.ts";

export async function signedQuote(id: string, venue: Polymarket, reviews: Map<string, ReviewedMarket>, sign: CalderSigner) {
  const market = await venue.market(id);
  const approved = requireReview(market, reviews);
  requireOpen(market, approved, Math.floor(Date.now() / 1_000));
  const quote = await venue.orderBook(market);
  const now = Math.floor(Date.now() / 1_000);
  requireOpen(market, approved, now);
  if (quote.readAt < now - 4 || quote.readAt > now + 1) throw new MarketUnavailable("Polymarket order book is outside Calder's quote freshness window");
  const update = { venue: VENUE, venueMarket: id, bid: Number(quote.bid), ask: Number(quote.ask),
    bidDepth: Number(quote.bidDepth), askDepth: Number(quote.askDepth), readAt: quote.readAt };
  const encoded = { ...update, bid: new BN(update.bid), ask: new BN(update.ask), bidDepth: new BN(update.bidDepth),
    askDepth: new BN(update.askDepth), readAt: new BN(update.readAt) };
  return { update, ...sign("signedUpdate", encoded) };
}
