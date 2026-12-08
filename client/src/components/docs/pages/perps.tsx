import { A, C, Callout, Code, H2, H3, P, Step, Steps, Table, Ul } from "@/components/docs/ui";

export function OpenPosition() {
  return (
    <>
      <P>
        A perp open takes two signatures: your app&apos;s authorization of the exact order, and the trader&apos;s signature on the bind
        transaction. The transaction also carries a fresh Pyth price update for the market&apos;s feed.
      </P>

      <H2>The order</H2>
      <Table
        head={["Field", "Type", "Meaning"]}
        rows={[
          [<C key="1">side</C>, <C key="1t">&quot;long&quot; | &quot;short&quot;</C>, "Direction of the position."],
          [<C key="2">size</C>, <C key="2t">bigint</C>, "Position size in USDC base units. At most max leverage × collateral."],
          [<C key="3">collateral</C>, <C key="3t">bigint</C>, "USDC base units. At least 10 USDC."],
          [<C key="4">price</C>, <C key="4t">bigint</C>, "The price the trader expects, as a Pyth mantissa in the feed's exponent."],
          [<C key="5">slippageBps</C>, <C key="5t">bigint</C>, "How far the fill may move past price. Not part of the signed authorization."],
          [<C key="6">autoRenew</C>, <C key="6t">boolean</C>, "Let keepers renew the position. Needs your app's approval."],
          [<C key="7">nonce</C>, <C key="7t">bigint</C>, "Unique per trader and app. The position address is derived from it."],
        ]}
      />

      <Steps>
        <Step title="Authorize on your server">
          <P>Check the trader and the order against your own rules, then sign it with your app&apos;s signer key.</P>
          <Code title="server.ts" lang="ts">{`
const app = await calder.apps.get(appAddress);

const approval = await app.authorizePerp(
  {
    owner,
    market,
    side: "long",
    size: 500_000_000n, // 500 USDC
    collateral: 50_000_000n, // 50 USDC
    price,
    autoRenew: false,
    nonce,
    expiresAt: () => BigInt(Math.floor(Date.now() / 1000) + 30),
  },
  signer,
);
// approval: { publicKey, message, signature, expiresAt }
`}</Code>
          <P>
            <C>authorizePerp</C> fails if <C>signer</C> isn&apos;t the app&apos;s registered key, the app is paused or reduce-only, the
            market belongs to another app, or the expiry has passed. Keep expiries short: the program rejects an expired authorization
            with <C>QuoteExpired</C>.
          </P>
        </Step>

        <Step title="Bind with a fresh price">
          <P>With the SDK, the client&apos;s wallet is the trader and sends the transaction:</P>
          <Code lang="ts">{`
const quote = await calder.perps.quote(market, {
  side: "long",
  size: 500_000_000n,
  collateral: 50_000_000n,
  price,
  slippageBps: 100n,
  autoRenew: false,
  nonce,
});

const { address, signature } = await quote.bind({
  approval: () => requestApproval(quote.order), // calls your server
  priceUpdate: priceSource, // see Pyth prices
});
`}</Code>
          <P>
            Pass functions for <C>approval</C> and <C>priceUpdate</C> so the SDK fetches them as late as possible. When{" "}
            <C>priceUpdate</C> is a function, the SDK retries a stale-price failure with a newer update.
          </P>
        </Step>
      </Steps>

      <H2>What the program checks</H2>
      <Table
        head={["Check", "Error"]}
        rows={[
          ["Authorization missing, not signed by the app's key, or autoRenew not approved", <C key="a">Unauthorized</C>],
          ["Authorization expired", <C key="b">QuoteExpired</C>],
          ["Protocol paused", <C key="c">Paused</C>],
          ["App paused or reduce-only", <C key="d">ReduceOnly</C>],
          ["Feed outside its trading hours", <C key="e">MarketClosed</C>],
          ["Price update not fresh or not fully verified", <C key="f">StaleOracle</C>],
          ["Collateral below 10 USDC, or size above max leverage × collateral", <><C key="g">BelowMinCollateral</C>, <C key="g2">LeverageTooHigh</C></>],
          ["Entry price past price and slippageBps", <C key="h">SlippageExceeded</C>],
          ["Not enough USDC for collateral and fees", <C key="i">InsufficientFunds</C>],
          ["A cap would break", <C key="j">CapacityExceeded</C>],
        ]}
      />

      <H2 id="browser-wallets">Browser wallets</H2>
      <P>
        The SDK only sends transactions from its own wallet. When the trader signs in the browser, build the same transaction on your
        server with the Anchor client, set the trader as fee payer and return it unsigned. The app&apos;s approval goes in as an Ed25519
        verification instruction before the bind.
      </P>
      <Code title="server.ts" lang="ts">{`
import { Ed25519Program, SYSVAR_INSTRUCTIONS_PUBKEY } from "@solana/web3.js";

const bn = (value: bigint) => new BN(value.toString());
const m = await program.account.perpMarket.fetch(market);
const vaultState = await program.account.vault.fetch(vault);
const position = pda(seed("cover"), m.app.toBuffer(), owner.toBuffer(), u64(bn(nonce)));

const approvalIx = Ed25519Program.createInstructionWithPublicKey({
  publicKey: appSignerKey.toBytes(),
  message: Buffer.from(approval.message, "base64"),
  signature: Buffer.from(approval.signature, "base64"),
});

const tx = await program.methods
  .bindPosition(
    {
      side: { long: {} },
      size: bn(size),
      collateral: bn(collateral),
      price: bn(price),
      slippageBps: bn(slippageBps),
      autoRenew: false,
      nonce: bn(nonce),
    },
    { autoRenew: false, expiresAt: new BN(approval.expiresAt) },
  )
  .accountsStrict({
    owner,
    appAddress: null,
    protocol: pda(seed("protocol")),
    app: m.app,
    backing: pda(seed("backing"), m.app.toBuffer()),
    market,
    feed: m.feed,
    vault,
    sharedReserve: pda(seed("shared-reserve")),
    usdcMint: vaultState.usdcMint,
    position,
    escrow: pda(seed("escrow"), position.toBuffer()),
    fill: pda(seed("fill"), market.toBuffer(), u64(m.fills)),
    ownerUsdc: getAssociatedTokenAddressSync(vaultState.usdcMint, owner),
    vaultTokens: vaultState.tokens,
    priceUpdate,
    instructions: SYSVAR_INSTRUCTIONS_PUBKEY,
    tokenProgram: TOKEN_PROGRAM_ID,
    systemProgram: SystemProgram.programId,
  })
  .preInstructions([approvalIx])
  .transaction();

tx.feePayer = owner;
tx.recentBlockhash = (await connection.getLatestBlockhash()).blockhash;

// Send this to the browser for the trader to sign.
const unsigned = tx.serialize({ requireAllSignatures: false, verifySignatures: false }).toString("base64");
`}</Code>
      <Ul>
        <li>
          The trader&apos;s USDC token account must already exist.
        </li>
        <li>
          Read <C>m.fills</C> right before building: each bind creates the next fill account.
        </li>
        <li>
          If submission is uncertain, check the signature&apos;s status before building a new transaction. The first one may still land.
        </li>
      </Ul>
    </>
  );
}

