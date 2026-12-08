"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const DOC_PAGES = [
  { href: "/docs", label: "Overview" },
  { href: "/docs/quickstart", label: "Quickstart" },
  { href: "/docs/market-setup", label: "App and market setup" },
  { href: "/docs/liquidity", label: "Vault and backing" },
  { href: "/docs/perps", label: "Perp integration" },
  { href: "/docs/predictions", label: "Prediction integration" },
  { href: "/docs/cpi", label: "Rust CPI" },
  { href: "/docs/operations", label: "Operations" },
  { href: "/docs/reference", label: "SDK reference" },
];

export function DocsNavigation() {
  const pathname = usePathname();

  return (
    <nav aria-label="Documentation" className="flex gap-1 overflow-x-auto pb-2 md:block md:space-y-1 md:overflow-visible md:pb-0">
      {DOC_PAGES.map((page) => {
        const active = pathname === page.href;
        return (
          <Link
            key={page.href}
            href={page.href}
            aria-current={active ? "page" : undefined}
            className={`block shrink-0 rounded-md px-3 py-2 text-xs transition-colors md:shrink ${
              active
                ? "bg-[#212036] font-medium text-[#F3F4F8]"
                : "text-[#8A97AA] hover:bg-white/[0.04] hover:text-[#F3F4F8]"
            }`}
          >
            {page.label}
          </Link>
        );
      })}
    </nav>
  );
}
