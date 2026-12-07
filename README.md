# Calder

Calder is an underwriting layer for Solana perps and prediction apps. Apps keep their own engines, interfaces and users, and send Calder the trades they can't match. Calder decides whether to take each trade, prices it, caps it, and before the trade fills either reserves its payout or checks it against the claim book's tail-risk bound. Every market settles on approved data: Pyth prices, or results relayed from approved prediction venues (initially Polymarket and Kalshi).

Calder underwrites three market types:

- **Perps** on approved Pyth feeds, backed by one shared vault, with longs and shorts netted across apps and each app's backers taking first loss on that app's flow.
- **Event markets** mirrored from approved prediction venues, priced from the venue's depth-averaged bid and ask plus a markup.
- **Binaries** on approved Pyth feeds, priced as digital options from Pyth and a published volatility, with a lag spread for the oracle's delay.

The design specification is [`calder.md`](calder.md).

## Repository layout

| Path | What it holds |
| - | - |
| `contracts/` | The Anchor program `calder`, the demo app program `demo-perps`, the `calder-cpi` crate for app programs, and the program tests |
| `packages/core` | The off-chain copy of the protocol math, bit-identical to the program's `math/` modules |
| `packages/bindings` | TypeScript bindings generated from the program's IDL |
| `packages/sdk` | `@calder/sdk`, for app servers, app frontends, LPs and backers |
| `packages/keeper` | `@calder/keeper`, the permissionless keeper jobs |
| `packages/ui` | Front-end pieces shared by the three apps |
| `server/` | Market listings, signed venue quotes, result reporting, and settlement jobs |
| `indexer/` | Finalized Calder events and indexing checkpoints in MongoDB |
| `apps/` | `web` (landing page, vault and backing), `demo-perps` (program integration) and `demo-predictions` (backend-signer integration) |
| `vectors/` | Test vectors that both the program and `packages/core` must pass |
| `sim/` | Perp and claim scenarios replayed against `packages/core` |
| `docs/`, `scripts/`, `deploy/` | Guides, devnet and binding scripts, and the Docker image for the server |

Dependencies point one way: apps use the SDK and UI, the SDK uses the bindings and core, the server uses the SDK, keeper and core, the keeper uses the bindings and core, and the simulator uses core.

## Conventions

- USDC amounts are integers in base units (1 USDC = 1,000,000). Claim shares use the same 6 decimals, and claim prices and relayed bids and asks are USDC per share at 6 decimals.
- Asset prices are Pyth mantissas in the feed's own exponent.
- Fee rates, spreads and caps are whole basis points. Ratios, rates, odds, volatility and the borrow index are fixed point at 1e18.
- Every rounding favors the vault: what a trader pays rounds up, what a trader receives rounds down, and reserves and locks round up.
- The SDK takes and returns decimal strings in normal units.

`packages/core/src/units.ts` documents the integer algorithms (square root, logarithm, exponential, normal density and distribution function) that the program ports line for line.

## Development

Requirements: Node.js 25.6 or later and pnpm 12.3.4. The contracts also need Rust, the Solana CLI and Anchor.

```sh
pnpm install
pnpm typecheck
pnpm test
```

TypeScript packages run directly on Node's type stripping, so sources use only erasable TypeScript syntax and import each other with `.ts` extensions. Tests use Node's built-in test runner:

```sh
node --test packages/core/test/*.test.ts
```

`packages/core/test/vectors.test.ts` checks every case in `vectors/*.json`, including that each exact value rounds to the figure the specification quotes for it.

Copy `.env.example` to `.env` for local services. The server and indexer start commands read the root `.env` and honor environment variables already set by the shell or deployment. Keep RPC URLs, API keys, database URIs, service settings and signer file paths in the environment. Store Solana keypair JSON files separately in `.keys/` and use their absolute paths in the environment. Both the local `.env` and `.keys/` are gitignored. Keep credential-bearing RPC URLs and the Pyth API key on the server when building a browser app.

## Live venue and trade history

Run `anchor build` from `contracts/` to generate the IDL and TypeScript bindings used by both services. Set `CALDER_RPC_URL` to the Solana RPC for the deployment. `CALDER_IDL_PATH` can override the default `contracts/target/idl/calder.json`.

Inspect a Polymarket market before listing it. This reads the market and its YES order book or verifies its final YES payout.

