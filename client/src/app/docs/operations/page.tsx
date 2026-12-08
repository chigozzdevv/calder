import { DocsCode, DocsNotice, DocsPage, DocsSection, DocsInlineCode } from "@/components/docs/docs-components";

export default function OperationsPage() {
  return (
    <DocsPage
      title="Integration operations"
      description="Configure the network, market data, listing, relayer, resolution, and settlement services used by the SDK trade flows."
    >
      <DocsSection id="network" title="Network and generated IDL">
        <p>Set <DocsInlineCode>CALDER_NETWORK</DocsInlineCode> to <DocsInlineCode>devnet</DocsInlineCode>, <DocsInlineCode>testnet</DocsInlineCode>, or <DocsInlineCode>mainnet</DocsInlineCode>, and set <DocsInlineCode>CALDER_RPC_URL</DocsInlineCode> to an RPC endpoint for that same deployed Calder program. Server services use these settings to load the generated IDL and program ID. <DocsInlineCode>CALDER_IDL_PATH</DocsInlineCode> overrides the default <DocsInlineCode>contracts/target/idl/calder.json</DocsInlineCode> path. Build the IDL from <DocsInlineCode>contracts/</DocsInlineCode> with <DocsInlineCode>anchor build</DocsInlineCode>.</p>
        <DocsCode>{`cp .env.example .env
# Set CALDER_NETWORK and CALDER_RPC_URL for one deployment.
cd contracts && anchor build`}</DocsCode>
        <DocsNotice>Use a Calder program build configured for the same network as the SDK, services, and RPC. A client network label does not change which program ID is deployed at the RPC endpoint. For a local validator with the default program build, the repository README specifies <DocsInlineCode>mainnet</DocsInlineCode> for Calder’s signing domain and challenge duration.</DocsNotice>
      </DocsSection>

      <DocsSection id="pyth" title="Pyth perp prices">
        <p>The Pyth publisher is needed when your perp flow does not already have a suitable fresh <DocsInlineCode>PriceUpdateV2</DocsInlineCode> account. Configure a Pyth API key, approved feed ID, nonzero shard, and funded publisher keypair.</p>
        <DocsCode>{`PYTH_API_KEY=...
CALDER_PYTH_FEED_ID=...
CALDER_PYTH_SHARD=1
CALDER_PYTH_PAYER_KEYPAIR=/absolute/path/to/publisher.json

pnpm --filter @calder/server start:pyth-publisher`}</DocsCode>
        <p>The publisher sends Solana transactions and pays fees. It supports Devnet and Mainnet; current source explicitly rejects Testnet. Use its published account address in <DocsInlineCode>pythPriceSource</DocsInlineCode>. Calder checks oracle freshness again when it processes the trade.</p>
      </DocsSection>

      <DocsSection id="events" title="Prediction market services">
        <p>These commands are from <DocsInlineCode>server/package.json</DocsInlineCode>. The listing and relayer services need their corresponding signer keypairs and <DocsInlineCode>CALDER_REVIEWED_MARKETS_FILE</DocsInlineCode>. Defaults are local ports 8787 and 8788.</p>
        <p>Each reviewed JSON entry must include the numeric venue market <DocsInlineCode>id</DocsInlineCode>, the exact 64-character lowercase <DocsInlineCode>fingerprint</DocsInlineCode> from the inspector, an on-chain-approved <DocsInlineCode>category</DocsInlineCode>, <DocsInlineCode>closesAt</DocsInlineCode> as Unix seconds, and up to eight unique slug <DocsInlineCode>tags</DocsInlineCode>. Optional <DocsInlineCode>assetClass</DocsInlineCode> is one of <DocsInlineCode>crypto</DocsInlineCode>, <DocsInlineCode>metals</DocsInlineCode>, <DocsInlineCode>fx</DocsInlineCode>, or <DocsInlineCode>equities</DocsInlineCode>. Calder uses <DocsInlineCode>unclassified</DocsInlineCode> if tags are empty.</p>
        <DocsCode>{`CALDER_LISTING_KEYPAIR=/absolute/path/to/listing.json
CALDER_RELAYER_KEYPAIR=/absolute/path/to/relayer.json
CALDER_REVIEWED_MARKETS_FILE=/absolute/path/to/reviewed-markets.json

pnpm --filter @calder/server inspect:polymarket <market-id>
pnpm --filter @calder/server start:listing
pnpm --filter @calder/server start:relayer`}</DocsCode>
        <p>The listing endpoint is <DocsInlineCode>GET /listings/&lt;id&gt;?app=&lt;address&gt;</DocsInlineCode>; it only signs entries in the reviewed file. The quote endpoint is <DocsInlineCode>GET /quotes/&lt;id&gt;</DocsInlineCode>; it signs a fresh Polymarket order-book snapshot. The current adapter supports Polymarket v1 Yes/No markets. Keep signing services private to your app infrastructure and protect their keys.</p>
        <p>For the first mark on a market, the README requires a second relayer instance on <DocsInlineCode>CALDER_RELAYER_PORT</DocsInlineCode> with a distinct key that is approved on-chain. Do not count a second process using the same key as a second relayer.</p>
        <DocsCode>{`CALDER_RELAYER_PORT=8789 \\
CALDER_RELAYER_KEYPAIR=/absolute/path/to/second-relayer.json \\
pnpm --filter @calder/server start:relayer`}</DocsCode>
      </DocsSection>

      <DocsSection id="settlement" title="Resolution and settlement">
        <p>Resolution checks approved listed markets for final venue results; the keeper settles eligible, unchallenged event markets. Start with a dry run, inspect output, then use <DocsInlineCode>--submit</DocsInlineCode> only with the configured transaction signer.</p>
        <DocsCode>{`pnpm --filter @calder/server start:resolver --once
pnpm --filter @calder/server start:resolver --once --submit

pnpm --filter @calder/server start:keeper --once
pnpm --filter @calder/server start:keeper --once --submit`}</DocsCode>
        <p><DocsInlineCode>CALDER_RESOLVER_KEYPAIR</DocsInlineCode> and <DocsInlineCode>CALDER_KEEPER_KEYPAIR</DocsInlineCode> point to the corresponding Solana keypair JSON files. Omit <DocsInlineCode>--once</DocsInlineCode> to poll continuously. The resolver and keeper roles must be registered/authorized on-chain for submissions to succeed.</p>
      </DocsSection>

      <DocsSection id="demo-auth" title="Demo authorization server">
        <p><DocsInlineCode>start:demo-authorization</DocsInlineCode> starts a localhost-only <DocsInlineCode>POST /authorize</DocsInlineCode> endpoint for the included Polymarket demo. It validates the reviewed market and order before signing. It is tied to <DocsInlineCode>CALDER_DEMO_APP</DocsInlineCode> and <DocsInlineCode>CALDER_DEMO_SIGNER_KEYPAIR</DocsInlineCode>; it is not a generic app API or a publicly safe endpoint.</p>
        <DocsCode>{`pnpm --filter @calder/server start:demo-authorization`}</DocsCode>
      </DocsSection>

      <DocsSection id="troubleshooting" title="Operational checks">
        <ul className="list-disc space-y-1.5 pl-5 marker:text-[#EA6A32]">
          <li>Confirm the RPC genesis hash, network setting, deployed Calder program ID, and generated IDL all refer to the same deployment.</li>
          <li>Confirm app signer, relayer, listing signer, resolver, keeper, feed, venue, and category are registered or approved on-chain where required.</li>
          <li>Refresh expired approvals and stale oracle/venue updates. The SDK does not retry an unconfirmed transaction as if it were safe to resend; check its signature first.</li>
          <li>Do not log or expose keypair contents, Pyth API keys, or credential-bearing RPC URLs.</li>
        </ul>
      </DocsSection>
    </DocsPage>
  );
}
