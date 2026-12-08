import { A, C, Callout, Code, H2, P, Step, Steps, Table, Ul } from "@/components/docs/ui";

export function ListEvent() {
  return (
    <>
      <P>
        An event market mirrors one Polymarket Yes/No market. Calder never writes questions or decides outcomes: the listing service
        signs only markets an operator has reviewed, and the program checks that signature, the venue and the category when your app
        creates the market.
      </P>

      <Steps>
        <Step title="Inspect the market">
          <Code lang="bash">{`
MARKET_ID=123456   # the Polymarket market ID
pnpm --filter @calder/server inspect:polymarket "$MARKET_ID"
`}</Code>
          <P>It prints the market, its YES order book and the fingerprint to approve.</P>
        </Step>

        <Step title="Review it">
          <P>
            Check the question, the resolution rules, the close time and the correlation tags, then add an entry to the reviewed markets
            file. See <A href="/docs/operate/listing-relayer#reviewed-markets">Reviewed markets</A>.
          </P>
        </Step>

        <Step title="Get a signed listing">
          <Code lang="bash">{`
APP_ADDRESS="<your-app-address>"
curl "http://127.0.0.1:8787/listings/$MARKET_ID?app=$APP_ADDRESS"
`}</Code>
          <Code lang="json">{`
{
  "listing": {
    "app": "<your-app-address>",
    "venue": "polymarket",
    "venueMarket": "<market-id>",
    "category": "crypto",
    "venueClosesAt": 1767225600,
    "closesAt": 1767222000,
    "tags": [
      [217, 223, 56, 182, 75, 55, 12, 45, 234, 185, 221, 32, 122, 145, 217, 171,
       74, 32, 117, 175, 71, 125, 149, 152, 130, 20, 25, 197, 141, 76, 81, 131]
    ],
    "assetClass": { "crypto": {} },
    "expiresAt": 1767139260
  },
  "signer": "<listing signer>",
  "message": "<base64>",
  "signature": "<base64>"
}
`}</Code>
          <P>
            A listing expires 60 seconds after it is signed, or at <C>closesAt</C> if that is sooner. Each tag is the SHA-256 of{" "}
            <C>calder-event/&lt;tag&gt;</C>; the one above is <C>btc-price</C>.
          </P>
        </Step>

        <Step title="Create the market">
          <P>
            As the app&apos;s authority, send <C>createEventMarket(listing)</C> with an Ed25519 instruction for the listing signature.
            Convert the JSON to Anchor types first: <C>app</C> to a <C>PublicKey</C>, the times to <C>BN</C>.
          </P>
          <Code lang="ts">{`
const listingIx = Ed25519Program.createInstructionWithPublicKey({
  publicKey: new PublicKey(signed.signer).toBytes(),
  message: Buffer.from(signed.message, "base64"),
  signature: Buffer.from(signed.signature, "base64"),
});

await program.methods
  .createEventMarket(listing)
  .accountsStrict({
    authority: wallet.publicKey,
    app,
    protocol: pda(seed("protocol")),
    sharedReserve: pda(seed("shared-reserve")),
    venue: pda(seed("venue"), seed(listing.venue)),
    category: pda(seed("category"), seed(listing.category)),
    market,
    instructions: SYSVAR_INSTRUCTIONS_PUBKEY,
    systemProgram: SystemProgram.programId,
  })
  .remainingAccounts(riskGroups) // writable, see below
  .preInstructions([listingIx])
  .rpc();
`}</Code>
        </Step>
      </Steps>

      <H2>Risk groups</H2>
      <P>
        Claims are grouped by correlation. Pass the group for each tag and for the asset class, and every group those were merged into,
        as writable remaining accounts. Missing groups are created, paid by the authority.
      </P>
      <Table
        head={["Group", "Seeds"]}
        rows={[
          ["Tag", <C key="t">&quot;group&quot;, [1], tag (32 bytes)</C>],
          ["Asset class", <C key="a">&quot;group&quot;, [0], 32 bytes with the first byte 0 crypto, 1 metals, 2 fx, 3 equities</C>],
        ]}
      />

      <H2>What the program checks</H2>
      <P>
        The transaction fails with <C>EventNotApproved</C> unless the listing names your app, hasn&apos;t expired, closes before the
        venue does, uses an approved venue and category, and is signed by Calder&apos;s listing signer.
      </P>

      <H2>First price</H2>
      <P>
        A new market can&apos;t trade until it has a first price (<C>SourceStale</C>). The first price is set by marks from two different
        approved relayers whose bid and ask agree within 1¢ and were read within 60 seconds of each other. <C>markEventMarket</C> takes
        one update, or two at once.
      </P>
    </>
  );
}