export function ManagePosition() {
  return (
    <>
      <P>
        The trader owns the position. Closing, adding or removing collateral and turning settings off never need your app&apos;s
        approval. Renewing and turning auto-renewal on do.
      </P>

      <H2>Close</H2>
      <P>Close all or part of a position with a fresh price update:</P>
      <Code lang="ts">{`
const position = await calder.positions.get(positionAddress);

// Full close
await position.close({ priceUpdate: priceSource });

// Close 100 USDC of size
await position.close({ priceUpdate: priceSource, size: 100_000_000n });

// Close with a limit price
await position.close({ priceUpdate: priceSource, limitPrice });
`}</Code>
      <P>
        <C>size</C> is in USDC base units and <C>limitPrice</C> in the feed&apos;s exponent. The SDK checks that its wallet owns the
        position. The payout goes to the owner&apos;s USDC account.
      </P>
      <H3>App closes</H3>
      <P>
        The app that bound a position can close it too, for its own take-profit and stop-loss orders, while the position&apos;s{" "}
        <C>appCanClose</C> setting is on. A signer app passes a signed close with an expiry to <C>closePosition</C>; a program app signs
        as the closer with its app address. The payout still goes to the owner.
      </P>

      <H2>Other instructions</H2>
      <Table
        head={["Instruction", "Arguments", "Who signs"]}
        rows={[
          [<C key="1">closePosition</C>, <C key="1a">size?, limitPrice?, approval?</C>, "Owner, or the app that bound it"],
          [<C key="2">adjustPosition</C>, <C key="2a">Add(amount) | Remove(amount)</C>, "Owner"],
          [<C key="3">updatePosition</C>, <C key="3a">{"{ appCanClose?, autoRenew? }"}, approval?</C>, "Owner, plus app approval to turn auto-renewal on"],
          [<C key="4">renewPosition</C>, <C key="4a">approval?</C>, "Owner, plus app approval"],
        ]}
      />
      <P>
        A renewal adds risk, so it must fit the app&apos;s capacity, and the position&apos;s profit must cover the renewal costs (
        <C>NotProfitable</C>). The SDK wraps only <C>close</C>; call the others with the Anchor client.
      </P>

      <H2>Keepers</H2>
      <P>
        Anyone can run these against open positions, and Calder&apos;s keeper runs them every cycle. They need a fresh price update
        for the feed, and each pays the caller a reward from the position:
      </P>
      <Table
        head={["Instruction", "Does", "Caller's reward"]}
        rows={[
          [<C key="1">liquidatePosition</C>, "Closes a position at or below its maintenance margin", "0.5% of the position's size, out of its remaining collateral"],
          [<C key="2">capPosition</C>, "Closes a position that reached its cap price", "0.25 USDC"],
          [<C key="3">autoRenewPosition</C>, "Renews a position that has auto-renewal on", "0.25 USDC"],
        ]}
      />
      <P>
        Your app should watch its positions: keepers can close or renew them at any time. Read them with{" "}
        <C>program.account.position.fetch</C> or follow program events. See <A href="/docs/operate/keeper">Resolver and keeper</A>{" "}
        to run Calder&apos;s keeper yourself.
      </P>
    </>
  );
}

