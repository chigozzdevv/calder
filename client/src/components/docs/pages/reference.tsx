import { instructionGroups, programErrors } from "@/components/docs/idl-data";
import { A, C, Code, H2, H3, P, Table, Ul } from "@/components/docs/ui";

export function SdkReference() {
  return (
    <>
      <P>
        <C>@calder/sdk</C> targets Node.js 25.6 or later and ships the Calder IDL. Amounts are <C>bigint</C> in base units; Anchor
        accounts it returns use <C>BN</C>.
      </P>

      <H2>createCalder</H2>
      <Code lang="ts">{`
const calder = await createCalder({
  network,      // "mainnet" | "devnet" | "testnet"
  wallet,       // Anchor Wallet: signs and pays for every transaction
  rpcUrl,       // optional, defaults to the public RPC for the network
  rpcWsUrl,     // optional
  commitment,   // optional, default "confirmed"
});
`}</Code>
      <Table
        head={["Member", "Returns"]}
        rows={[
          [<C key="1">program</C>, "The Anchor Program for Calder."],
          [<C key="2">apps.create({"{ name, feeBps, publicKey }"})</C>, <>The app, plus <C key="2a">id</C> and <C key="2b">signature</C>.</>],
          [<C key="3">apps.get(address)</C>, <><C key="3a">{"{ address, account, authorize, authorizePerp }"}</C></>],
          [<C key="4">perps.quote(market, order)</C>, <><C key="4a">{"{ market, position, order, bind }"}</C></>],
          [<C key="5">positions.get(address)</C>, <><C key="5a">{"{ address, account, close }"}</C></>],
          [<C key="6">events.quote(market, order)</C>, <><C key="6a">{"{ market, claim, order, bind }"}</C></>],
          [<C key="7">claims.get(address)</C>, <><C key="7a">{"{ address, account, redeem }"}</C></>],
        ]}
      />

      <H3>Methods</H3>
      <Table
        head={["Method", "Arguments", "Result"]}
        rows={[
          [<C key="1">app.authorize</C>, <C key="1a">{"{ owner, market, outcome, shares, maxCost, nonce, expiresAt }, signer"}</C>, <C key="1r">SignedApproval</C>],
          [<C key="2">app.authorizePerp</C>, <C key="2a">{"{ owner, market, side, size, collateral, price, autoRenew, nonce, expiresAt }, signer"}</C>, <C key="2r">SignedApproval</C>],
          [<C key="3">perpQuote.bind</C>, <C key="3a">{"{ approval, priceUpdate }"}</C>, <C key="3r">{"{ address, signature }"}</C>],
          [<C key="4">position.close</C>, <C key="4a">{"{ priceUpdate, size?, limitPrice?, skipPreflight? }"}</C>, <C key="4r">{"{ signature }"}</C>],
          [<C key="5">eventQuote.bind</C>, <C key="5a">{"{ approval, venueUpdate }"}</C>, <C key="5r">{"{ address, signature }"}</C>],
          [<C key="6">claim.redeem</C>, "none", "Transaction signature"],
        ]}
      />
      <P>
        <C>expiresAt</C> is a <C>bigint</C> of Unix seconds, or a function that returns one. <C>approval</C>, <C>priceUpdate</C> and{" "}
        <C>venueUpdate</C> can each be a value or an async function.
      </P>

      <H2>Functions</H2>
      <Table
        head={["Export", "Use"]}
        rows={[
          [<C key="1">authorizeClaim(network, signer, order)</C>, "Signs a claim order without reading the chain."],
          [<C key="2">authorizePerp(network, signer, order)</C>, "Signs a perp order without reading the chain."],
          [<C key="3">pythPriceSource(connection, options)</C>, <>Returns a price update source. See <A key="3a" href="/docs/perps/prices">Pyth prices</A>.</>],
          [<C key="4">PythPriceUnavailableError</C>, <>No fresh update was found. Has <C key="4a">youngestAgeSeconds</C>.</>],
          [<C key="5">TransactionUnconfirmedError</C>, <>Sent but not confirmed. Has <C key="5a">signature</C>.</>],
        ]}
      />

      <H2>Types</H2>
      <Code lang="ts">{`
type Network = "mainnet" | "devnet" | "testnet";

type SignedApproval = {
  publicKey: string;  // base58
  message: string;    // base64
  signature: string;  // base64
  expiresAt: string;  // Unix seconds
};

type VenueUpdate = {
  update: {
    venue: string;
    venueMarket: string;
    bid: number;
    ask: number;
    bidDepth: number;
    askDepth: number;
    readAt: number;
  };
  signer: string;
  message: string;
  signature: string;
};

type PriceUpdateSource =
  | PublicKey
  | (() => Promise<PublicKey | { address: PublicKey; blockhash: string; minContextSlot?: number }>);
`}</Code>

      <H2>Signed messages</H2>
      <P>
        Every signed message is the domain <C>calder.markets/&lt;network&gt;/&lt;kind&gt;</C> followed by the SHA-256 of the encoded
        fields. Kinds are <C>perp</C> and <C>claim</C> for app approvals, <C>listing</C> for listings and <C>update</C> for venue updates.
        The network in the domain must match the program build.
      </P>

      <H2>Sending</H2>
      <P>
        The SDK signs with its wallet and rebroadcasts the same transaction every 2 seconds until it reaches the client&apos;s
        commitment, for up to 90 seconds. After that it throws <C>TransactionUnconfirmedError</C>. A failed transaction throws{" "}
        <C>SendTransactionError</C>.
      </P>
    </>
  );
}

