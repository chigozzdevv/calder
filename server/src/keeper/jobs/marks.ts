import { BN } from "@coral-xyz/anchor";
import type { Program } from "@coral-xyz/anchor";
import type { Calder } from "@calder/bindings";
import { ComputeBudgetProgram, Ed25519Program, PublicKey, SYSVAR_INSTRUCTIONS_PUBKEY } from "@solana/web3.js";
import { chainTime, pda } from "../../common/rpc.ts";
import type { CalderSigner } from "../../common/signer.ts";
import { MarketUnavailable, VENUE } from "../../relayer/venues/polymarket.ts";
import type { Polymarket } from "../../relayer/venues/polymarket.ts";
import { marketGroups } from "../groups.ts";

// Marks keep each reference near the venue so trades stay inside the relayer band.
const MIN_GAP_SECONDS = 60;
const REFRESH_SECONDS = 900;
const DRIFT_UNITS = 20_000n;

const distance = (left: bigint, right: bigint) => (left > right ? left - right : right - left);

export async function markEvents(program: Program<Calder>, venue: Polymarket, sign: CalderSigner | null): Promise<void> {
  const id = program.programId;
  const venueAccount = pda(id, "venue", Buffer.from(VENUE));
  const now = await chainTime(program.provider.connection);
  for (const { publicKey, account } of await program.account.eventMarket.all()) {
    const reference = account.relay.reference;
    const readAt = account.relay.readAt?.toNumber();
    if (!account.phase.listed || !account.venue.equals(venueAccount) || !reference || readAt === undefined) continue;
    const age = now - readAt;
    if (age < MIN_GAP_SECONDS || now >= account.closesAt.toNumber()) continue;
    try {
      const market = await venue.market(account.venueMarket);
      if (!market.open) continue;
      const quote = await venue.orderBook(market);
      const drift = [distance(quote.bid, BigInt(reference.bid.toString())), distance(quote.ask, BigInt(reference.ask.toString()))]
        .reduce((left, right) => (left > right ? left : right));
      if (age < REFRESH_SECONDS && drift < DRIFT_UNITS) continue;
      if (!sign) {
        console.log(`${publicKey} needs a mark (age ${age}s, drift ${drift})`);
        continue;
      }
      const update = {
        venue: VENUE, venueMarket: account.venueMarket, bid: new BN(quote.bid.toString()), ask: new BN(quote.ask.toString()),
        bidDepth: new BN(quote.bidDepth.toString()), askDepth: new BN(quote.askDepth.toString()), readAt: new BN(quote.readAt),
      };
      const signed = sign("signedUpdate", update);
      const relayer = new PublicKey(signed.signer);
      const verify = Ed25519Program.createInstructionWithPublicKey({
        publicKey: relayer.toBytes(), message: Buffer.from(signed.message, "base64"), signature: Buffer.from(signed.signature, "base64"),
      });
      const signature = await program.methods.markEventMarket(update, null).accountsStrict({
        market: publicKey, app: account.app, backing: pda(id, "backing", account.app.toBuffer()),
        relayer: pda(id, "relayer", relayer.toBuffer()), secondRelayer: null,
        vault: pda(id, "vault"), sharedReserve: pda(id, "shared-reserve"), instructions: SYSVAR_INSTRUCTIONS_PUBKEY,
      }).remainingAccounts(await marketGroups(program, account))
        .preInstructions([ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 }), verify]).rpc();
      console.log(`${publicKey} marked (drift ${drift}) ${signature}`);
    } catch (error) {
      // Markets the venue can't quote are shown as unavailable in the app and need no mark.
      if (error instanceof MarketUnavailable) continue;
      console.error(`${publicKey} mark failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}