export function PythPrices() {
  return (
    <>
      <P>
        Every perp bind, close and keeper action reads a Pyth <C>PriceUpdateV2</C> account for the market&apos;s feed. Calder accepts
        an update only if it is fully verified, at most 5 seconds old and at least as new as the last price it used for that feed.
        Otherwise the transaction fails with <C>StaleOracle</C>.
      </P>

      <H2>Pick an update with the SDK</H2>
      <Code lang="ts">{`
import { pythPriceSource } from "@calder/sdk";

const priceSource = pythPriceSource(connection, {
  feedId, // 32-byte Pyth feed ID
  exponent: -8, // the feed's exponent
  accounts: [priceAccount],
});

await position.close({ priceUpdate: priceSource });
`}</Code>
      <P>
        Each call reads the candidate accounts and the Solana clock together and returns the newest update that passes every check. It
        returns the address together with a recent blockhash and context slot, so the transaction is sent against a state at least as new
        as the price.
      </P>
      <Table
        head={["Option", "Default", "Range"]}
        rows={[
          [<C key="1">accounts</C>, "required", "1 to 99 candidate accounts"],
          [<C key="2">maxAgeSeconds</C>, "5", "0 to 5"],
          [<C key="3">attempts</C>, "24", "1 to 100 reads, 250 ms apart"],
        ]}
      />
      <P>An account is skipped unless it is owned by the Pyth receiver program, is fully verified, matches the feed ID and exponent, and has a positive price.</P>

      <H2>Errors</H2>
      <Ul>
        <li>
          <C>PythPriceUnavailableError</C>: no candidate was fresh enough. <C>youngestAgeSeconds</C> holds the age of the newest verified
          update it saw.
        </li>
        <li>
          <C>TransactionUnconfirmedError</C>: the SDK sent the transaction but couldn&apos;t confirm it. Check <C>signature</C> on chain
          before trying again.
        </li>
      </Ul>
      <Callout>
        A price can still expire between selection and execution. Pass the source as a function, not a fixed address, and the SDK
        retries confirmed stale-price failures with a new update.
      </Callout>

      <H2>Where price accounts come from</H2>
      <P>
        Use a Pyth price feed account for the approved feed that is kept fresh, or run your own publisher. See{" "}
        <A href="/docs/operate/pyth">Pyth publisher</A>.
      </P>
    </>
  );
}
