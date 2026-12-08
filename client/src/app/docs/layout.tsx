import React from "react";
import { DocsNavigation } from "@/components/docs/docs-navigation";

export default function DocsLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-[1320px] px-4 py-6 sm:px-6 lg:px-10 lg:py-10">
      <div className="mb-4 border-b border-[#232336] pb-3 md:hidden">
        <p className="mb-2 px-3 text-[10px] font-semibold tracking-[0.15em] text-[#74748d]">DOCS</p>
        <DocsNavigation />
      </div>
      <div className="grid gap-8 md:grid-cols-[190px_minmax(0,1fr)] lg:gap-12">
        <aside className="hidden md:block">
          <div className="sticky top-20">
            <p className="mb-3 px-3 text-[10px] font-semibold tracking-[0.15em] text-[#74748d]">DOCS</p>
            <DocsNavigation />
          </div>
        </aside>
        <div className="min-w-0">{children}</div>
      </div>
    </div>
  );
}
