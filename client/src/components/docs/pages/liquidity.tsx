import { A, C, Callout, Code, H2, H3, P, Table, Ul } from "@/components/docs/ui";

export function VaultDeposits() {
  return (
    <>
      <P>
        The vault holds the USDC that backs every app&apos;s trades. LPs deposit USDC and receive vault shares, a standard SPL token. LPs
        take losses only after the app&apos;s own backing, and earn a share of fees and trading gains across all apps.
      </P>

      <H2>Deposit</H2>
      <P>
        <C>deposit(amount)</C> moves <C>amount</C> USDC base units from the owner into the vault and mints shares. The number of shares
        follows the vault&apos;s current value and share supply, so it is 1:1 only for the first deposit.
      </P>
      <Code lang="ts">{`
const vault = pda(seed("vault"));
const { usdcMint, tokens: vaultTokens, shareMint } = await program.account.vault.fetch(vault);
const ownerShares = getAssociatedTokenAddressSync(shareMint, owner);

await program.methods
  .deposit(new BN(100_000_000)) // 100 USDC
  .accountsStrict({
    owner,
    vault,
    sharedReserve: pda(seed("shared-reserve")),
    vaultTokens,
    shareMint,
    ownerUsdc: getAssociatedTokenAddressSync(usdcMint, owner),
    ownerShares,
    tokenProgram: TOKEN_PROGRAM_ID,
  })
  .preInstructions([
    createAssociatedTokenAccountIdempotentInstruction(owner, ownerShares, owner, shareMint),
  ])
  .rpc();
`}</Code>
      <Table
        head={["Check", "Error"]}
        rows={[
          ["Amount is zero", <C key="a">InvalidAmount</C>],
          ["Owner holds less USDC than the amount", <C key="b">InsufficientFunds</C>],
        ]}
      />
      <Callout>
        The SDK has no deposit helper. For a browser wallet, build the transaction on your server with the owner as fee payer and return
        it unsigned.
      </Callout>

      <H2>Next</H2>
      <P>
        Shares leave the vault through the withdrawal queue. See <A href="/docs/liquidity/withdrawals">Withdrawals</A>.
      </P>
    </>
  );
}

export function Withdrawals() {
  return (
    <>
      <P>
        Vault shares and app backing tokens leave through a queue: the owner requests, waits, and the request is paid in order when
        the vault can pay it. Requests are paid at the value when they are paid, not when they were made.
      </P>

      <H2>Request</H2>
      <Table
        head={["Pool", "Instruction", "Wait"]}
        rows={[
          ["Vault shares", <C key="a">requestWithdrawal(shares, minAmount)</C>, "24 hours on mainnet, 5 minutes on devnet and testnet"],
          ["App backing", <C key="b">requestBackingWithdrawal(tokens, minAmount)</C>, "7 days on mainnet, 30 minutes on devnet and testnet"],
        ]}
      />
      <P>
        The request moves the tokens into the pool&apos;s locked account. Its address is the PDA of <C>&quot;withdrawal&quot;</C>, the
        pool (the vault or the app&apos;s backing account) and the queue&apos;s next ID:
      </P>
      <Code lang="ts">{`
const vaultState = await program.account.vault.fetch(vault);
const request = pda(seed("withdrawal"), vault.toBuffer(), u64(vaultState.queue.nextId));

await program.methods
  .requestWithdrawal(new BN(shares), new BN(minUsdc)) // or null for no minimum
  .accountsStrict({
    owner,
    vault,
    ownerShares,
    lockedShares: vaultState.lockedShares,
    request,
    tokenProgram: TOKEN_PROGRAM_ID,
    systemProgram: SystemProgram.programId,
  })
  .rpc();
`}</Code>
      <H3>Minimum amount</H3>
      <P>
        <C>minAmount</C> is the least USDC the owner accepts. When the request would be paid less, it is skipped and stays queued in
        its place, and the requests behind it are still paid. It is tried again each time the queue is processed.
      </P>

      <H2>Complete</H2>
      <P>
        <C>completeWithdrawals</C> and <C>completeBackingWithdrawals</C> have no signer: anyone can process the queue, and the keeper
        does. Pass the pending requests from the head of the queue as remaining accounts: each request, then its owner and the
        owner&apos;s USDC token account. For a request that is already closed, pass only its address.
      </P>
      <Ul>
        <li>Processing stops at the first request whose wait isn&apos;t over.</li>
        <li>
          A vault request is held while paying it would leave the vault&apos;s reserves above 50% of its value, or exceed its free
          capital.
        </li>
        <li>A backing request is held while it would pay out backing used by the app&apos;s open positions and claims.</li>
        <li>
          If nothing moves, the transaction fails with <C>WithdrawalNotReady</C>.
        </li>
      </Ul>

      <H2>Cancel</H2>
      <P>
        The owner can cancel a request any time before it is paid with <C>cancelWithdrawal</C> or <C>cancelBackingWithdrawal</C>. The
        locked tokens return to the owner. A new request waits the full time again.
      </P>
    </>
  );
}
