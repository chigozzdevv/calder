import React, { Suspense } from "react";
import { VaultConsole } from "@/components/vault/vault-console";

export default function VaultPage() {
  return (
    <Suspense fallback={<div className="mx-auto max-w-[1440px] p-8 text-xs text-[#637082]">Loading vault…</div>}>
      <VaultConsole />
    </Suspense>
  );
}
