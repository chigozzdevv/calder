"use client";

import { useWallet } from "@/components/wallet-provider";

const link = "text-[#F3F5F8] underline underline-offset-2 hover:text-white";

export function FundingNotice() {
  const { walletAddress, portfolio } = useWallet();
  if (!walletAddress || !portfolio) return null;
  const needsSol = portfolio.solBalance < 0.01;
  const needsUsdc = portfolio.usdcBalance < 10;
  if (!needsSol && !needsUsdc) return null;
  return (
    <p className="text-[11px] leading-relaxed text-[#8A97AA]">
      This wallet needs devnet
      {needsSol && (
        <>
          {" "}SOL from{" "}
          <a className={link} href="https://faucet.solana.com" target="_blank" rel="noreferrer">
            faucet.solana.com
          </a>
        </>
      )}
      {needsSol && needsUsdc && " and"}
      {needsUsdc && (
        <>
          {" "}USDC from{" "}
          <a className={link} href="https://faucet.circle.com" target="_blank" rel="noreferrer">
            faucet.circle.com
          </a>
        </>
      )}
      .
    </p>
  );
}
