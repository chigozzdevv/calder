"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowUpRight } from "lucide-react";
import { CalderLogo } from "./brand-logo";
import { WalletButton } from "./wallet-button";

const NAV_ITEMS = [
  { href: "/", label: "Markets" },
  { href: "/trade", label: "Trade" },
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
      className={`sticky top-0 z-40 shrink-0 transition-colors duration-200 ${
        isLanding
          ? `h-[72px] max-[740px]:h-16 ${
              scrolled ? "bg-void/90 backdrop-blur-md" : "bg-transparent"
            }`
          : "border-b border-line bg-void/95 backdrop-blur-md"
      }`}
    >
      <div
        className={`flex items-center justify-between ${
          isLanding
            ? "h-full px-14 max-[740px]:px-8 max-[430px]:px-6"
            : isTrade
              ? "h-14 w-full px-4 sm:px-6"
              : "mx-auto h-14 max-w-[1440px] px-4 sm:px-6"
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
                        ? "bg-elevated text-fg"
                        : "text-fg-secondary hover:text-fg"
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
              className="inline-flex min-h-9 items-center text-[13px] text-fg-secondary transition-colors hover:text-fg max-[740px]:hidden"
            >
              Docs
            </Link>
            <Link
              href="/trade"
              className="inline-flex min-h-9 items-center justify-center rounded-lg border border-line-strong bg-elevated px-3.5 text-[13px] whitespace-nowrap text-fg-soft transition-colors hover:border-line-hover hover:bg-raised hover:text-white max-[430px]:min-h-10 max-[430px]:px-2.5"
            >
              <span>Trade</span>
            </Link>
            <Link
              href="/vault"
              className="inline-flex min-h-9 items-center justify-center gap-2 rounded-lg border-0 bg-accent px-[14px] text-[13px] font-medium whitespace-nowrap text-white transition-colors hover:bg-accent-hover max-[430px]:min-h-10 max-[430px]:gap-1.5 max-[430px]:px-2.5 max-[430px]:text-xs"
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
        <nav className="flex items-center justify-around gap-1 border-t border-line bg-void px-2 py-1.5 sm:hidden">
          {NAV_ITEMS.map((item) => {
            const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                  active ? "bg-elevated text-fg" : "text-fg-secondary hover:text-fg"
                }`}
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
