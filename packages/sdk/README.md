# Calder SDK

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
