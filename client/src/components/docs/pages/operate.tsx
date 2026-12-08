import { A, C, Callout, Code, H2, P, Table, Ul } from "@/components/docs/ui";

export function Services() {
  return (
    <>
      <P>
        Event markets depend on a few off-chain services: a listing service and relayers that sign data, and a resolver that posts
        results. A keeper settles and marks event markets, pays withdrawals, and liquidates, cap-closes and auto-renews perp positions.
        Perp markets need a fresh Pyth price account. All of them live in the <C>@calder/server</C> package and run from the repository
        root.
      </P>

      <Table
        head={["Service", "Command", "Signs with"]}
        rows={[
          ["Listing", <C key="1">start:listing</C>, <C key="1k">CALDER_LISTING_KEYPAIR</C>],
          ["Relayer", <C key="2">start:relayer</C>, <C key="2k">CALDER_RELAYER_KEYPAIR</C>],
          ["Resolver", <C key="3">start:resolver</C>, <C key="3k">CALDER_RESOLVER_KEYPAIR</C>],
          ["Keeper", <C key="4">start:keeper</C>, <><C key="4k">CALDER_KEEPER_KEYPAIR</C>, <C key="4r">CALDER_RELAYER_KEYPAIR</C></>],
          ["Pyth publisher", <C key="5">start:pyth-publisher</C>, <C key="5k">CALDER_PYTH_PAYER_KEYPAIR</C>],
        ]}
      />
      <Code lang="bash">{`pnpm --filter @calder/server start:listing`}</Code>

      <H2>Settings</H2>
      <P>
        Each command reads a <C>.env</C> file in the repository root if there is one, and settings already in the environment. Keypair
        settings are paths to Solana keypair JSON files.
      </P>
      <Table
        head={["Variable", "Used by", "Meaning"]}
        rows={[
          [<C key="1">CALDER_NETWORK</C>, "Listing, relayer, keeper, Pyth publisher", <><C key="1a">mainnet</C>, <C key="1b">devnet</C> or <C key="1c">testnet</C>. Must match the program build: it sets the signing domain.</>],
          [<C key="2">CALDER_RPC_URL</C>, "All", "Solana RPC for the deployment."],
          [<C key="3">CALDER_RPC_WS_URL</C>, "All", "Optional WebSocket endpoint."],
          [<C key="4">CALDER_IDL_PATH</C>, "All", "Optional path to a Calder IDL, instead of the one bundled with the SDK."],
          [<C key="5">CALDER_REVIEWED_MARKETS_FILE</C>, "Listing, relayer, resolver", "The reviewed markets file."],
          [<C key="6">CALDER_POLL_MS</C>, "Resolver, keeper", "Time between runs. Default 15000."],
        ]}
      />

      <H2>HTTP services</H2>
      <Ul>
        <li>The listing service and relayers listen on 127.0.0.1 and answer GET requests only. Put them behind your own server.</li>
        <li>
          <C>GET /health</C> returns <C>{"{ \"ok\": true }"}</C>.
        </li>
        <li>
          A market that isn&apos;t reviewed, isn&apos;t open or has no usable book returns <C>422</C> with an <C>error</C> message. Other
          failures return <C>502</C>.
        </li>
        <li>Responses are never cached.</li>
      </Ul>

      <H2>Workers</H2>
      <Ul>
        <li>
          <C>--once</C> runs one pass and exits. Without it, the worker repeats every <C>CALDER_POLL_MS</C>.
        </li>
        <li>
          <C>--submit</C> sends transactions. Without it, the worker only reports what it would do and needs no keypair.
        </li>
      </Ul>
      <Callout>
        Keep keypair files, credential-bearing RPC URLs and the Pyth API key on the server. Never ship them to a browser.
      </Callout>
    </>
  );
}

