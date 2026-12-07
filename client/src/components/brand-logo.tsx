import React from "react";
import Link from "next/link";

interface CalderLogoProps {
  compact?: boolean;
}

/** Calder faceted diamond-C emblem and tight geometric wordmark. */
export function CalderLogo({ compact = false }: CalderLogoProps) {
  const size = compact ? 21 : 25;

  return (
    <Link
      href="/"
      aria-label="Calder home"
      className="group inline-flex shrink-0 items-center gap-2 select-none"
    >
      <svg
        width={size}
        height={size}
        viewBox="0 0 360 360"
        fill="none"
        aria-hidden="true"
        className="shrink-0 transition-transform duration-150 group-hover:scale-[1.03]"
      >
        <path fill="#EA6A32" d="M40 166L180 32L308 116L272 162L180 102L112 166Z" />
        <path fill="#EAE9E4" d="M40 194H112L180 258L272 198L308 244L180 328Z" />
      </svg>
      <span
        className={`font-semibold text-[#eae9e4] ${
          compact ? "text-[16px] tracking-[-0.03em]" : "text-[19px] tracking-[-0.035em]"
        }`}
      >
        Calder
      </span>
    </Link>
  );
}
