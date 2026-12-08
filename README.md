# Calder

Calder is an underwriting layer for Solana perps and prediction apps. An app lists markets on Calder and approves its users' trades. Calder prices each trade, checks it against the vault's limits and sets aside USDC to cover it before it fills. One shared USDC vault takes the other side, and each app's backers take the first loss on that app's trades.

Calder runs on Solana devnet. Event markets mirror Polymarket.

- **Web app:** https://calder-markets.web.app
- **Developer docs:** https://calder-markets.web.app/docs
- **API:** https://calder.termbook.xyz

The web app trades perps and event claims and handles vault and backing deposits. Use a Solana browser wallet such as Phantom, Solflare or Backpack on devnet, with SOL from [faucet.solana.com](https://faucet.solana.com) and USDC from [faucet.circle.com](https://faucet.circle.com).

## How it works

1. **Vault.** LPs deposit USDC into one shared vault and receive vault shares. Withdrawals are queued and paid after a wait.
2. **Apps and backing.** An app registers with a fee and a signer key, then creates markets. Backers deposit USDC behind one app. A loss on that app's markets is paid from its backing first, then from its fee reserve, then by LPs.
3. **Perps.** Prices come from Pyth. Each position reserves its largest possible payout when it opens: the market sets a maximum move, and the position is closed when the price reaches that cap. Longs and shorts on the same feed are netted across apps. A skew spread prices the imbalance, and open positions pay a borrow fee. With auto-renew on, a position is renewed at the current price once it has moved 80% of the way to its cap.
4. **Event markets.** Each market mirrors a Polymarket market. A relayer signs the venue's bid and ask, averaged over 500 USDC of depth, and the program checks that signature in the trade transaction. Claims are bought at the venue's ask (one minus the bid for NO) plus a markup and an exposure spread, and sold back at the other side less the exposure spread. The vault locks USDC against a statistical bound on what all open claims could pay.
5. **Results.** A bonded resolver posts the venue's final result. Anyone can dispute it during the dispute window by posting a bond, and a resolution council decides disputes. After the window, the market settles and claim holders redeem.
6. **Keeper.** `server/src/keeper` settles event markets after the dispute window, completes queued LP and backing withdrawals, re-marks event prices from Polymarket, and liquidates, caps and auto-renews perp positions.

The program also supports binary markets on Pyth prices. The web app does not list them.

## Repository layout

```text
calder/
├── contracts/        Anchor program `calder` and its tests
├── packages/
│   ├── core/         Off-chain copy of the program's math
│   ├── bindings/     Program types and IDL loader
│   └── sdk/          @calder/sdk: register apps, sign approvals, trade perps and event claims
├── client/           Next.js web app, its API routes (src/app/api) and the developer docs
├── server/           Keeper, Polymarket relayer and resolver, listing signer, Pyth price publisher
├── indexer/          Writes finalized Calder events to MongoDB
├── vectors/          Test cases that both the program and packages/core must pass
├── compose.yaml      API, keeper and resolver services
├── Dockerfile        Image for all three services
└── firebase.json     Firebase Hosting for the static web app
```

## Run locally

Requires Node.js 25.6 or later and pnpm 12.3.4. Building the program also needs Rust, the Solana CLI and Anchor 0.31.1.

```sh
pnpm install
pnpm --filter @calder/sdk build
cp .env.example .env
pnpm --filter @calder/client dev   # http://127.0.0.1:3000
```

The web app and its API routes run in one Next.js server that reads the root `.env`. `CALDER_NETWORK` and `CALDER_RPC_URL` point it at devnet. Preparing trades also needs `PYTH_API_KEY` and Solana keypair files for the Pyth payer, the relayer and the two app signers (`CALDER_PYTH_PAYER_KEYPAIR`, `CALDER_RELAYER_KEYPAIR`, `CALDER_PERPS_SIGNER_KEYPAIR`, `CALDER_PREDICTION_SIGNER_KEYPAIR`). Keep keypair files in `.keys/`, which Git ignores.

Other services:

| Command | What it does |
| --- | --- |
| `pnpm --filter @calder/server start:keeper` | Runs the keeper jobs in a loop. Add `--submit` to send transactions and `--once` for a single pass. |
| `pnpm --filter @calder/server start:resolver` | Posts final Polymarket results on-chain with `--submit`. |
| `pnpm --filter @calder/server start:relayer` | Serves signed Polymarket quotes at `GET /quotes/<id>` on port 8788. |
| `pnpm --filter @calder/server start:listing` | Serves signed listing approvals at `GET /listings/<id>?app=<address>` on port 8787. |
| `pnpm --filter @calder/server start:pyth-publisher` | Posts a signed Pyth price on-chain. Add `--watch` to keep posting. |
| `pnpm --filter @calder/server inspect:polymarket <id>` | Prints a Polymarket market, its order book or final result, and its review fingerprint. |
| `pnpm --filter @calder/indexer start` | Indexes finalized Calder events into MongoDB from `CALDER_START_SLOT`. |

Tests:

```sh
pnpm typecheck
pnpm test                                                        # core, SDK, server and indexer
cargo test --manifest-path contracts/Cargo.toml --test vectors   # program math against vectors/
```

`pnpm test:perps` and `pnpm test:events` run the program's integration tests. They need `anchor build` in `contracts/` first and start their own `solana-test-validator`.

## Deploy

**Web app.** A static Next.js export on Firebase Hosting. It calls the API at `NEXT_PUBLIC_CALDER_API_URL`.

```sh
cd client && NEXT_PUBLIC_CALDER_API_URL=https://calder.termbook.xyz pnpm build:web   # writes client/.next-export
cd .. && npx firebase-tools deploy --only hosting --project calder-markets
```

**API and keeper.** `compose.yaml` runs three services from the same image:

- `web`: the full Next.js server, pages and `/api` routes, with CORS open on `/api`.
- `keeper`: `server/src/keeper/index.ts --submit`, every 30 seconds.
- `resolver`: `server/src/relayer/resolve.ts --submit`, every 5 minutes, posts Polymarket final results for the markets in `server/reviewed-markets.devnet.json` (mounted read-only) once they pass their close time.

All three read `.env` and mount `.keys/` read-only. `web` publishes no ports. It joins the `calder-edge` Docker network as `calder-web` for a reverse proxy.

```sh
docker compose build
docker compose up -d
```

## Devnet

| Item | Value |
| --- | --- |
| Program | [`9aoAZYDb1nEBgymJ96EBze4iRmM6WnKfma2kAPVUS7m1`](https://explorer.solana.com/address/9aoAZYDb1nEBgymJ96EBze4iRmM6WnKfma2kAPVUS7m1?cluster=devnet) |
| USDC mint | [`4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU`](https://explorer.solana.com/address/4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU?cluster=devnet) (6 decimals) |
| LP withdrawal wait | 5 minutes |
| Backing withdrawal wait | 30 minutes |
| Dispute window | 30 minutes |

The devnet program is built with `anchor build -- --features devnet`, which sets the devnet USDC mint, signing domain and waiting periods.
