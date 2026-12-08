import React from "react";
import Link from "next/link";

interface CalderLogoProps {
  compact?: boolean;
}

/**
 * Calder mark: a heavy open ring (the shared vault) holding one disc in
 * balance at its mouth (a market), after Alexander Calder's mobiles.
 */
export function CalderMark({ size = 24, className = "" }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <path
        d="M21.2 23.8A9.5 9.5 0 1 1 21.2 8.2"
        stroke="#EA6A32"
        strokeWidth="6"
        strokeLinecap="round"
      />
      <circle cx="25.25" cy="16" r="3.5" fill="#F3F4F8" />
    </svg>
  );
}

export function CalderLogo({ compact = false }: CalderLogoProps) {
  return (
    <Link
      href="/"
      aria-label="Calder home"
      className="group inline-flex shrink-0 items-center gap-2 select-none"
    >
      <CalderMark
        size={compact ? 22 : 26}
        className="shrink-0 transition-transform duration-200 group-hover:-rotate-12"
      />
      <span
        className={`font-heading leading-none font-semibold text-[var(--text-primary)] ${
          compact ? "text-[18px] tracking-[-0.035em]" : "text-[21px] tracking-[-0.04em]"
        }`}
      >
        calder
      </span>
    </Link>
  );
}
