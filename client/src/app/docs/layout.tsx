import React from "react";
import { JetBrains_Mono } from "next/font/google";
import { DocsMobileNav, DocsSidebar } from "@/components/docs/sidebar";

const codeFont = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-code",
  display: "swap",
});

export default function DocsLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className={`docs-root ${codeFont.variable} mx-auto w-full max-w-[1360px] px-4 sm:px-6 lg:px-8`}>
      <div className="flex gap-10 lg:gap-12">
        <aside className="hidden w-[220px] shrink-0 md:block">
          <div className="sticky top-14 h-[calc(100vh-3.5rem)] overflow-y-auto py-10 pr-2 [scrollbar-width:thin]">
            <DocsSidebar />
          </div>
        </aside>
        <div className="min-w-0 flex-1 py-8 md:py-10">
          <DocsMobileNav />
          {children}
        </div>
      </div>
    </div>
  );
}
