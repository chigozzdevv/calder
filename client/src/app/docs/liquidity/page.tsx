import { DocsCode, DocsNotice, DocsPage, DocsSection, DocsInlineCode } from "@/components/docs/docs-components";

export default function LiquidityPage() {
  return (
    <DocsPage
      title="Vault and app backing"
      description="Integrate shared-vault LP deposits or app-specific first-loss backing with Calder’s generated Anchor instructions."
    >
      <DocsNotice>
        The current TypeScript SDK does not provide high-level deposit or withdrawal methods. Use the generated Anchor client and the exact account constraints for your deployed IDL. This guide describes program behavior; it is not an investment return promise.
      </DocsNotice>

      <DocsSection id="choose" title="Choose which capital flow you need">
        <div className="overflow-x-auto rounded-lg border border-[#2b2b42] bg-[#171725]">
          <table className="w-full min-w-[560px] text-left text-xs">
            <thead className="border-b border-[#2b2b42] text-[10px] uppercase tracking-wide text-[#85859f]"><tr><th className="px-4 py-3">Flow</th><th className="px-4 py-3">Deposits</th><th className="px-4 py-3">Receives</th></tr></thead>
            <tbody className="divide-y divide-[#2b2b42] text-[#a7a7bd]">
              <tr><td className="px-4 py-3 font-medium text-[#F3F4F8]">Vault LP</td><td className="px-4 py-3">USDC to the shared vault.</td><td className="px-4 py-3">CALP vault-share tokens; exposure is to the shared pool.</td></tr>
              <tr><td className="px-4 py-3 font-medium text-[#F3F4F8]">App backer</td><td className="px-4 py-3">USDC allocated to one app’s backing account.</td><td className="px-4 py-3">That app’s backing tokens; this capital is first-loss for the app’s ledger.</td></tr>
            </tbody>
          </table>
        </div>
        <p>Both deposits transfer USDC into the vault token account, but the shares, accounting, withdrawal queue, and risk exposure are different. Depositing to one flow does not deposit to the other.</p>
      </DocsSection>

      <DocsSection id="deposit" title="Deposit USDC">
        <p>Call Anchor’s generated <DocsInlineCode>deposit</DocsInlineCode> for a vault LP deposit or <DocsInlineCode>depositBacking</DocsInlineCode> for an app backer deposit. Amounts are integer USDC base units (six decimals). Create the destination share-token associated account idempotently if it does not already exist.</p>
        <DocsCode>{`// Shared-vault LP shares
const lpTx = await program.methods
  .deposit(new BN(usdcAmount))
  .accountsStrict({
    owner, vault, sharedReserve, vaultTokens, shareMint,
    ownerUsdc, ownerShares, tokenProgram,
  })
  .preInstructions([createOwnerSharesAtaIfMissing])
  .transaction();

// Backing tokens for one app
const backingTx = await program.methods
  .depositBacking(new BN(usdcAmount))
  .accountsStrict({
    owner, app, backing, backingMint, vault, sharedReserve,
    vaultTokens, ownerUsdc, ownerTokens, tokenProgram,
  })
  .preInstructions([createOwnerBackingAtaIfMissing])
  .transaction();`}</DocsCode>
        <p>The share amount is calculated from the current pool value and mint supply, not necessarily one-for-one after the initial deposit. Backing deposit marks the app as backed and updates the app’s backing ledger.</p>
      </DocsSection>

      <DocsSection id="request" title="Request a withdrawal">
        <p>Withdrawals begin with a request. The program transfers the user’s CALP or app backing tokens into a locked account and records an optional minimum USDC payout. Use the current queue ID when deriving the request PDA.</p>
        <DocsCode>{`const lpRequest = await program.methods
  .requestWithdrawal(new BN(shareAmount), minUsdcOutOrNull)
  .accountsStrict({ owner, vault, ownerShares, lockedShares, request, tokenProgram, systemProgram })
  .transaction();

const backingRequest = await program.methods
  .requestBackingWithdrawal(new BN(backingTokenAmount), minUsdcOutOrNull)
  .accountsStrict({ owner, backing, ownerTokens, lockedBacking, request, tokenProgram, systemProgram })
  .transaction();`}</DocsCode>
        <p>Mainnet LP withdrawals wait 24 hours; mainnet app-backing withdrawals wait 7 days. Devnet and Testnet builds use 5 minutes and 30 minutes respectively. Use the deployed program’s build configuration as the source of truth for the active delay.</p>
        <p>The output is calculated when a request is completed. If the optional minimum is not met, the request is skipped and remains queued. The owner can cancel their request to return the locked shares or backing tokens.</p>
      </DocsSection>

      <DocsSection id="complete" title="Complete or cancel requests">
        <p>After a request is ready, submit <DocsInlineCode>completeWithdrawals</DocsInlineCode> or <DocsInlineCode>completeBackingWithdrawals</DocsInlineCode>. Neither instruction has a signer account, so any caller can submit it. Completion is bounded by available free vault capital; backing payouts are also held if they would reduce backing below the app’s amount already in use.</p>
        <p>Pass pending requests in queue order as remaining accounts: each request PDA, then its owner and USDC destination account. Skip owner/destination entries for already closed request PDAs. Process all required accounts and verify emitted withdrawal events to determine which requests were paid, skipped, or left queued.</p>
        <p>Use <DocsInlineCode>cancelWithdrawal</DocsInlineCode> or <DocsInlineCode>cancelBackingWithdrawal</DocsInlineCode> with the owner and request PDA to release the locked shares/tokens back to the owner.</p>
      </DocsSection>

      <DocsSection id="wallet" title="Browser wallet transaction pattern">
        <p>For non-custodial users, build the Anchor transaction on your server with the user as fee payer, return it unsigned, and let their browser wallet sign it. The deposit and withdrawal instructions require the user’s signature. The current Calder web app’s <DocsInlineCode>prepareVaultActionTx</DocsInlineCode> in <DocsInlineCode>client/src/server/tx-builder.ts</DocsInlineCode> demonstrates LP deposit, backing deposit, request, and cancel construction.</p>
        <p>Users also need SOL for transaction fees and enough USDC for the requested deposit. Creating token accounts and withdrawal request accounts adds rent costs.</p>
      </DocsSection>
    </DocsPage>
  );
}