export function BuyClaim() {
  return (
    <>
      <P>
        A claim pays 1 USDC per share if its outcome wins. Calder prices it from the venue&apos;s bid and ask, signed by an approved
        relayer and carried in the trader&apos;s transaction, and refuses the bind if the cost is above the order&apos;s{" "}
        <C>maxCost</C>.
      </P>

      <H2>The order</H2>
      <Table
        head={["Field", "Type", "Meaning"]}
        rows={[
          [<C key="1">outcome</C>, <C key="1t">&quot;yes&quot; | &quot;no&quot;</C>, "The side the trader buys."],
          [<C key="2">shares</C>, <C key="2t">bigint</C>, "6 decimals: 1_000_000 is one share."],
          [<C key="3">maxCost</C>, <C key="3t">bigint</C>, "The most the claim may cost in USDC base units, before fees."],
          [<C key="4">nonce</C>, <C key="4t">bigint</C>, "Unique per trader and app. The claim address is derived from it."],
        ]}
      />

      <Steps>
        <Step title="Authorize on your server">
          <Code title="server.ts" lang="ts">{`
const app = await calder.apps.get(appAddress);

const approval = await app.authorize(
  {
    owner,
    market,
    outcome: "yes",
    shares: 20_000_000n, // 20 shares
    maxCost: 2_000_000n, // 2 USDC
    nonce,
    expiresAt: () => BigInt(Math.floor(Date.now() / 1000) + 30),
  },
  signer,
);
`}</Code>
          <P>
            The signature covers the owner, market, outcome, shares, max cost, nonce, expiry and network. <C>authorize</C> runs the same
            checks as <C>authorizePerp</C>.
          </P>
        </Step>

        <Step title="Get a venue update">
          <P>Ask a relayer for a signed snapshot of the market&apos;s Polymarket book:</P>
          <Code lang="bash">{`curl "http://127.0.0.1:8788/quotes/$MARKET_ID"`}</Code>
          <Code lang="json">{`
{
  "update": {
    "venue": "polymarket",
    "venueMarket": "<market-id>",
    "bid": 520000,
    "ask": 540000,
    "bidDepth": 500000000,
    "askDepth": 500000000,
    "readAt": 1767139200
  },
  "signer": "<relayer>",
  "message": "<base64>",
  "signature": "<base64>"
}
`}</Code>
          <P>
            <C>bid</C> and <C>ask</C> are averaged over the book&apos;s set depth and use 6 decimals: <C>520000</C> is 52¢.{" "}
            <C>bidDepth</C> and <C>askDepth</C> are how much of each side was averaged, in USDC base units, up to the 500 USDC set
            depth. The relayer only signs reviewed, open markets, from a book read in the last few seconds.
          </P>
        </Step>

        <Step title="Bind">
          <Code lang="ts">{`
const quote = await calder.events.quote(market, {
  outcome: "yes",
  shares: 20_000_000n,
  maxCost: 2_000_000n,
  nonce,
});

const { address, signature } = await quote.bind({
  approval: () => requestApproval(quote.order),
  venueUpdate: () => fetch(relayerUrl).then((response) => response.json()),
});
`}</Code>
          <P>
            The SDK checks that both signatures cover this exact order and update, adds the two Ed25519 instructions and the
            market&apos;s risk groups, and sends the transaction from its wallet. For a browser wallet, build <C>bindEventClaim</C> on
            your server the same way as a <A href="/docs/perps/open#browser-wallets">perp bind</A>, with both Ed25519 instructions
            and the risk groups as remaining accounts.
          </P>
        </Step>
      </Steps>

      <H2>What the program checks</H2>
      <Table
        head={["Check", "Error"]}
        rows={[
          ["Update older than 30 seconds, outside the relayer move limit, or no first price yet", <C key="a">SourceStale</C>],
          ["Either side of the venue book thinner than 500 USDC", <C key="b">DepthTooThin</C>],
          ["Market's trading has closed", <C key="c">MarketClosed</C>],
          ["Venue changed the market's rules or close time", <C key="d">ReduceOnly</C>],
          ["Cost above maxCost", <C key="e">SlippageExceeded</C>],
          ["Claim book would fail its tail-risk bound", <C key="f">TailRiskLimit</C>],
          ["Not enough USDC for cost and fees", <C key="g">InsufficientFunds</C>],
        ]}
      />
      <Callout>
        Fetch the approval and the venue update as late as possible. If a transaction&apos;s outcome is unknown, check its signature
        before requesting a new authorization.
      </Callout>
    </>
  );
}

export function SellRedeem() {
  return (
    <>
      <P>Traders exit a claim on their own. Neither selling nor redeeming needs your app&apos;s approval.</P>

      <H2>Sell</H2>
      <P>
        <C>sellEventClaim(shares, minProceeds, update)</C> sells some or all shares back to Calder before the market&apos;s trading
        closes. It needs a fresh relayer update and its Ed25519 instruction, as a bind does, and fails with <C>SlippageExceeded</C> if
        the proceeds are below <C>minProceeds</C>.
      </P>
      <P>
        Binary claims sell with <C>sellBinaryClaim(shares, minProceeds)</C> and a fresh Pyth price, until 5 minutes before expiry.
      </P>

      <H2>Redeem</H2>
      <P>After the market settles, or is voided, the owner redeems the claim for its payout:</P>
      <Code lang="ts">{`
const claim = await calder.claims.get(claimAddress);
await claim.redeem();
`}</Code>
      <P>
        The SDK checks that its wallet owns the claim and pays to the owner&apos;s USDC token account, which must exist. Before
        settlement, <C>redeemClaim</C> fails with <C>NotSettled</C>.
      </P>

      <H2>How event markets settle</H2>
      <Ul>
        <li>An approved resolver posts the venue&apos;s final result.</li>
        <li>Anyone can dispute it during the dispute window by posting a 500 USDC bond.</li>
        <li>After the window, a keeper settles the market. Claims can then be redeemed.</li>
      </Ul>
      <P>
        See <A href="/docs/operate/keeper">Resolver and keeper</A> for the services that do this.
      </P>
    </>
  );
}
