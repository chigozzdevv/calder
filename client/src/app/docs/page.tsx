import { DocsNext, DocsPage, DocsSection, DocsInlineCode } from "@/components/docs/docs-components";

export default function DocsHomePage() {
  return (
    <DocsPage
      title="Calder integration manual"
      description="Build a Solana app that routes perp or prediction trades through Calder. Follow the supported TypeScript SDK path, or integrate from an on-chain app program with Anchor CPI."
    >
      <DocsSection id="integration-model" title="Integration model">
        <p>
          Your app owns its user experience, order validation, and app-specific signer. Calder owns the on-chain
          underwriting checks, shared vault, and market risk limits. A signer-backed app returns a signature approving
          the exact order; the trader’s transaction includes that signature and the required market data. Calder
          verifies both on-chain before binding the trade.
        </p>
        <p>
          The high-level TypeScript SDK is a Node.js package and submits transactions through its configured Anchor
          wallet. For browser wallets, prepare the transaction on your server with generated Anchor instructions and
          have the user wallet sign it. Use Rust CPI when your app is an on-chain Solana program.
        </p>
      </DocsSection>

      <DocsSection id="end-to-end" title="End-to-end path">
        <ol className="list-decimal space-y-2 pl-5 marker:font-medium marker:text-[#EA6A32]">
          <li>Register an app and keep the app authority separate from its order-signing key where appropriate.</li>
          <li>Create markets from approved Pyth feeds or approved, signed venue listings.</li>
          <li>Validate each user order, obtain the right authorization and fresh market data, then build and submit the bind transaction through the appropriate wallet flow.</li>
          <li>Operate the price, listing, relayer, and resolution services required by those markets.</li>
        </ol>
      </DocsSection>

      <DocsSection id="choose-path" title="Choose an integration path">
        <div className="grid gap-3 sm:grid-cols-2">
          <DocsNext href="/docs/quickstart" label="TypeScript quickstart" detail="Build the client and register a signer-backed app." />
          <DocsNext href="/docs/market-setup" label="App and market setup" detail="Understand authorities, feeds, and market creation." />
          <DocsNext href="/docs/liquidity" label="Vault and backing" detail="Integrate LP deposits and app first-loss backing." />
          <DocsNext href="/docs/perps" label="Perp integration" detail="Authorize, bind, and close a Pyth perp position." />
          <DocsNext href="/docs/predictions" label="Prediction integration" detail="List an event market and bind a signed venue quote." />
          <DocsNext href="/docs/cpi" label="Rust CPI" detail="Register a program-backed app and invoke Calder." />
          <DocsNext href="/docs/operations" label="Operations" detail="Configure publisher, listing, relayer, resolver, and keeper services." />
        </div>
      </DocsSection>

      <DocsSection id="sdk-scope" title="What the high-level SDK exposes today">
        <p>
          The SDK exposes signer-app registration, app signer authorization helpers, perp quote/bind and close, event
          claim quote/bind, claim lookup and redemption, and Pyth PriceUpdateV2 account selection. It does not currently
          expose high-level market creation, vault or backing operations, binary claim trading, or event claim selling.
          Those paths require generated Anchor instructions or an app-program CPI integration.
        </p>
        <p>
          See the{" "}
          <a href="/docs/reference" className="text-[#F3F4F8] underline decoration-white/25 underline-offset-4 hover:decoration-[#EA6A32]">
            SDK reference
          </a>{" "}
          for exact methods, units, signatures, and transaction errors. Live deployment addresses are shown on that page.
        </p>
      </DocsSection>
    </DocsPage>
  );
}