export function ListingRelayer() {
  return (
    <>
      <P>
        The listing service signs event listings and the relayer signs venue updates, both only for markets in the reviewed markets
        file. The current adapter supports Polymarket Yes/No markets.
      </P>

      <H2 id="reviewed-markets">Reviewed markets</H2>
      <P>
        <C>CALDER_REVIEWED_MARKETS_FILE</C> is a JSON array. Inspect each market first with{" "}
        <C>pnpm --filter @calder/server inspect:polymarket &lt;market-id&gt;</C> and copy its fingerprint.
      </P>
      <Code title="reviewed-markets.json" lang="json">{`
[
  {
    "id": "123456",
    "fingerprint": "<64 hex characters from the inspector>",
    "category": "crypto",
    "closesAt": 1767222000,
    "tags": ["btc-price"],
    "assetClass": "crypto"
  }
]
`}</Code>
      <Table
        head={["Field", "Rule"]}
        rows={[
          [<C key="1">id</C>, "The Polymarket market ID, as a decimal string."],
          [<C key="2">fingerprint</C>, "64 lowercase hex characters, as printed by the inspector."],
          [<C key="3">category</C>, "A category approved on chain. Lowercase letters, digits and dashes, up to 32 characters."],
          [<C key="4">closesAt</C>, "When Calder stops trading the market, in Unix seconds. Must be before the venue closes."],
          [<C key="5">tags</C>, "Up to 8 unique correlation tags, lowercase letters, digits and dashes. Empty means unclassified."],
          [<C key="6">assetClass</C>, <>Optional. <C key="6a">crypto</C>, <C key="6b">metals</C>, <C key="6c">fx</C> or <C key="6d">equities</C>.</>],
        ]}
      />
      <P>Markets that share a tag count as correlated, so give markets that tend to resolve together the same tag.</P>

      <H2>Listing service</H2>
      <Code lang="bash">{`pnpm --filter @calder/server start:listing   # port 8787, or CALDER_LISTING_PORT`}</Code>
      <P>
        <C>GET /listings/&lt;market-id&gt;?app=&lt;app-address&gt;</C> returns the listing, the signer and the base64 message and
        signature. Its key must be the protocol&apos;s listing signer. See <A href="/docs/predictions/list">List an event market</A>.
      </P>

      <H2>Relayer</H2>
      <Code lang="bash">{`pnpm --filter @calder/server start:relayer   # port 8788, or CALDER_RELAYER_PORT`}</Code>
      <P>
        <C>GET /quotes/&lt;market-id&gt;</C> reads the Polymarket book and returns a signed update. It refuses markets that are closed
        or whose book read is outside its freshness window. See <A href="/docs/predictions/buy">Buy a claim</A>.
      </P>
      <P>
        A new market&apos;s first price needs updates from two different relayers. Run a second instance with its own approved key:
      </P>
      <Code lang="bash">{`
CALDER_RELAYER_PORT=8789 \\
CALDER_RELAYER_KEYPAIR=/path/to/second-relayer.json \\
pnpm --filter @calder/server start:relayer
`}</Code>

      <H2>On-chain approval</H2>
      <P>
        A relayer key works only once Calder&apos;s admin has approved it (<C>executeRelayerChange</C>) and it is registered with a
        bond through <C>registerRelayer(amount)</C>, signed by the relayer key and the bond&apos;s owner. The first bond must be at least
        25,000 USDC or 0.5% of the vault&apos;s value, whichever is greater. The resolution council can cut a relayer&apos;s bond with{" "}
        <C>cutRelayerBond</C>.
      </P>
    </>
  );
}

