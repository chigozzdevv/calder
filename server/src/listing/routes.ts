import { PublicKey } from "@solana/web3.js";
import type { ReviewedMarket } from "../common/config.ts";
import type { CalderSigner } from "../common/signer.ts";
import type { Polymarket } from "../relayer/venues/polymarket.ts";
import { MarketUnavailable } from "../relayer/venues/polymarket.ts";
import { eventListing, requireReview } from "./event-listing.ts";

export function listingRoutes(venue: Polymarket, reviews: Map<string, ReviewedMarket>, sign: CalderSigner) {
  return async (url: URL) => {
    const id = /^\/listings\/([1-9][0-9]{0,31})$/.exec(url.pathname)?.[1];
    if (!id) return;
    let app: PublicKey;
    try {
      app = new PublicKey(url.searchParams.get("app") ?? "");
    } catch {
      throw new MarketUnavailable("Specify a valid Calder app address");
    }
    const market = await venue.market(id);
    return eventListing(app, market, requireReview(market, reviews), Math.floor(Date.now() / 1_000), sign);
  };
}
