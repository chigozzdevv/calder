import { A, C, Callout, Code, H2, H3, Ol, P, Table, Ul } from "@/components/docs/ui";

const PDA_HELPER = `
import type { BN } from "@coral-xyz/anchor";
import { PublicKey } from "@solana/web3.js";
import { calder } from "./calder.ts";

export const program = calder.program;

export const pda = (...seeds: (Buffer | Uint8Array)[]) =>
  PublicKey.findProgramAddressSync(seeds, program.programId)[0];

export const seed = (text: string) => Buffer.from(text);

export const u64 = (value: BN) => value.toArrayLike(Buffer, "le", 8);
`;

export function RegisterApp() {
  return (
    <>
      <P>
        Anyone can register an app. There is no approval step. The wallet that registers it pays for its accounts and becomes its{" "}
        <strong className="font-medium text-[#e4e4f0]">authority</strong>, the only key that can change its settings, list markets and
        collect its fees.
      </P>

      <H2>Choose how your app authorizes trades</H2>
      <Table
        head={["App", "Authorizes each trade with", "Register with"]}
        rows={[
          ["Signer app", "An Ed25519 signature from a key on your server", <C key="s">registerSignerApp</C>],
          ["Program app", "A CPI from your Solana program, signed with its app address", <C key="p">registerApp</C>],
        ]}
      />
      <P>Both create the app account, its backing account, its backing token mint (6 decimals) and a locked backing token account.</P>

      <H2>Register a signer app</H2>
      <P>With the SDK, the client&apos;s wallet is the authority:</P>
      <Code lang="ts">{`
const app = await calder.apps.create({
  name: "My app", // at most 32 bytes
  feeBps: 5, // your fee, 0 to 10,000 bps
  publicKey: signer.publicKey,
});
// app.address, app.id, app.signature
`}</Code>
      <P>
        With the Anchor client, derive the app from the protocol&apos;s app counter. These snippets use <C>calder.program</C> and a small
        helper:
      </P>
      <Code title="pda.ts" lang="ts">{PDA_HELPER}</Code>
      <Code lang="ts">{`
const protocol = pda(seed("protocol"));
const { apps } = await program.account.protocol.fetch(protocol);
const app = pda(seed("app"), u64(apps));

await program.methods
  .registerSignerApp("My app", new BN(5), signer.publicKey)
  .accountsStrict({
    authority: wallet.publicKey,
    protocol,
    app,
    backing: pda(seed("backing"), app.toBuffer()),
    backingMint: pda(seed("backing-mint"), app.toBuffer()),
    lockedBacking: pda(seed("locked-backing"), app.toBuffer()),
    tokenProgram: TOKEN_PROGRAM_ID,
    systemProgram: SystemProgram.programId,
  })
  .rpc();
`}</Code>

      <H2>Register a program app</H2>
      <P>
        Your program&apos;s app address is the PDA of the seed <C>&quot;calder-app&quot;</C> under your program ID. Your program calls{" "}
        <C>register_app</C> and signs for that address, and the authority wallet signs the transaction as payer. See{" "}
        <A href="/docs/cpi">Rust CPI</A>.
      </P>

      <H2>Rules</H2>
      <Table
        head={["Check", "Error"]}
        rows={[
          ["Name longer than 32 bytes, or fee above 10,000 bps", <C key="a">InvalidAmount</C>],
          ["Signer key is the default public key", <C key="b">InvalidAccount</C>],
          ["Program app registered without its app address signing", <C key="c">Unauthorized</C>],
          ["Program ID already registered by another app", <C key="d">ProgramAlreadyRegistered</C>],
        ]}
      />
      <Callout>
        Registration doesn&apos;t list markets or add backing. A new app can take up to 2,000 USDC of risk on Tier 1 perp and binary
        markets until it is backed. See <A href="/docs/apps/backing">Back your app</A>.
      </Callout>
    </>
  );
}

