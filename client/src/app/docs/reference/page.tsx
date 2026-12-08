"use client";

import { ExternalLink } from "lucide-react";
import { useWallet } from "@/components/wallet-provider";
import { explorerAddressUrl, shortenAddress } from "@/lib/format";
import { DocsPage, DocsSection, DocsInlineCode } from "@/components/docs/docs-components";

const methods = [
  ["createCalder(options)", "Loads the generated IDL and returns the Anchor program plus SDK helpers."],
  ["apps.create({ name, feeBps, publicKey })", "Registers a signer-authorized app; the SDK wallet is the authority and payer."],
  ["apps.get(address)", "Loads an app and provides authorize and authorizePerp server-side helpers."],
  ["perps.quote(market, order).bind({ approval, priceUpdate })", "Submits an approved perp position open through the configured Anchor wallet."],
  ["positions.get(address).close(options)", "Loads a position and closes all or part of it using a price update."],
  ["events.quote(market, order).bind({ approval, venueUpdate })", "Submits an approved event-claim buy through the configured Anchor wallet."],
  ["claims.get(address).redeem()", "Redeems a settled claim owned by the SDK wallet."],
  ["pythPriceSource(connection, options)", "Selects a fully verified, fresh Pyth PriceUpdateV2 account."],
];

export default function SdkReferencePage() {
  const { overview } = useWallet();
  const addresses = overview
    ? [
        { label: "Calder Program", address: overview.programId },
        { label: "Shared Vault", address: overview.vault.address },
        { label: "Vault USDC account", address: overview.vault.tokens },
        { label: "CALP mint", address: overview.vault.shareMint },
        { label: "Shared Reserve", address: overview.vault.sharedReserve },
        { label: "USDC mint", address: overview.usdcMint },
        ...overview.markets.map((market) => ({ label: market.symbol, address: market.id })),
        ...overview.apps.map((app) => ({ label: `App #${app.id} · ${app.name}`, address: app.address })),
      ]
    : [];

  return (
    <DocsPage
      title="SDK reference"
      description="Current TypeScript SDK entry points, amount units, and addresses for the Calder deployment serving this app."
    >
      <DocsSection id="client" title="Client construction">
        <p><DocsInlineCode>createCalder(&#123; network, wallet, rpcUrl?, rpcWsUrl?, commitment? &#125;)</DocsInlineCode> accepts <DocsInlineCode>mainnet</DocsInlineCode>, <DocsInlineCode>devnet</DocsInlineCode>, or <DocsInlineCode>testnet</DocsInlineCode>, an Anchor-compatible wallet, and optional RPC settings. The default RPC URL comes from Solana’s cluster endpoints.</p>
        <p>The SDK uses Node’s <DocsInlineCode>node:crypto</DocsInlineCode>, so run it in a Node.js server/runtime. Its bind methods submit through the configured Anchor wallet rather than returning an unsigned transaction for a browser wallet. For browser wallets, prepare the transaction on your server and have the user wallet sign and submit it.</p>
      </DocsSection>

      <DocsSection id="methods" title="Exported high-level methods">
        <div className="overflow-x-auto rounded-lg border border-[#2b2b42] bg-[#171725]">
          <table className="w-full min-w-[640px] text-left text-xs">
            <thead className="border-b border-[#2b2b42] text-[10px] uppercase tracking-wide text-[#85859f]"><tr><th className="px-4 py-3">Method</th><th className="px-4 py-3">Behavior</th></tr></thead>
            <tbody className="divide-y divide-[#2b2b42] text-[#a7a7bd]">{methods.map(([method, behavior]) => <tr key={method}><td className="whitespace-nowrap px-4 py-3 font-mono-num text-[11px] text-[#F3F4F8]">{method}</td><td className="px-4 py-3">{behavior}</td></tr>)}</tbody>
          </table>
        </div>
        <p><DocsInlineCode>authorizeClaim(network, signer, order)</DocsInlineCode> and <DocsInlineCode>authorizePerp(network, signer, order)</DocsInlineCode> are also exported signing helpers. They sign exact order fields; the caller is responsible for validating the request and expiry before returning a signature.</p>
      </DocsSection>

      <DocsSection id="units" title="Integer units">
        <ul className="list-disc space-y-1.5 pl-5 marker:text-[#EA6A32]">
          <li>USDC amounts and claim shares use six decimals: 1 USDC or one share is 1,000,000 base units.</li>
          <li>Perp <DocsInlineCode>size</DocsInlineCode> and <DocsInlineCode>collateral</DocsInlineCode> are integer six-decimal USDC-value amounts. Do not pass floating-point dollar values.</li>
          <li>Perp <DocsInlineCode>price</DocsInlineCode> is an integer Pyth mantissa at the market feed’s own exponent; it is not a 6-decimal USDC amount.</li>
          <li>Fees, slippage, and configured fee rates use integer basis points (<DocsInlineCode>100</DocsInlineCode> bps = 1%).</li>
          <li>SDK order parameters use JavaScript <DocsInlineCode>bigint</DocsInlineCode>; Anchor account fields returned by <DocsInlineCode>program.account.*.fetch</DocsInlineCode> use Anchor <DocsInlineCode>BN</DocsInlineCode> values.</li>
        </ul>
      </DocsSection>

      <DocsSection id="not-exposed" title="Available through generated Anchor instructions, not this SDK">
        <p>The high-level SDK does not create perp, event, or binary markets; create binary trades; sell event claims; or expose vault deposits, withdrawals, or backing management. Those actions require generated Anchor instructions and their required accounts. See App and market setup and Vault and backing for those flows.</p>
      </DocsSection>

      <DocsSection id="addresses" title="Addresses for the active deployment">
        <p>These values come from the deployment currently serving the Calder app. Confirm the network before using them in an integration.</p>
        <div className="mb-3 rounded-lg border border-[#2b2b42] bg-[#171725] px-4 py-3">
          <p className="text-[10px] uppercase tracking-[0.12em] text-[#74748d]">Configured network</p>
          <p className="mt-1 text-sm font-medium capitalize text-[#F3F4F8]">{overview ? `Solana ${overview.network}` : "Loading network…"}</p>
        </div>
        <div className="overflow-hidden rounded-lg border border-[#2b2b42] bg-[#171725]">
          {overview ? (
            <div className="divide-y divide-[#2b2b42]">
              {addresses.map((row) => (
                <div key={`${row.label}-${row.address}`} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                  <span className="text-xs font-medium text-[#F3F4F8]">{row.label}</span>
                  <a href={explorerAddressUrl(row.address, overview.network)} target="_blank" rel="noreferrer" title={row.address} className="inline-flex min-w-0 items-center gap-1.5 font-mono-num text-[11px] text-[#9c9cb4] hover:text-[#EA6A32]">
                    <span className="hidden break-all sm:inline">{row.address}</span>
                    <span className="sm:hidden">{shortenAddress(row.address, 8, 8)}</span>
                    <ExternalLink className="h-3 w-3 shrink-0" />
                  </a>
                </div>
              ))}
            </div>
          ) : <p className="px-4 py-5 text-xs text-[#85859f]">Deployment data is not available yet.</p>}
        </div>
      </DocsSection>
    </DocsPage>
  );
}
