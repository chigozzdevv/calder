# AGENTS.md

Instructions for coding agents working in this repository. See [README.md](README.md) for the product overview.

## Project

Calder is a Solana program that underwrites perps and event (prediction) markets for other apps. One shared USDC vault takes the other side of every trade, and each app's backers take first loss. Perp prices come from Pyth. Event prices come from Polymarket through a relayer whose signature the program verifies.

The live deployment is on devnet: program `9aoAZYDb1nEBgymJ96EBze4iRmM6WnKfma2kAPVUS7m1`, USDC mint `4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU`.

## Layout

| Path | Contents |
| --- | --- |
| `contracts/programs/calder` | Anchor program. Instructions in `src/instructions/`, math in `src/math/`, limits in `src/constants.rs`. |
| `contracts/tests` | Program integration tests (`pnpm test:perps`, `pnpm test:events`). |
| `packages/core` | TypeScript copy of the program's math. Must match the program. |
| `packages/sdk` | `@calder/sdk`. `src/generated/` holds the IDL and its types. |
| `packages/bindings` | Loads the IDL for the server. |
| `vectors` | Test cases both the program and `packages/core` must pass. |
| `client` | Next.js app. API routes in `src/app/api`, server-side transaction building in `src/server`, docs in `src/components/docs`. |
| `server` | Keeper (`src/keeper`), resolver and Polymarket relayer (`src/relayer`), listing signer, Pyth publisher. |
| `indexer` | Writes Calder events to MongoDB. |

## Commands

```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm test                                                        # core, SDK, server, indexer
cargo test --manifest-path contracts/Cargo.toml --test vectors
cd client && pnpm exec tsc --noEmit
```

`pnpm test:perps` and `pnpm test:events` need `anchor build` in `contracts/` first. After changing the program, run `anchor build -- --features devnet` and copy `contracts/target/idl/calder.json` and `contracts/target/types/calder.ts` into `packages/sdk/src/generated/`.

`pnpm --filter @calder/client dev`, the keeper and the resolver are long-running. Ask the user to start them.

## Conventions

- Server and package code runs on Node's TypeScript type stripping. Use relative imports with the `.ts` extension. Inside `client/src`, use the `@/` alias.
- Amounts are integers: USDC in 6-decimal base units, prices as Pyth mantissas at the feed's exponent, rates in basis points. Use `bigint` (or `BN` at the Anchor boundary), never floating point, for anything the program checks.
- When you change math in the program, change `packages/core` and `vectors/` with it.
- Transactions are built on the server (`client/src/server/tx-builder.ts`) and signed by the user's wallet. Keep wallet and transaction logic out of React components.
- Commit messages use a type prefix: `feat:`, `fix:`, `docs:`, `chore:`. Write the subject in plain lowercase English. Do not add co-author trailers.

## Rules that protect funds

- A trade fills only after Calder reserves the USDC to pay its maximum payout.
- Perp instructions take a Pyth price no older than the feed's limit. Event trades take a relayer-signed venue quote checked with an Ed25519 instruction in the same transaction.
- Losses hit an app's backing before its fee reserve, and the fee reserve before LPs.
- Keeper instructions (`liquidatePosition`, `capPosition`, `autoRenewPosition`, settlement, withdrawals) are permissionless. The program decides whether they trigger; never move that check off-chain.
- Program upgrades and admin changes go through the on-chain timelock (`queue_change`, then `execute_*`).

## Secrets and devnet

- `.env` and `.keys/` hold the RPC URL, API keys and keypairs. Never print, commit or copy their contents.
- Test against devnet with the RPC in `.env`. Do not use localnet or the public devnet endpoint.
- Scripts run with `--submit` send real devnet transactions. Ask before running anything that deploys, upgrades, funds accounts or changes program settings.
- Do not invent addresses, transaction signatures or numbers. Read them from the chain or the code.
