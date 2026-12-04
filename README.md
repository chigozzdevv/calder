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
| `server/` | The listing service, Calder's hosted keepers and the relayer, as three entry points of one package |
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
