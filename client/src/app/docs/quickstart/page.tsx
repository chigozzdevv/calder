import { DocsNext, DocsNotice, DocsPage, DocsSection, DocsInlineCode } from "@/components/docs/docs-components";

export default function QuickstartPage() {
  return (
    <DocsPage
      title="TypeScript quickstart"
      description="Install the Calder TypeScript SDK, connect it to the Solana deployment you will use, and register a signer-backed app. Continue with the market and trading guides to finish an integration."
    >
      <DocsSection id="requirements" title="Requirements">
        <ul className="list-disc space-y-1.5 pl-5 marker:text-[#EA6A32]">
          <li>Node.js 25.6 or later.</li>
          <li>An Anchor-compatible wallet funded with SOL on the same Solana cluster as the Calder deployment.</li>
          <li>An RPC endpoint for that cluster if you do not want to use Solana’s default public RPC.</li>
        </ul>
      </DocsSection>

      <DocsSection id="install" title="1. Install the SDK">
        <p>Install the SDK and Anchor wallet library in your Node.js project:</p>
        <pre className="overflow-x-auto rounded-lg border border-[#2b2b42] bg-[#10101b] p-4 font-mono-num text-xs leading-5 text-[#d6d6e6]">
          <code>{`npm install @calder/sdk @coral-xyz/anchor`}</code>
        </pre>
      </DocsSection>

      <DocsSection id="client" title="2. Create an SDK client">
        <p>
          <DocsInlineCode>createCalder</DocsInlineCode> takes a network, an Anchor-compatible wallet, and optional RPC endpoints. It returns the Anchor <DocsInlineCode>program</DocsInlineCode> and SDK helpers.
        </p>
        <DocsNotice>The SDK imports Node’s <DocsInlineCode>node:crypto</DocsInlineCode>. Keep SDK calls in a Node.js server/runtime; this package is not a browser wallet bundle.</DocsNotice>
        <pre className="overflow-x-auto rounded-lg border border-[#2b2b42] bg-[#10101b] p-4 font-mono-num text-xs leading-5 text-[#d6d6e6]">
          <code>{`import { Wallet } from "@coral-xyz/anchor";
import { createCalder } from "@calder/sdk";

// Load these keypairs from your local secure development setup.
const authorityWallet = new Wallet(authorityKeypair);
const appSigner = appSignerKeypair;

const calder = await createCalder({
  network: "devnet",
  wallet: authorityWallet,
  rpcUrl: process.env.CALDER_RPC_URL,
});`}</code>
        </pre>
        <p>
          <DocsInlineCode>network</DocsInlineCode> accepts <DocsInlineCode>devnet</DocsInlineCode>, <DocsInlineCode>testnet</DocsInlineCode>, or <DocsInlineCode>mainnet</DocsInlineCode>. The selected network sets the default Solana RPC cluster; the packaged IDL supplies the Calder program address. Keep the RPC URL and all secret keys on the server.
        </p>
      </DocsSection>

      <DocsSection id="register" title="3. Register a signer-backed app">
        <p>
          <DocsInlineCode>apps.create</DocsInlineCode> submits Anchor’s <DocsInlineCode>registerSignerApp</DocsInlineCode> instruction. The connected wallet is the app authority and transaction payer;
          <DocsInlineCode>publicKey</DocsInlineCode> is the separate Ed25519 key that will authorize orders. Store the <DocsInlineCode>appSigner</DocsInlineCode> secret on the server.
        </p>
        <pre className="overflow-x-auto rounded-lg border border-[#2b2b42] bg-[#10101b] p-4 font-mono-num text-xs leading-5 text-[#d6d6e6]">
          <code>{`const app = await calder.apps.create({
  name: "Example app",
  feeBps: 5,
  publicKey: appSigner.publicKey,
});

console.log({
  address: app.address.toBase58(),
  id: app.id,
  signature: app.signature,
});`}</code>
        </pre>
        <p>
          <DocsInlineCode>feeBps</DocsInlineCode> is an integer in basis points. The returned app address and ID identify the registered app; registration
          does not create a market.
        </p>
      </DocsSection>

      <DocsNotice>
        Do not generate a new app signer on each server start. The public key registered on-chain must continue to match
        the private key used for authorizations. Keep that key out of browser code and logs.
      </DocsNotice>

      <DocsSection id="next" title="Continue the integration">
        <div className="grid gap-3 sm:grid-cols-2">
          <DocsNext href="/docs/market-setup" label="Set up a market" detail="Create a market only after its feed or venue is approved." />
          <DocsNext href="/docs/perps" label="Bind a perp trade" detail="Sign an order and include a fresh Pyth price update." />
        </div>
      </DocsSection>
    </DocsPage>
  );
}
