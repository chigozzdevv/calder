"use client";

import React from "react";

export function LandingHero() {
  return (
    <section
      aria-labelledby="hero-heading"
      className="grid shrink-0 grid-cols-[minmax(0,1fr)_minmax(260px,28%)] items-end gap-12 px-14 pt-9 pb-7 max-[980px]:block max-[740px]:px-8 max-[740px]:pt-8 max-[740px]:pb-[26px] max-[430px]:px-6 max-[430px]:pt-7 max-[430px]:pb-6"
    >
      <h1
        id="hero-heading"
        className="m-0 max-w-[760px] font-heading text-[40px] leading-[1.08] font-medium tracking-[-0.03em] text-[#F3F4F8] md:text-[48px] max-[430px]:text-[32px]"
      >
        Launch synthetic markets.
        <br />
        We supply the liquidity.
      </h1>

      <p className="m-0 mb-1 max-w-[360px] justify-self-end text-left text-[15px] leading-[1.6] text-[#9c9cb4] max-[980px]:mt-[18px] max-[980px]:mb-0 max-[980px]:max-w-[600px] max-[430px]:mt-[17px] max-[430px]:text-sm">
        Instant counterparty liquidity for Solana perps and prediction markets. Deposit USDC once to back every listed market.
      </p>
    </section>
  );
}
