"use client";

import React, { useLayoutEffect } from "react";
import { usePathname } from "next/navigation";

/** Keeps document and shell backgrounds unified across routes on #0f0f1b. */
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
      className={`flex flex-col text-[#F3F4F8] ${
        isLanding
          ? "h-[max(100dvh,680px)] overflow-hidden bg-[linear-gradient(180deg,#161122_0%,#0f0f1b_260px)] [&>main]:flex [&>main]:min-h-0 [&>main]:flex-1 [&>main]:flex-col"
          : "min-h-screen bg-[#0f0f1b]"
      }`}
    >
      {children}
    </div>
  );
}