export function ResolverKeeper() {
  return (
    <>
      <P>
        The resolver posts event results. The keeper settles event markets, pays queued withdrawals, liquidates, cap-closes and
        auto-renews perp positions, and marks event prices. Anyone can run a keeper. A resolver needs an approved, bonded key.
      </P>

      <H2>Resolver</H2>
      <Code lang="bash">{`
pnpm --filter @calder/server start:resolver --once            # report only
pnpm --filter @calder/server start:resolver --once --submit   # post results
`}</Code>
      <P>
        Each run checks the reviewed, listed markets for a final Polymarket result and, with <C>--submit</C>, posts it with{" "}
        <C>postResult</C>. The resolver key must be approved (<C>executeResolverChange</C>) and registered with a bond through{" "}
        <C>registerResolver(amount)</C>, with the same minimum as a relayer bond.
      </P>

      <H2>Disputes</H2>
      <P>
        After a result is posted, anyone can dispute it with <C>disputeResult</C> and a 500 USDC bond during the dispute window: 24 hours
        on mainnet, 30 minutes on devnet and testnet. The resolution council decides disputes.
      </P>

      <H2>Keeper</H2>
      <Code lang="bash">{`
pnpm --filter @calder/server start:keeper --once            # report only
pnpm --filter @calder/server start:keeper --once --submit   # send transactions
`}</Code>
      <P>Each run does four jobs, in order:</P>
      <Table
        head={["Job", "Instruction"]}
        rows={[
          ["Settle event markets whose result is final", <C key="1">settleEventMarket</C>],
          ["Pay ready requests in the vault and backing queues", <><C key="2">completeWithdrawals</C>, <C key="2b">completeBackingWithdrawals</C></>],
          [
            "Liquidate, cap-close and auto-renew perp positions that reached their trigger",
            <><C key="3">liquidatePosition</C>, <C key="3b">capPosition</C>, <C key="3c">autoRenewPosition</C></>,
          ],
          ["Mark event markets with a signed venue update", <C key="4">markEventMarket</C>],
        ]}
      />
      <P>
        For perps, the keeper reads every open position, compares it with the latest Pyth price for its feed and, for each position
        near its liquidation price, cap price or auto-renew trigger, posts a fresh price update and sends the instruction. The program
        decides whether the trigger has been reached. Prices come from Pyth&apos;s Hermes service, so the keeper also needs{" "}
        <C>PYTH_API_KEY</C>.
      </P>
      <P>
        With <C>--submit</C>, it pays fees from <C>CALDER_KEEPER_KEYPAIR</C> and signs mark updates with{" "}
        <C>CALDER_RELAYER_KEYPAIR</C>, which must be an approved relayer.
      </P>
      <Callout title="Perp keeper rewards">
        <C>liquidatePosition</C>, <C>capPosition</C> and <C>autoRenewPosition</C> are permissionless. Calder&apos;s keeper runs them
        every cycle, and anyone else can run them too and earn the on-chain reward, paid to the caller&apos;s USDC account: a 0.5%
        liquidation fee on the position&apos;s size (out of its remaining collateral), and 0.25 USDC per cap close or auto-renewal. See{" "}
        <A href="/docs/perps/manage#keepers">Close and manage</A>.
      </Callout>
    </>
  );
}

export function PythPublisher() {
  return (
    <>
      <P>
        Perp binds need a Pyth price update that is at most 5 seconds old. The publisher fetches the latest signed update for one feed
        from Pyth&apos;s Hermes service and posts it to a Pyth price feed account on Solana.
      </P>

      <H2>Settings</H2>
      <Table
        head={["Variable", "Meaning"]}
        rows={[
          [<C key="1">PYTH_API_KEY</C>, "Your Pyth API key."],
          [<C key="2">CALDER_PYTH_FEED_ID</C>, "The Pyth feed ID, 64 hex characters. The feed must be approved in Calder."],
          [<C key="3">CALDER_PYTH_SHARD</C>, "A shard number from 1 to 65535. It selects the price feed account."],
          [<C key="4">CALDER_PYTH_PAYER_KEYPAIR</C>, "A funded keypair that pays for each post."],
          [<C key="5">CALDER_PYTH_LOOKUP_TABLE</C>, "Optional address lookup table."],
          [<C key="6">CALDER_NETWORK</C>, <><C key="6a">devnet</C> or <C key="6b">mainnet</C>. Testnet isn&apos;t supported.</>],
        ]}
      />

      <H2>Run</H2>
      <Code lang="bash">{`
pnpm --filter @calder/server start:pyth-publisher           # post once
pnpm --filter @calder/server start:pyth-publisher --watch   # keep posting
`}</Code>
      <P>
        Before posting, it checks that the RPC&apos;s genesis hash matches <C>CALDER_NETWORK</C> and that Calder has approved the feed.
        Pass the price feed account for your shard and feed ID to <A href="/docs/perps/prices">pythPriceSource</A>.
      </P>
    </>
  );
}
