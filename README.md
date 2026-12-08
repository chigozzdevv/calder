# Calder

**Shared underwriting for Solana perps and prediction markets.**

Apps list markets on Calder and approve their users' trades. Calder prices each trade, checks it against risk limits and reserves the USDC to pay it before it fills. One shared USDC vault takes the other side, and each app's backers take the first loss on that app's markets.

Live on Solana devnet.

[Web app](https://calder-markets.web.app) · [Developer docs](https://calder-markets.web.app/docs) · [Program on Solana Explorer](https://explorer.solana.com/address/9aoAZYDb1nEBgymJ96EBze4iRmM6WnKfma2kAPVUS7m1?cluster=devnet) · [Agent guide](AGENTS.md)

## How it works

- **Vault.** LPs deposit USDC into one shared vault. Withdrawals are queued and paid by the keeper after a wait.
- **Apps and backing.** An app registers a signer key and creates markets. Backers deposit USDC behind one app and absorb its losses before the vault does.
- **Perps.** Priced from Pyth. Each position reserves its maximum payout when it opens and closes at a cap price. Opposite positions on the same feed net out across apps.
- **Event markets.** Each mirrors a Polymarket market. A relayer signs the venue's bid and ask, and the program verifies that signature in the trade transaction.
- **Results.** A bonded resolver posts the Polymarket result, anyone can dispute it during a window, and holders redeem after settlement.
- **Keeper.** Settles event markets, pays queued withdrawals, re-marks event prices, and liquidates, cap-closes and auto-renews perps.

## Deployment

| | Devnet |
| --- | --- |
| Program | [`9aoAZYDb1nEBgymJ96EBze4iRmM6WnKfma2kAPVUS7m1`](https://explorer.solana.com/address/9aoAZYDb1nEBgymJ96EBze4iRmM6WnKfma2kAPVUS7m1?cluster=devnet) |
| Upgrade authority | [`6zQKxNnWbVajRUqbVpRiTiNtrHBhigJeVzFR2S7iwkGz`](https://explorer.solana.com/address/6zQKxNnWbVajRUqbVpRiTiNtrHBhigJeVzFR2S7iwkGz?cluster=devnet), the program's protocol account. Upgrades pass a 10-minute on-chain timelock. |
| Vault | [`86b13Njox3vv4vX5pNFCD4EEdc7oYLhRBak2SrXGRA1P`](https://explorer.solana.com/address/86b13Njox3vv4vX5pNFCD4EEdc7oYLhRBak2SrXGRA1P?cluster=devnet) |
| USDC mint | [`4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU`](https://explorer.solana.com/address/4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU?cluster=devnet) |
| Web app | https://calder-markets.web.app (Firebase Hosting) |
| API, keeper, resolver | https://calder.termbook.xyz (Docker Compose) |

## Transactions

One devnet transaction for each flow.

| Flow | Transaction |
| --- | --- |
| LP deposit | [`316BRB…kiGE`](https://explorer.solana.com/tx/316BRBMVf1moeQPTkeaCXD9PN8HeHW8VdnJKV7VYbbLjdRqxPbzKuRWfJCwWdZxo9AdaGQxAW6ct79TMpkAMkiGE?cluster=devnet) |
| Withdrawal request | [`4XvmtA…kXG6`](https://explorer.solana.com/tx/4XvmtAcaNqaDs2gGp9EnGQFB4VauctExfqX9xyk7aw1wfZvb2GzALoN3AZTsj8onPDzBdqb9qEEGyQ34JmcekXG6?cluster=devnet) |
| Withdrawals paid | [`4JT27D…mJEL`](https://explorer.solana.com/tx/4JT27DRqphgaqvGoCvxT5purn9BzqhHfNK1gKtg597ra6TBCyHV7MoeF89beyR9NgVa646M1vrehqK1G7eCjmJEL?cluster=devnet) |
| App backing deposit | [`46EkLA…Ynt9`](https://explorer.solana.com/tx/46EkLAa4GhnigpLrnYd8UKhKS1WRjjReU4SmubQHRfoZYBEAgMmcx3pvnwjYw5RGcarHWopWUzYgbosXSyThYnt9?cluster=devnet) |
| Open perp | [`2TcTNz…pktx`](https://explorer.solana.com/tx/2TcTNzyzYeeJQA1ScwYDu6ArxemE97qKQtatnB8t3rd1t8c39vzYJm9Nv9Q9onzhy5qqmxPno8TzuM3oK1sTpktx?cluster=devnet) |
| Add or remove margin | [`4LP9xP…6mhU`](https://explorer.solana.com/tx/4LP9xPXCCRATRmW43eLaE5WrXGhAeeWhu5pMMeH6wtAHfPceBSR7BVYvTGrGY9bZLDAmQfids5f6iKKfJ37K6mhU?cluster=devnet) |
| Close perp | [`5bzvNp…EitB`](https://explorer.solana.com/tx/5bzvNpxDydSA9GQ5aug5qSjVmVgtEBmhpUzhmbyGHqM2HjN6ERbM9Pci3ZmBjF3Mdn8reE9TjfKtKKBREDq3EitB?cluster=devnet) |
| List event market | [`1m21Sv…k4Yq`](https://explorer.solana.com/tx/1m21SvRXdBWW97aJNnaJ4r9UkVVmpJQh26s7QvHwc4NfcSsZTyuQUr2Ks2ipHoWK6N4M1naowEchuMKF8A6k4Yq?cluster=devnet) |
| Buy event claim | [`efjDjQ…7HjB`](https://explorer.solana.com/tx/efjDjQEubUKGrFeUwFRwwBq3aANDQbubLsspjGPpv5NvfKtyynsTsCAqXUvJCfxbijpTiBj67n38Nm48gzQ7HjB?cluster=devnet) |
| Sell event claim | [`3z8khi…3fFp`](https://explorer.solana.com/tx/3z8khi275dBT1xF1DpckwwcnfMuQyCqsQSfhAPbQkZ9wSm1oeJddAK89fvi1t6SU4ZpBC8cEgSkd8XtjT9U33fFp?cluster=devnet) |
| Event price mark | [`4Pu6dB…VXuh`](https://explorer.solana.com/tx/4Pu6dBqAgt9dBwocU6aAKeoX8kwuEmhqAarNiEqvMVyn2jZvEYcFzbu9Ma31J6gDrD5ispzTiVUrGdSYVtYfVXuh?cluster=devnet) |
| Result posted | [`5dp7JJ…D7ad`](https://explorer.solana.com/tx/5dp7JJu2nZFmd3TZ1a42kek1HnphPYMdZ9xzUpSxL7vGZ1xzPDTUHGhbjKzmcD1FVNRf4BXjm3YCtL1i3aSWD7ad?cluster=devnet) |
| Market settled | [`5YZczq…WPvk`](https://explorer.solana.com/tx/5YZczqsJCwUqxDmFYxWosiHFd8uTkqDkHM41cF8aa2hH7GjqVtZkWvFkqbfpTuVZ8ktpohikr8F1wwCX3WeFWPvk?cluster=devnet) |
| Claim redeemed | [`4yJvdf…CWc9`](https://explorer.solana.com/tx/4yJvdfwvHMXs4V2SkYVEh5KHgiGTEezxrMtpbvC4ovvK8cxFZ8uGViNTSXJ8bU2vPwn9RFn78kTdNQJzeBn3CWc9?cluster=devnet) |
| Program upgrade through the timelock | [`2KMgyk…4X4g`](https://explorer.solana.com/tx/2KMgykjUePRBsk1q7EFRj3fdyvrvGmdwEuoLpyJ3ULgMawtn36gmb48TaTvCnFieVPL7MsDS1XWVLeA49sDy4X4g?cluster=devnet) |

## Repository layout

```text
calder/
├── contracts/      Anchor program and its integration tests
├── packages/
│   ├── core/       Off-chain copy of the program's math
│   ├── bindings/   Program types and IDL loader
│   └── sdk/        TypeScript SDK for apps (@calder/sdk)
├── client/         Next.js web app, API routes and developer docs
├── server/         Keeper, resolver, Polymarket relayer, listing signer
├── indexer/        Indexes Calder events into MongoDB
└── vectors/        Shared test cases for the program and packages/core
```

## Run locally

Requires Node.js 25.6+ and pnpm 12.3.4. Building the program also needs Rust, the Solana CLI and Anchor 0.31.1.

```sh
pnpm install
pnpm --filter @calder/sdk build
cp .env.example .env        # set CALDER_RPC_URL, PYTH_API_KEY and keypair paths
pnpm --filter @calder/client dev
```

The app runs at http://127.0.0.1:3000. Keypair files go in `.keys/`, which Git ignores. Run the keeper or resolver with `pnpm --filter @calder/server start:keeper` or `start:resolver`, adding `--submit` to send transactions.

## Deploy

```sh
# Program (devnet build)
cd contracts && anchor build -- --features devnet

# API, keeper and resolver (reads .env, mounts .keys/ read-only)
docker compose build && docker compose up -d

# Web app
cd client && NEXT_PUBLIC_CALDER_API_URL=https://calder.termbook.xyz pnpm build:web
npx firebase-tools deploy --only hosting --project calder-markets
```

Program upgrades are queued with `queue_change` and applied with `execute_upgrade` after the timelock.

## Testing

```sh
pnpm typecheck
pnpm test                                                        # core, SDK, server, indexer
cargo test --manifest-path contracts/Cargo.toml --test vectors   # program math against vectors/
pnpm test:perps && pnpm test:events                              # program integration tests, after anchor build
```

## Limitations

- Devnet only. The program has not been audited.
- Polymarket is the only event venue.
- Binary markets on Pyth prices exist in the program, but the web app doesn't list them.
- `@calder/sdk` is not on npm yet. Build it from `packages/sdk`, or run `npm pack` there and install the tarball.