export function InstructionsReference() {
  return (
    <>
      <P>
        Names are as the Anchor TypeScript client exposes them. The IDL ships with <C>@calder/sdk</C>. Arguments marked optional in the
        IDL take <C>null</C>.
      </P>
      {instructionGroups.map((group) => (
        <section key={group.title}>
          <H2>{group.title}</H2>
          <Table
            head={["Instruction", "Signers", "Arguments"]}
            rows={group.rows.map((row) => [
              <C key="n">{row.name}</C>,
              row.signers.length ? row.signers.join(", ") : "none",
              row.args.length ? <C key="a">{row.args.join(", ")}</C> : "none",
            ])}
          />
        </section>
      ))}
      <Ul>
        <li>
          <C>registerApp</C> also needs the app address to sign through CPI. See <A href="/docs/cpi">Rust CPI</A>.
        </li>
        <li>
          <C>appAddress</C> is the signer for program apps and <C>null</C> for signer apps.
        </li>
      </Ul>
    </>
  );
}

export function ErrorsReference() {
  return (
    <>
      <P>
        Calder&apos;s program errors start at 6000. In transaction logs they appear as <C>custom program error: 0x…</C>; Anchor clients
        map them to the names below.
      </P>
      <Table
        head={["Code", "Hex", "Name", "Meaning"]}
        rows={programErrors.map((error) => [
          error.code,
          <C key="h">0x{error.code.toString(16)}</C>,
          <C key="n">{error.name}</C>,
          error.message,
        ])}
      />

      <H2>SDK errors</H2>
      <Table
        head={["Error", "When"]}
        rows={[
          [<C key="1">PythPriceUnavailableError</C>, "No candidate Pyth account had a fresh, fully verified price."],
          [<C key="2">TransactionUnconfirmedError</C>, "The transaction was sent but not confirmed in time. Check its signature before retrying."],
          ["Signer is not authorized for this app", "The key passed to authorize isn't the app's registered signer."],
          ["App is not accepting new trades", "The app is paused or reduce-only."],
          ["Market does not belong to this app", "The market was listed by another app."],
          ["Authorization has expired", "expiresAt is not in the future."],
          ["Signature does not match the transaction", "The approval or venue update covers different fields than the bind."],
          ["Venue update is for a different market", "The relayer update names another venue market."],
        ]}
      />
    </>
  );
}

export function LimitsReference() {
  return (
    <>
      <P>These are program constants. USDC amounts are in whole USDC; percentages of the vault use its current value.</P>

      <H2>Feed tiers</H2>
      <Table
        head={["Limit", "Tier 1", "Tier 2", "Tier 3"]}
        rows={[
          ["Max leverage", "20", "10", "5"],
          ["Maintenance margin", "2.5%", "7.5%", "10%"],
          ["Calder trading fee", "6 bps", "8 bps", "12 bps"],
          ["Max skew spread", "10 bps", "20 bps", "40 bps"],
          ["Max Pyth confidence", "20 bps", "50 bps", "100 bps"],
          ["Max Pyth price age", "5 s", "5 s", "5 s"],
          ["LP allocation per market", "2% of vault", "1% of vault", "0.25% of vault"],
          ["LP allocation per dollar of backing", "2", "1", "0.5"],
          ["Max feed net cap", "10% of vault", "5% of vault", "1% of vault"],
          ["Starting capacity", "Yes", "No", "No"],
        ]}
      />

      <H2>Event markets</H2>
      <Table
        head={["Limit", "Value"]}
        rows={[
          ["Calder trading fee", "50 bps"],
          ["LP allocation per dollar of backing", "0.5"],
          ["LP allocation per market", "0.25% of vault"],
          ["LP allocation per correlation tag", "1% of vault"],
          ["Relayer update age", "At most 30 s, and at most 1 s ahead of the chain"],
          ["Set depth", "500 USDC on each side of the book"],
          ["First price", "Two relayers within 1¢, read within 60 s"],
        ]}
      />

      <H2>Apps and the vault</H2>
      <Table
        head={["Limit", "Value"]}
        rows={[
          ["LP allocation per app", "10% of vault"],
          ["Vault reserves", "50% of vault"],
          ["Starting capacity", "2,000 USDC per app, 0.5% of vault across all apps"],
          ["Leave reduce-only", "Backing above 1,000 USDC"],
          ["Minimum perp collateral", "10 USDC"],
          ["App name", "32 bytes"],
          ["App fee", "0 to 10,000 bps"],
          ["Protocol share of fees", "10%"],
          ["Borrow rate", "0.002% per hour, rising to 0.02% per hour at 50% utilization"],
        ]}
      />

      <H2>Binaries</H2>
      <Table
        head={["Limit", "Value"]}
        rows={[
          ["Shortest expiry", "15 minutes after creation"],
          ["Trading cutoff", "5 minutes before expiry"],
        ]}
      />

      <H2>Bonds and rewards</H2>
      <Table
        head={["Item", "Value"]}
        rows={[
          ["First relayer or resolver bond", "25,000 USDC or 0.5% of vault, whichever is greater"],
          ["Dispute bond", "500 USDC"],
          ["Liquidation fee, paid to the liquidator", "0.5% of position size"],
          ["Cap-close reward", "0.25 USDC"],
          ["Auto-renew reward", "0.25 USDC"],
        ]}
      />

      <H2>Durations</H2>
      <Table
        head={["Wait", "Mainnet build", "Devnet and testnet builds"]}
        rows={[
          ["Vault withdrawal", "24 hours", "5 minutes"],
          ["Backing withdrawal", "7 days", "30 minutes"],
          ["Dispute window", "24 hours", "30 minutes"],
          ["Admin timelock", "3 days", "10 minutes"],
        ]}
      />
    </>
  );
}
