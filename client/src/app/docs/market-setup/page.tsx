import { DocsCode, DocsNext, DocsNotice, DocsPage, DocsSection, DocsInlineCode } from "@/components/docs/docs-components";

export default function MarketSetupPage() {
  return (
    <DocsPage
      title="App and market setup"
      description="Register an app, prepare approved data sources, and create a market with the Calder Anchor program. Market creation is not exposed by the high-level TypeScript SDK."
    >
      <DocsSection id="app-types" title="Choose an app authorization model">
        <div className="overflow-x-auto rounded-lg border border-[#2b2b42] bg-[#171725]">
          <table className="w-full min-w-[560px] text-left text-xs">
            <thead className="border-b border-[#2b2b42] text-[10px] uppercase tracking-wide text-[#85859f]"><tr><th className="px-4 py-3">Model</th><th className="px-4 py-3">Order authorization</th><th className="px-4 py-3">Registration</th></tr></thead>
            <tbody className="divide-y divide-[#2b2b42] text-[#a7a7bd]">
              <tr><td className="px-4 py-3 font-medium text-[#F3F4F8]">Signer app</td><td className="px-4 py-3">An off-chain Ed25519 signer approves the exact order.</td><td className="px-4 py-3"><DocsInlineCode>calder.apps.create</DocsInlineCode> registers it; this is the TypeScript quickstart path.</td></tr>
              <tr><td className="px-4 py-3 font-medium text-[#F3F4F8]">Program app</td><td className="px-4 py-3">The app program signs with its Calder app PDA via CPI.</td><td className="px-4 py-3">The <DocsInlineCode>register_app</DocsInlineCode> instruction; see Rust CPI.</td></tr>
            </tbody>
          </table>
        </div>
        <p>Both registration paths create the app and its backing accounts. They do not create markets or deposit backing.</p>
      </DocsSection>

      <DocsSection id="perp-market" title="Create a perp market">
        <ol className="list-decimal space-y-2 pl-5 marker:text-[#EA6A32]">
          <li>Use a Pyth feed already approved in Calder’s on-chain feed registry. Calder administrators govern feed approval; an arbitrary Pyth feed cannot be used.</li>
          <li>As the app authority, submit Anchor’s generated <DocsInlineCode>createPerpMarket</DocsInlineCode> instruction with the app, approved feed, and market PDA. Choose <DocsInlineCode>maxLeverage</DocsInlineCode> and <DocsInlineCode>maxMoveBps</DocsInlineCode> within the feed tier’s protocol limits.</li>
          <li>Record the created market address, feed exponent and Pyth feed ID. Configure an available Pyth <DocsInlineCode>PriceUpdateV2</DocsInlineCode> account for that exact feed before accepting trades.</li>
        </ol>
        <p>The instruction derives the market PDA from <DocsInlineCode>market</DocsInlineCode>, app address, and the app’s current market index. Derive it from the current on-chain app counter or read the emitted <DocsInlineCode>MarketCreated</DocsInlineCode> event; do not guess the index.</p>
      </DocsSection>

      <DocsSection id="event-market" title="Create a prediction event market">
        <ol className="list-decimal space-y-2 pl-5 marker:text-[#EA6A32]">
          <li>Inspect the venue market and review its question, resolution rules, close time, category, and correlation tags.</li>
          <li>Add the approved market fingerprint and reviewed fields to <DocsInlineCode>CALDER_REVIEWED_MARKETS_FILE</DocsInlineCode> on the listing service. Current server code supports Polymarket v1 Yes/No markets.</li>
          <li>Fetch the signed listing from <DocsInlineCode>GET /listings/&lt;venue-market-id&gt;?app=&lt;app-address&gt;</DocsInlineCode> and submit it with Anchor’s generated <DocsInlineCode>createEventMarket</DocsInlineCode> instruction, the matching approved venue/category accounts, and risk-group remaining accounts.</li>
          <li>Start the relayer service and register an approved relayer on-chain before requesting signed quotes.</li>
        </ol>
        <DocsNotice>
          The listing signature is checked on-chain against Calder’s configured listing signer, venue, category, expiry, and app. Listing approval and market creation are distinct steps. The current high-level SDK does not build <DocsInlineCode>createEventMarket</DocsInlineCode>.
        </DocsNotice>
      </DocsSection>

      <DocsSection id="binary-market" title="Binary markets">
        <p>The Calder program also has Anchor’s generated <DocsInlineCode>createBinaryMarket</DocsInlineCode> instruction for approved Pyth feeds. Binary market creation and claim trading are not currently exposed by the high-level TypeScript SDK. Build these flows from the generated IDL and on-chain account definitions, including the unit and risk-group accounts.</p>
      </DocsSection>

      <DocsSection id="authority" title="Authority and funding">
        <p>The app authority signs app updates and market creation. The app signer authorizes orders only. Traders need a USDC token account and enough USDC for collateral, trade cost, and fees; the SDK binding methods expect the owner USDC account to exist. App registration alone does not add backing or vault liquidity.</p>
      </DocsSection>

      <DocsSection id="continue" title="Continue">
        <div className="grid gap-3 sm:grid-cols-2">
          <DocsNext href="/docs/perps" label="Perp integration" detail="Authorize and bind against an approved Pyth market." />
          <DocsNext href="/docs/predictions" label="Prediction integration" detail="Use a reviewed listing and fresh signed venue update." />
        </div>
      </DocsSection>
    </DocsPage>
  );
}
