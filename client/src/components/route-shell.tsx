"use client";

import React, { useLayoutEffect } from "react";
import { usePathname } from "next/navigation";

/** Keeps document and shell backgrounds unified across routes on Meteora's #0f0f1b void. */
export function RouteShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isLanding = pathname === "/";
  const bgHex = "#0f0f1b";

  useLayoutEffect(() => {
    document.documentElement.style.backgroundColor = bgHex;
    document.body.style.backgroundColor = bgHex;
  }, [bgHex]);

  return (
    <div
      className={`flex min-h-screen flex-col text-[#F3F4F8] ${
        isLanding
          ? "bg-[linear-gradient(180deg,#161122_0%,#0f0f1b_260px)]"
          : "bg-[#0f0f1b]"
      }`}
    >
      {children}
    </div>
  );
}