```sh
pnpm --filter @calder/server inspect:polymarket <market-id>
```

Set `CALDER_REVIEWED_MARKETS_FILE` to an operator-reviewed JSON array. Each entry has the market `id`, the `fingerprint` printed by the inspector, an approved on-chain `category`, a safe trading `closesAt` in Unix seconds, and `tags` shared by correlated markets. Set `assetClass` to `crypto`, `metals`, `fx`, or `equities` when it applies. An empty `tags` array uses the shared `unclassified` group. Review the question, source rules, category, close time, and correlation tags before approving a fingerprint.

Set `CALDER_NETWORK` to `mainnet`, `devnet`, or `testnet` to match the program build. For local validators using the default build, use `mainnet` for the signing domain and challenge duration.

| Command | Role and configuration |
| - | - |
| `pnpm --filter @calder/server start:listing` | Signs `GET /listings/<id>?app=<address>` using `CALDER_LISTING_KEYPAIR`. Listens on local port 8787 by default. |
| `pnpm --filter @calder/server start:relayer` | Signs `GET /quotes/<id>` using `CALDER_RELAYER_KEYPAIR`. Listens on local port 8788 by default. Start a second instance on `CALDER_RELAYER_PORT` with a separate approved key to provide the second signature for the market's first mark. |
| `pnpm --filter @calder/server start:resolver --once` | Checks approved listed markets for final results. `--submit` posts results with `CALDER_RESOLVER_KEYPAIR`. |
| `pnpm --filter @calder/server start:keeper --once` | Finds unchallenged event markets ready to settle. `--submit` sends settlement transactions with `CALDER_KEEPER_KEYPAIR`. |

Keypair variables point to Solana JSON keypair files. Omit `--once` to poll continuously. The listing and relayer endpoints return the signed fields, the signer address, and the message and signature as base64 for building the transaction's Ed25519 instruction. The current adapter supports Polymarket v1 Yes/No markets.

For trade history, set `CALDER_MONGODB_URI` to a MongoDB replica set, optionally set `CALDER_MONGODB_DB` (defaults to `calder`), and set `CALDER_START_SLOT` to the first Solana slot to index. Use an RPC with transaction history back to that slot. The indexer stores exactly represented amounts as strings, and scopes its event IDs and checkpoints by chain genesis hash and program address.

```sh
pnpm --filter @calder/indexer start --once
```

Omit `--once` to keep indexing. To run the MongoDB integration test, set `CALDER_TEST_MONGODB_URI` to a local test replica set.

## Publishing perp prices

Set `PYTH_API_KEY`, `CALDER_PYTH_FEED_ID`, `CALDER_PYTH_SHARD`, and `CALDER_PYTH_PAYER_KEYPAIR` in the root `.env`. Choose a nonzero shard for the approved feed and point the payer setting to a funded Solana keypair file. The server sends the API key to [Pyth's Hermes endpoint](https://docs.pyth.network/api-reference/hermes/latest-price-updates) and posts the signed price using the Pyth receiver.

```sh
pnpm --filter @calder/server start:pyth-publisher
```

Pass the published account address to the SDK's `pythPriceSource` for perp trades. Add `--watch` to keep publishing while testing. Publishing pays Solana transaction fees. The one-shot command checks that the posted update is fresh enough for SDK use. Calder checks freshness again when it executes the trade.

Set `CALDER_PYTH_LOOKUP_TABLE` to an active Solana address lookup table containing the Pyth receiver and feed accounts to help the full verification instructions fit in a single transaction. The builder splits larger updates into multiple transactions when needed.

To exercise a full SDK trade on Devnet, set `CALDER_DEVNET_PERP_TEST_WALLET` to a funded test wallet that is also the app's authorized signer. Set `CALDER_DEVNET_PERP_TEST_MARKET` to the market address, `CALDER_DEVNET_PERP_TEST_PRICE_ACCOUNT` to the publisher output address and `CALDER_DEVNET_PERP_TEST_NONCE` to a fresh integer. The test opens a position with 10 test USDC in collateral (the on-chain minimum), closes it, and checks that the position and escrow accounts are gone. If the test is interrupted, rerun with the same nonce so it can close the existing test position.

```sh
node --env-file=.env --test packages/sdk/test/devnet-perp.test.ts
```