export function BackApp() {
  return (
    <>
      <P>
        Backing is USDC deposited behind one app. It takes losses on that app&apos;s markets before the vault&apos;s LPs do, and it sets
        how much of the vault the app can use. Anyone can back any app, including its own team.
      </P>

      <H2>Starting capacity</H2>
      <P>An app that has never been backed can still trade, within tight limits:</P>
      <Ul>
        <li>Up to 2,000 USDC of capacity per app.</li>
        <li>Only on perp and binary markets on Tier 1 feeds. Event markets and Tier 2 and 3 feeds need backing.</li>
        <li>All apps on starting capacity together use at most 0.5% of the vault.</li>
      </Ul>
      <P>
        A trade past any of these limits fails with <C>CapacityExceeded</C>. The first backing deposit moves the app off starting
        capacity for good.
      </P>

      <H2>Capacity from backing</H2>
      <P>Each dollar of backing lets the app use more LP money, by market tier:</P>
      <Table
        head={["Market", "LP allocation per dollar of backing", "Capacity per dollar of backing"]}
        rows={[
          ["Tier 1 perps and binaries", "2", "3"],
          ["Tier 2", "1", "2"],
          ["Tier 3", "0.5", "1.5"],
          ["Event markets", "0.5", "1.5"],
        ]}
      />
      <P>
        Every bind and renewal checks that the backing the app&apos;s open positions and claims use stays within its backing. Market,
        tag, app and vault caps also apply. See <A href="/docs/reference/limits">Limits</A>.
      </P>

      <H2>Deposit backing</H2>
      <P>
        <C>depositBacking(amount)</C> moves USDC from the depositor into the vault and mints the app&apos;s backing tokens to them. The
        number of tokens follows the backing&apos;s current value, so it is 1:1 only for the first deposit.
      </P>
      <Code lang="ts">{`
import {
  createAssociatedTokenAccountIdempotentInstruction,
  getAssociatedTokenAddressSync,
  TOKEN_PROGRAM_ID,
} from "@solana/spl-token";

const vault = pda(seed("vault"));
const { usdcMint, tokens: vaultTokens } = await program.account.vault.fetch(vault);
const backingMint = pda(seed("backing-mint"), app.toBuffer());
const ownerTokens = getAssociatedTokenAddressSync(backingMint, owner);

await program.methods
  .depositBacking(new BN(1_000_000_000)) // 1,000 USDC
  .accountsStrict({
    owner,
    app,
    backing: pda(seed("backing"), app.toBuffer()),
    backingMint,
    vault,
    sharedReserve: pda(seed("shared-reserve")),
    vaultTokens,
    ownerUsdc: getAssociatedTokenAddressSync(usdcMint, owner),
    ownerTokens,
    tokenProgram: TOKEN_PROGRAM_ID,
  })
  .preInstructions([
    createAssociatedTokenAccountIdempotentInstruction(owner, ownerTokens, owner, backingMint),
  ])
  .rpc();
`}</Code>
      <P>
        Backing tokens are ordinary SPL tokens. Transferring them changes who bears the first loss, not how much backing the app has.
      </P>

      <H2>Reduce-only</H2>
      <P>
        When an app&apos;s backing is used up, the app becomes reduce-only: new binds fail with <C>ReduceOnly</C>. It leaves reduce-only
        once its backing is above 1,000 USDC again. A paused app is also reduce-only.
      </P>

      <H2>Withdraw backing</H2>
      <P>
        Backing leaves through a queue, and only backing not used by open positions and claims can be paid out. See{" "}
        <A href="/docs/liquidity/withdrawals">Withdrawals</A>.
      </P>
    </>
  );
}

