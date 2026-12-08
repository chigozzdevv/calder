# Calder SDK

Install the SDK and Anchor wallet library in a Node.js 25.6+ project:

```sh
npm install @calder/sdk @coral-xyz/anchor
```

Create a client with an Anchor-compatible wallet and the RPC for the deployed network.

```ts
import { createCalder } from "@calder/sdk";

const calder = await createCalder({ network: "devnet", wallet, rpcUrl });
const app = await calder.apps.create({ name: "My app", feeBps: 5, publicKey });
const claim = await calder.claims.get(claimAddress);
await claim.redeem();
```

`apps.create` returns the new app address, ID, and transaction signature. `claims.get` loads an existing claim and `redeem` sends a transaction signed by its owner. The owner's associated USDC account must exist.

The server-side `authorizeClaim` function signs a claim order using the application's signer keypair. Amounts passed to this function are unsigned integers in base units. The signature covers the owner, market, outcome, shares, maximum cost, nonce, expiry, and network.

```ts
import { authorizeClaim } from "@calder/sdk";

const approval = authorizeClaim("devnet", signer, {
  owner, market, outcome: "yes", shares: 20_000n,
  maxCost: 10_000n, nonce: 0n, expiresAt,
});
```

Keep `signer` on the app server and validate the order before signing. The caller includes the resulting Ed25519 verification instruction in the trade transaction.

Use the app object to check the on-chain signer and market before issuing an event authorization.

```ts
const app = await calder.apps.get(appAddress);
const approval = await app.authorize({
  owner, market, outcome: "yes", shares: 20_000n,
  maxCost: 10_000n, nonce: 0n, expiresAt,
}, signer);
```

The app backend must validate its users and order policy before authorizing. The local demo authorization service uses `POST /authorize` on port 8790. Configure `CALDER_NETWORK`, `CALDER_RPC_URL`, `CALDER_DEMO_APP`, `CALDER_DEMO_SIGNER_KEYPAIR`, and `CALDER_REVIEWED_MARKETS_FILE` before running `pnpm --filter @calder/server start:demo-authorization`.

For an event purchase, the caller obtains an app approval and a fresh signed venue update from the relayer. The order amounts are base units. The SDK checks that both signatures cover the transaction and constructs the corresponding Solana instructions.

```ts
const quote = await calder.events.quote(market, {
  outcome: "yes", shares: 20_000n, maxCost: 10_000n, nonce: 0n,
});
const { address, signature } = await quote.bind({ approval, venueUpdate });
```

`events.quote` prepares an order with the supplied maximum cost. Price preview and automatic relayer fetching are still to be added. The on-chain program calculates the actual trade price and checks the maximum cost.

Position owners can close an existing perp with a fresh Pyth price-update account. The optional limit price uses the Pyth feed's native exponent and an optional size uses USDC base units.

```ts
const position = await calder.positions.get(positionAddress);
const { signature } = await position.close({ priceUpdate, limitPrice });
```

For a perp open, the app server signs the owner's order and the trader binds it with a fresh Pyth update. The caller supplies the oracle price in the feed's native precision and the position amounts in USDC base units.

```ts
const order = {
  side: "long", size: 500_000n, collateral: 10_000_000n,
  price, slippageBps: 100n, autoRenew: false, nonce: 0n,
};
const quote = await calder.perps.quote(market, order);
const { address, signature } = await quote.bind({
  approval: () => app.authorizePerp({ ...order, owner, market, expiresAt: () => BigInt(Math.floor(Date.now() / 1000) + 30) }, signer),
  priceUpdate,
});
```

Both `quote` methods currently prepare the supplied order. The caller obtains the Pyth update and price or the signed venue update. The program verifies the update and calculates the execution price.

`pythPriceSource` reads candidate Pyth receiver accounts alongside the Solana Clock, checks the receiver, feed ID, exponent, full verification and freshness, and selects the newest usable update. It reuses a recent blockhash across reads and requires a price snapshot from at least the blockhash's slot. The default age limit is five seconds, matching Calder's on-chain limit. When the price expires before execution, pass a callback so the SDK can fetch a newer update and retry.

```ts
import { pythPriceSource } from "@calder/sdk";

const source = pythPriceSource(connection, {
  feedId, exponent: -8, accounts: pythPriceAccounts,
});
await position.close({ priceUpdate: source });
```

A price can still expire before the transaction lands, and a price can fail the program's confidence or monotonicity checks. The caller can retry a confirmed stale-price failure with a new update. If a transaction's outcome is unknown, `TransactionUnconfirmedError` exposes its original signature. Check its on-chain status before creating another transaction.

To minimize the time between authorization, the signed venue update, and transaction submission, pass functions for `approval` and `venueUpdate`. The SDK resolves these after preparing the market and risk accounts.

```ts
await quote.bind({
  approval: () => requestApproval(order),
  venueUpdate: () => fetchVenueUpdate(marketId),
});
```

The demo service sets its short authorization expiry after its on-chain checks complete. A retry after a confirmed expiry must request a fresh authorization and venue update. Transaction status can be ambiguous after an RPC failure, so an unconfirmed signature must be checked before preparing a new transaction.
