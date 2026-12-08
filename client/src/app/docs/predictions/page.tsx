import { DocsCode, DocsNext, DocsNotice, DocsPage, DocsSection, DocsInlineCode } from "@/components/docs/docs-components";

export default function PredictionsPage() {
  return (
    <DocsPage
      title="Prediction integration"
      description="Review and list a venue market, authorize a user’s exact buy, attach a fresh signed venue update, then return the transaction for the user wallet to sign."
    >
      <DocsNotice>
        The current server adapter supports Polymarket v1 Yes/No markets. The high-level SDK imports Node’s <DocsInlineCode>node:crypto</DocsInlineCode>; its bind method submits through its configured Anchor wallet. For browser wallets, build the Anchor transaction on your server as shown below. Calder’s web app implements the flow in <DocsInlineCode>client/src/server/tx-builder.ts</DocsInlineCode>.
      </DocsNotice>

      <DocsSection id="market" title="1. Review and create the event market">
        <ol className="list-decimal space-y-2 pl-5 marker:text-[#EA6A32]">
          <li>Inspect the Polymarket market and review its question, resolution rules, close time, category, and correlation tags.</li>
          <li>Add its fingerprint and reviewed fields to <DocsInlineCode>CALDER_REVIEWED_MARKETS_FILE</DocsInlineCode>. The listing service signs only reviewed markets.</li>
          <li>Fetch <DocsInlineCode>GET /listings/&lt;venue-market-id&gt;?app=&lt;app-address&gt;</DocsInlineCode>, then call Anchor’s generated <DocsInlineCode>createEventMarket</DocsInlineCode> instruction with its listing, the approved venue/category, and risk-group remaining accounts.</li>
          <li>Register an approved relayer on-chain and run the relayer service before accepting trades. The initial market mark requires the second approved relayer signature.</li>
        </ol>
        <p>See App and market setup and Operations for the market signer, reviewed file, and service commands.</p>
      </DocsSection>

      <DocsSection id="authorize" title="2. Authorize the exact buy on your server">
        <p>Validate the wallet, event market, outcome, share amount, cost limit, and your app policy. Create a unique nonce and approve those same values with the app signer.</p>
        <DocsCode>{`const approval = await app.authorize({
  owner,
  market,
  outcome: "yes",
  shares,
  maxCost,
  nonce,
  expiresAt: () => BigInt(Math.floor(Date.now() / 1000) + 20),
}, appSigner);`}</DocsCode>
        <p>Shares and <DocsInlineCode>maxCost</DocsInlineCode> use six-decimal USDC base units. The cap applies to claim cost before fees; the trader still needs enough USDC for cost plus fees. Use a short expiry and do not expose the signer key.</p>
      </DocsSection>

      <DocsSection id="prepare" title="3. Fetch the signed venue update and build the transaction">
        <p>Request <DocsInlineCode>GET /quotes/&lt;venue-market-id&gt;</DocsInlineCode> from your relayer with caching disabled. The update includes its signer, signed message, and signature. Build Anchor’s generated <DocsInlineCode>bindEventClaim</DocsInlineCode> instruction with both the app approval and relayer Ed25519 verification instructions.</p>
        <DocsCode>{`const venueUpdate = await getFreshRelayerQuote(venueMarketId);
const appIx = ed25519VerifyIx(
  appSigner.publicKey, approval.message, approval.signature,
);
const relayIx = ed25519VerifyIx(
  new PublicKey(venueUpdate.signer),
  venueUpdate.message,
  venueUpdate.signature,
);

const tx = await program.methods
  .bindEventClaim(orderAsAnchorValues, updateAsAnchorValues, {
    expiresAt: new BN(approval.expiresAt),
  })
  .accountsStrict({
    owner, appAddress: null, protocol, app, backing, market, relayer,
    vault, sharedReserve, claim, fill, ownerUsdc, vaultTokens,
    instructions, tokenProgram, systemProgram,
  })
  .remainingAccounts(riskGroupAccounts)
  .preInstructions([appIx, relayIx])
  .transaction();

// Set fee payer and recent blockhash, then return unsigned bytes
// to the browser. Anchor order and update types come from the IDL.`}</DocsCode>
        <p><DocsInlineCode>getFreshRelayerQuote</DocsInlineCode>, <DocsInlineCode>orderAsAnchorValues</DocsInlineCode>, <DocsInlineCode>updateAsAnchorValues</DocsInlineCode>, and the account values in the snippet are app-owned helpers/values; the signature-instruction helper follows the exact implementation in <DocsInlineCode>client/src/server/tx-builder.ts</DocsInlineCode>. The Calder SDK does not build browser-wallet transactions. The app and venue signatures must cover the exact order and update passed to the instruction. Calder checks the relayer’s registered account, venue, market ID, freshness, and price limits on-chain. It computes the final cost and rejects a buy above <DocsInlineCode>maxCost</DocsInlineCode>. The SDK has no quote-preview method; your app must choose the cost limit from its own display/pricing policy.</p>
        <p>The trader’s USDC associated token account must exist before binding. Derive every Calder PDA and risk-group remaining account from the generated IDL and account state; do not infer them from display data.</p>
      </DocsSection>

      <DocsSection id="wallet" title="4. Have the user sign and submit">
        <p>Return an unsigned transaction to the browser and use the same wallet-signing handoff described in Perp integration. Calder’s app uses <DocsInlineCode>/api/trade/event/prepare</DocsInlineCode> and <DocsInlineCode>/api/tx/submit</DocsInlineCode>; those routes are app-specific, not hosted Calder APIs.</p>
      </DocsSection>

      <DocsSection id="node-sdk" title="Node.js direct-submit option">
        <p>If the configured Anchor wallet is available to sign and submit in your Node process, the high-level SDK can execute the event bind directly:</p>
        <DocsCode>{`const quote = await calder.events.quote(market, {
  outcome, shares, maxCost, nonce,
});
const result = await quote.bind({
  approval: async () => app.authorize({
    owner, market, outcome, shares, maxCost, nonce,
    expiresAt: () => BigInt(Math.floor(Date.now() / 1000) + 20),
  }, appSigner),
  venueUpdate: getFreshRelayerQuote,
});`}</DocsCode>
        <p>The SDK does not fetch the relayer update or calculate a cost preview for you. The browser-wallet integration still needs the prepared-transaction flow above.</p>
      </DocsSection>

      <DocsSection id="redeem" title="Redeem a resolved claim">
        <p>The high-level <DocsInlineCode>claims.get(address).redeem()</DocsInlineCode> helper submits from its configured Anchor wallet in Node.js. For a browser wallet, build Anchor’s generated <DocsInlineCode>redeemClaim</DocsInlineCode> instruction with the claim owner and an idempotent owner USDC associated-token-account instruction, then have the wallet sign it. Resolution and settlement must complete before a claim can be redeemed.</p>
      </DocsSection>

      <DocsSection id="next" title="Related guides">
        <div className="grid gap-3 sm:grid-cols-2">
          <DocsNext href="/docs/operations" label="Run the services" detail="Configure listing, relayer, resolver, and keeper jobs." />
          <DocsNext href="/docs/reference" label="SDK reference" detail="Exact method scope and amount conventions." />
        </div>
      </DocsSection>
    </DocsPage>
  );
}