export function ListMarkets() {
  return (
    <>
      <P>
        Your app&apos;s authority creates its markets with the Anchor client. Each market is a PDA of <C>&quot;market&quot;</C>, the app
        and the app&apos;s market counter, so read the counter just before you create one. The snippets use the helper from{" "}
        <A href="/docs/apps/register">Register an app</A>.
      </P>
      <Code lang="ts">{`
const { markets } = await program.account.app.fetch(app);
const market = pda(seed("market"), app.toBuffer(), u64(markets));
`}</Code>

      <H2>Perp markets</H2>
      <P>
        A perp market needs a Pyth feed in Calder&apos;s registry. The feed account is the PDA of <C>&quot;feed&quot;</C> and the 32-byte
        Pyth feed ID.
      </P>
      <Code lang="ts">{`
const feed = pda(seed("feed"), Buffer.from(pythFeedIdHex, "hex"));

await program.methods
  .createPerpMarket(new BN(10), new BN(maxMoveBps)) // max leverage, max move
  .accountsStrict({
    authority: wallet.publicKey,
    app,
    feed,
    market,
    systemProgram: SystemProgram.programId,
  })
  .rpc();
`}</Code>
      <Table
        head={["Argument", "Rule", "Error"]}
        rows={[
          [<C key="l">maxLeverage</C>, "From 1 to the feed tier's max leverage (20, 10 or 5)", <C key="le">LeverageTooHigh</C>],
          [<C key="m">maxMoveBps</C>, "Above zero and at most the feed's max move limit", <C key="me">MaxMoveTooHigh</C>],
          ["feed", "Approved in the registry", <C key="fe">FeedNotApproved</C>],
        ]}
      />

      <H2>Binary markets</H2>
      <Callout>
        Binary markets exist on chain only. The SDK doesn&apos;t wrap them and the Calder web app doesn&apos;t list or trade them.
      </Callout>
      <P>
        <C>createBinaryMarket(strike, direction, expiresAt)</C> creates claims that pay if the feed&apos;s price ends{" "}
        <C>above</C> or <C>below</C> the strike at <C>expiresAt</C>. It also takes the feed, the unit account for that feed and expiry
        (PDA of <C>&quot;unit&quot;</C>, the feed and <C>expiresAt</C> as a little-endian i64) and the feed&apos;s asset-class risk group.
      </P>
      <Ul>
        <li>
          <C>strike</C> must be above zero.
        </li>
        <li>
          <C>expiresAt</C> must be at least 15 minutes after creation (<C>ExpiryTooSoon</C>) and inside the feed&apos;s trading hours (
          <C>ExpiryOutsideHours</C>).
        </li>
        <li>
          Binds and sells stop 5 minutes before expiry (<C>TradingCutoff</C>).
        </li>
      </Ul>

      <H2>Event markets</H2>
      <P>
        An event market mirrors a reviewed Polymarket Yes/No market. It needs a listing signed by Calder&apos;s listing service. See{" "}
        <A href="/docs/predictions/list">List an event market</A>.
      </P>

      <Callout>
        The SDK doesn&apos;t wrap market creation. Use <C>calder.program</C> or your own Anchor client built from the IDL that ships with
        the SDK.
      </Callout>
    </>
  );
}

export function ManageApp() {
  return (
    <>
      <P>
        The app&apos;s authority signs every change. Pass <C>null</C> for any setting you don&apos;t want to change.
      </P>

      <H2>Update settings</H2>
      <Code lang="ts">{`
await program.methods
  .updateApp({
    name: null,
    feeBps: new BN(10),
    signer: null, // new order-signing key, signer apps only
    paused: null,
  })
  .accountsStrict({ authority: wallet.publicKey, app })
  .rpc();
`}</Code>
      <Table
        head={["Setting", "Effect"]}
        rows={[
          [<C key="n">name</C>, "At most 32 bytes."],
          [<C key="f">feeBps</C>, "Your fee on each trade, 0 to 10,000 bps, charged on top of Calder's fee."],
          [<C key="s">signer</C>, "Rotates the key that authorizes orders. Fails with InvalidAccount on a program app."],
          [<C key="p">paused</C>, "A paused app is reduce-only: new binds fail with ReduceOnly."],
        ]}
      />
      <Callout>
        After rotating the signer, authorizations signed by the old key no longer verify. Switch your server to the new key in the
        same release.
      </Callout>

      <H2>Collect fees</H2>
      <P>
        Your fee accrues on the app account. <C>collectAppFees</C> pays all of it to a USDC token account you choose and fails with{" "}
        <C>InvalidAmount</C> when nothing is owed.
      </P>
      <Code lang="ts">{`
const vault = pda(seed("vault"));
const { tokens: vaultTokens } = await program.account.vault.fetch(vault);

await program.methods
  .collectAppFees()
  .accountsStrict({
    authority: wallet.publicKey,
    app,
    vault,
    vaultTokens,
    destination,
    tokenProgram: TOKEN_PROGRAM_ID,
  })
  .rpc();
`}</Code>

      <H3>Watch your app</H3>
      <Ol>
        <li>
          Read the app with <C>program.account.app.fetch(app)</C>: its fee, signer, <C>paused</C>, <C>reduceOnly</C>, <C>backed</C> and
          fees owed.
        </li>
        <li>
          Listen for program events such as <C>AppUpdated</C>, <C>MarketCreated</C> and <C>AppFeesCollected</C>.
        </li>
      </Ol>
    </>
  );
}
