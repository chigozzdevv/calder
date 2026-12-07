"use client";

import React from "react";
import Link from "next/link";
import { ExternalLink } from "lucide-react";
import { explorerAddressUrl, shortenAddress } from "@/lib/format";
import { useWallet } from "@/components/wallet-provider";

const CORE_DEPLOYMENTS = [
  { label: "Calder Program", address: "9aoAZYDb1nEBgymJ96EBze4iRmM6WnKfma2kAPVUS7m1" },
  { label: "Shared Vault", address: "86b13Njox3vv4vX5pNFCD4EEdc7oYLhRBak2SrXGRA1P" },
  { label: "Vault USDC Account", address: "DpcPRt75iKDdh6u1Dh4RLwpVKZwVTGtKF6e1cZxBLKwV" },
  { label: "Vault Share Mint", address: "8avoTDv4yUtSrpiFbRBUHMPXc6vVZrJf31gMhVPPxKui" },
  { label: "Prediction Shared Reserve", address: "CcH7VRk6cJkY4dVNTmnnR2keDCuDMneaebUPDaiXKpLw" },
  { label: "Devnet USDC Mint", address: "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU" },
];

export default function DocsPage() {
  const { overview } = useWallet();
  const network = overview?.network ?? "devnet";

  const addresses = [
    ...CORE_DEPLOYMENTS,
    ...(overview?.markets.map((m) => ({ label: m.symbol, address: m.id })) ?? []),
    ...(overview?.apps.map((a) => ({ label: `App #${a.id} · ${a.name}`, address: a.address })) ?? []),
  ];

  return (
    <div className="mx-auto max-w-[1120px] space-y-8 px-4 py-10 sm:px-6">
      <div className="flex flex-col justify-between gap-4 border-b border-[#232336] pb-6 md:flex-row md:items-end">
        <div>
          <h1 className="text-2xl font-medium tracking-[-0.02em] text-[#F3F5F8] sm:text-3xl">
            Integration Docs
          </h1>
          <p className="mt-1.5 max-w-2xl text-sm text-[#8A97AA]">
            Plug Solana perp and prediction apps into one shared vault using `@calder/sdk` or Anchor CPI.
          </p>
        </div>
        <div className="flex gap-3">
          <Link
            href="/trade"
            className="rounded-md bg-[#EA6A32] px-4 py-2 text-xs font-semibold text-white hover:bg-[#F27B47]"
          >
            Open Terminal
          </Link>
          <Link
            href="/vault"
            className="rounded-md border border-[#2C3646] px-4 py-2 text-xs font-medium text-[#F3F5F8] hover:border-[#3C4A60]"
          >
            Shared Vault
          </Link>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <div className="rounded-lg border border-[#252538] bg-[#171725] p-5">
          <h2 className="text-sm font-medium text-[#F3F4F8]">1. Shared Reserves</h2>
          <p className="mt-1.5 text-xs leading-relaxed text-[#9c9cb4]">
            Perps lock max move caps at entry while event claims reserve correlated book exposure in{" "}
            <code className="font-mono-num text-[#F3F4F8]">SharedReserve</code>.
          </p>
        </div>

        <div className="rounded-lg border border-[#252538] bg-[#171725] p-5">
          <h2 className="text-sm font-medium text-[#F3F4F8]">2. Verified Oracles</h2>
          <p className="mt-1.5 text-xs leading-relaxed text-[#9c9cb4]">
            Pyth Core verified feeds settle perps; signed relayer order-book depth quotes settle event claims via
            Ed25519 sysvar instructions.
          </p>
        </div>

        <div className="rounded-lg border border-[#252538] bg-[#171725] p-5">
          <h2 className="text-sm font-medium text-[#F3F4F8]">3. First-Loss Backing</h2>
          <p className="mt-1.5 text-xs leading-relaxed text-[#9c9cb4]">
            Apps can use shared starting capacity or stake first-loss USDC backing to unlock LP allocation multipliers.
          </p>
        </div>
      </div>

      <div className="space-y-4">
        <div className="rounded-lg border border-[#252538] bg-[#171725] p-5">
          <div className="mb-3 text-xs font-medium text-[#F3F4F8]">TypeScript SDK (`@calder/sdk`)</div>
          <pre className="overflow-x-auto rounded-md border border-[#252538] bg-[#0a0a14] p-4 font-mono-num text-xs leading-relaxed text-[#D8E0EB]">
            <code>{`import { createCalder, pythPriceSource, authorizePerp } from "@calder/sdk";

const approval = authorizePerp("devnet", appSigner, {
  owner: traderPubkey,
  market: perpMarketPubkey,
  side: "long",
  size: 100_000_000n,
  collateral: 20_000_000n,
  price: 62_500_000n,
  autoRenew: true,
  nonce: 42n,
  expiresAt: BigInt(Math.floor(Date.now() / 1000) + 30),
});

const calder = await createCalder({ network: "devnet", wallet, rpcUrl });
const priceUpdate = pythPriceSource(connection, { feedId, exponent: -8, accounts: [pythPriceAccount] });
const quote = await calder.perps.quote(perpMarketPubkey, { ...order, slippageBps: 150n });
const { address, signature } = await quote.bind({ approval, priceUpdate });`}</code>
          </pre>
        </div>

        <div className="rounded-lg border border-[#252538] bg-[#171725] p-5">
          <div className="mb-3 text-xs font-medium text-[#F3F4F8]">Solana CPI (`calder`)</div>
          <pre className="overflow-x-auto rounded-md border border-[#252538] bg-[#0a0a14] p-4 font-mono-num text-xs leading-relaxed text-[#D8E0EB]">
            <code>{`use calder::cpi::accounts::BindEventClaim;

let app_seeds: &[&[u8]] = &[b"calder-app", app_key.as_ref(), &[bump]];
calder::cpi::bind_event_claim(
    CpiContext::new_with_signer(calder_program, cpi_accounts, &[app_seeds]),
    order,
    venue_update,
    approval_options,
)?;`}</code>
          </pre>
        </div>
      </div>

      <div className="overflow-hidden rounded-lg border border-[#252538] bg-[#171725]">
        <div className="border-b border-[#232336] px-5 py-3 text-sm font-medium text-[#F3F4F8]">
          Deployments ({network})
        </div>
        <div className="divide-y divide-[#232336] text-xs">
          {addresses.map((row) => (
            <div key={`${row.label}-${row.address}`} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3">
              <span className="font-medium text-[#F3F5F8]">{row.label}</span>
              <a
                href={explorerAddressUrl(row.address, network)}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 font-mono-num text-[#8A97AA] hover:text-[#EA6A32]"
              >
                <span className="hidden sm:inline">{row.address}</span>
                <span className="sm:hidden">{shortenAddress(row.address, 8, 8)}</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
