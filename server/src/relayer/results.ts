import { BN } from "@coral-xyz/anchor";
import type { Program } from "@coral-xyz/anchor";
import type { Calder } from "@calder/bindings";
import type { PublicKey } from "@solana/web3.js";
import type { ReviewedMarket } from "../common/config.ts";
import { chainTime, pda } from "../common/rpc.ts";
import { requireReview } from "../listing/event-listing.ts";
import { VENUE } from "./venues/polymarket.ts";
import type { Polymarket } from "./venues/polymarket.ts";

export async function postResults(
  program: Program<Calder>, venue: Polymarket, reviews: Map<string, ReviewedMarket>, resolverKey?: PublicKey,
): Promise<void> {
  const id = program.programId;
  const venueAddress = pda(id, "venue", Buffer.from(VENUE));
  const now = await chainTime(program.provider.connection);
  let listed = 0;
  let reviewed = 0;
  let due = 0;
  for (const { publicKey, account } of await program.account.eventMarket.all()) {
    if (!account.venue.equals(venueAddress) || !account.phase.listed) continue;
    listed++;
    if (!reviews.has(account.venueMarket)) continue;
    reviewed++;
    if (account.closesAt.gt(new BN(now))) continue;
    due++;
    try {
      const market = await venue.market(account.venueMarket, { forResult: true });
      requireReview(market, reviews);
      if (!account.venueClosesAt.eq(new BN(market.endTime))) throw new Error("Venue close differs from the listed market");
      const yesFraction = await venue.finalResult(market);
      if (yesFraction === null) continue;
      if (!resolverKey) {
        console.log(`${publicKey} Polymarket final YES fraction ${yesFraction}/1000000`);
        continue;
      }
      const signature = await program.methods.postResult({ resolved: { yesFraction: new BN(yesFraction.toString()) } }).accountsStrict({
        market: publicKey, resolverKey, resolver: pda(id, "resolver", resolverKey.toBuffer()),
        bond: pda(id, "bond", Buffer.from([1]), resolverKey.toBuffer()), vault: pda(id, "vault"),
      }).rpc();
      console.log(`${publicKey} posted result ${signature}`);
    } catch (error) {
      console.error(`${publicKey} ${error instanceof Error ? error.message : String(error)}`);
      if (process.argv.includes("--once")) throw error;
    }
  }
  console.log(`Checked ${listed} listed Polymarket markets: ${reviewed} reviewed, ${due} past close`);
}
