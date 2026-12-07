"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowUpRight, BarChart2 } from "lucide-react";
import { CalderLogo } from "./brand-logo";
import { WalletButton } from "./wallet-button";

const NAV_ITEMS = [
  { href: "/", label: "Markets" },
  { href: "/trade", label: "Demo" },
  { href: "/vault", label: "Vault" },
  { href: "/docs", label: "Docs" },
];

export function Navbar() {
  const pathname = usePathname();
  const isLanding = pathname === "/";
  const isTrade = pathname.startsWith("/trade");
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    if (!isLanding) {
      setScrolled(false);
      return;
    }
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [isLanding]);

  return (
    <header
      className={`sticky top-0 z-40 transition-colors duration-200 ${
        isLanding
          ? `h-[72px] max-[740px]:h-16 ${
              scrolled ? "bg-[#0f0f1b]/90 backdrop-blur-md" : "bg-transparent"
            }`
          : "h-14 border-b border-[#232336] bg-[#0f0f1b]/95 backdrop-blur-md"
      }`}
    >
      <div
        className={`flex h-full items-center justify-between ${
          isLanding
            ? "px-14 max-[740px]:px-8 max-[430px]:px-6"
            : isTrade
              ? "w-full px-4 sm:px-6"
              : "mx-auto max-w-[1440px] px-4 sm:px-6"
        }`}
      >
        <div className="flex items-center gap-7">
          <CalderLogo compact={!isLanding} />

          {!isLanding && (
            <nav className="hidden items-center gap-1 sm:flex">
              {NAV_ITEMS.map((item) => {
                const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`rounded-md px-3 py-1.5 text-[13px] font-medium transition-colors ${
                      active
                        ? "bg-[#212036] text-[#F3F4F8]"
                        : "text-[#8e8ea8] hover:text-[#F3F4F8]"
                    }`}
                  >
                    {item.label}
                  </Link>
                );
              })}
            </nav>
          )}
        </div>

        {isLanding ? (
          <nav aria-label="Main navigation" className="flex items-center gap-6 max-[740px]:gap-2">
            <Link
              href="/docs"
              className="inline-flex min-h-9 items-center text-[13px] text-[#9c9cb4] transition-colors hover:text-[#F3F4F8] max-[740px]:hidden"
            >
              Docs
            </Link>
            <Link
              href="/trade"
              className="inline-flex min-h-9 items-center justify-center gap-2 rounded-lg border border-[#35344d] bg-[#1e1d30] px-3 text-[13px] whitespace-nowrap text-[#dcdceb] transition-colors hover:border-[#4c4b6e] hover:bg-[#2a2942] hover:text-white max-[430px]:min-h-10 max-[430px]:px-2.5"
            >
              <BarChart2 className="h-4 w-4 shrink-0" />
              <span>Demo</span>
            </Link>
            <Link
              href="/vault"
              className="inline-flex min-h-9 items-center justify-center gap-2 rounded-lg border-0 bg-[#EA6A32] px-[14px] text-[13px] font-medium whitespace-nowrap text-white transition-colors hover:bg-[#F27B47] max-[430px]:min-h-10 max-[430px]:gap-1.5 max-[430px]:px-2.5 max-[430px]:text-xs"
            >
              <span>Supply</span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </nav>
        ) : (
          <WalletButton />
        )}
      </div>

      {!isLanding && (
        <nav className="flex items-center justify-around border-t border-[#232336] bg-[#0f0f1b] py-1.5 sm:hidden">
          {NAV_ITEMS.map((item) => {
            const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`px-3 py-1 text-xs font-medium ${active ? "text-[#F3F5F8]" : "text-[#8A97AA]"}`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
      )}
    </header>
  );
}
