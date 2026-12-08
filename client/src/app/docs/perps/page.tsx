import { DocsCode, DocsNext, DocsNotice, DocsPage, DocsSection, DocsInlineCode } from "@/components/docs/docs-components";

export default function PerpsPage() {
  return (
    <DocsPage
      title="Perp integration"
      description="Prepare and authorize a perp open on your server, then let the connected Solana wallet sign the Calder transaction."
    >
      <DocsNotice>
        The high-level SDK imports Node’s <DocsInlineCode>node:crypto</DocsInlineCode> and <DocsInlineCode>quote.bind()</DocsInlineCode> submits through its configured Anchor wallet. Use it in Node.js. For a browser wallet, follow the server-prepare, wallet-sign, submit flow below; Calder’s web app implements this pattern in <DocsInlineCode>client/src/server/tx-builder.ts</DocsInlineCode>.
      </DocsNotice>

      <DocsSection id="requirements" title="Before you start">
        <p>You need a registered signer app, an app-owned Ed25519 key kept on the server, a perp market for an approved Pyth feed, and a user wallet with SOL for fees plus a USDC token account with enough funds for collateral and fees. Market creation is an Anchor instruction; see App and market setup.</p>
      </DocsSection>

      <DocsSection id="authorize" title="1. Authorize the exact order on the server">
        <p>Validate the user and order in your app, then ask the registered app signer to approve the same fields the on-chain instruction will receive. Use a unique nonce for each order and a short expiry.</p>
        <DocsCode>{`const approval = await app.authorizePerp({
  owner,
  market,
  side,
  size,
  collateral,
  price,
  autoRenew,
  nonce,
  expiresAt: () => BigInt(Math.floor(Date.now() / 1000) + 20),
}, appSigner);
// Return approval to your transaction builder; never return appSigner.`}</DocsCode>
        <p>The signature binds the owner, market, side, size, collateral, Pyth-mantissa price, auto-renew setting, nonce, and expiry. It does not bind <DocsInlineCode>slippageBps</DocsInlineCode>; the on-chain instruction still checks that limit, so set and validate the allowed value in your transaction builder. The chain rejects expired approvals. Do not let a caller change any signed field after authorization.</p>
      </DocsSection>

      <DocsSection id="prepare" title="2. Build the unsigned transaction on the server">
        <p>Use the generated Anchor client to create <DocsInlineCode>bindPosition</DocsInlineCode>. Add an Ed25519 verification instruction for the app approval and supply a fresh, fully verified <DocsInlineCode>PriceUpdateV2</DocsInlineCode> account for the market feed. The SDK helper <DocsInlineCode>pythPriceSource</DocsInlineCode> can select that account in a Node runtime. Its order <DocsInlineCode>price</DocsInlineCode> is a Pyth mantissa in the feed’s exponent; apply your app’s pricing and slippage policy before authorizing it. Calder’s web app computes a quote from oracle price, confidence, and market skew in <DocsInlineCode>client/src/server/tx-builder.ts</DocsInlineCode>.</p>
        <DocsCode>{`const appApprovalIx = Ed25519Program.createInstructionWithPublicKey({
  publicKey: appSigner.publicKey.toBytes(),
  message: Buffer.from(approval.message, "base64"),
  signature: Buffer.from(approval.signature, "base64"),
});

const tx = await program.methods
  .bindPosition(orderAsAnchorValues, {
    autoRenew: order.autoRenew,
    expiresAt: new BN(approval.expiresAt),
  })
  .accountsStrict({
    owner, appAddress: null, protocol, app, backing, market, feed,
    vault, sharedReserve, usdcMint, position, escrow, fill,
    ownerUsdc, vaultTokens, priceUpdate, instructions,
    tokenProgram, systemProgram,
  })
  .preInstructions([appApprovalIx])
  .transaction();

tx.feePayer = owner;
const latest = await connection.getLatestBlockhash("confirmed");
tx.recentBlockhash = latest.blockhash;
return {
  transactionBase64: tx.serialize({
    requireAllSignatures: false,
    verifySignatures: false,
  }).toString("base64"),
  lastValidBlockHeight: latest.lastValidBlockHeight,
};`}</DocsCode>
        <p><DocsInlineCode>orderAsAnchorValues</DocsInlineCode> uses Anchor enum and integer encodings for <DocsInlineCode>PerpOrder</DocsInlineCode>. It is an app-owned conversion from the values you authorized. Derive <DocsInlineCode>protocol</DocsInlineCode>, <DocsInlineCode>backing</DocsInlineCode>, <DocsInlineCode>position</DocsInlineCode>, <DocsInlineCode>escrow</DocsInlineCode>, and <DocsInlineCode>fill</DocsInlineCode> from the seeds and current account state in the generated IDL/source. The SDK’s <DocsInlineCode>perps.quote().bind()</DocsInlineCode> assembles these same accounts but signs and submits immediately through its configured wallet.</p>
        <p>The user’s USDC associated token account must exist before binding. If your transaction builder creates it idempotently, include that instruction before the Calder instruction.</p>
      </DocsSection>

      <DocsSection id="wallet" title="3. Let the user sign and submit">
        <p>Return the unsigned base64 transaction to the browser. Have the connected wallet sign it, then submit the signed bytes through your RPC or your own broadcast endpoint. Calder’s web app uses <DocsInlineCode>/api/trade/perp/prepare</DocsInlineCode> and <DocsInlineCode>/api/tx/submit</DocsInlineCode>; these are app-specific routes, not Calder-hosted integration endpoints.</p>
        <DocsCode>{`const prepared = await fetch(YOUR_PREPARE_ENDPOINT, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(orderRequest),
});
if (!prepared.ok) throw new Error("Could not prepare perp transaction");

const { transactionBase64, lastValidBlockHeight } = await prepared.json();
const transactionBytes = Uint8Array.from(
  atob(transactionBase64),
  (character) => character.charCodeAt(0),
);
const tx = Transaction.from(transactionBytes);
const signedTx = await walletProvider.signTransaction(tx);
const signature = await connection.sendRawTransaction(
  signedTx.serialize(),
);
await connection.confirmTransaction({
  signature,
  blockhash: tx.recentBlockhash!,
  lastValidBlockHeight,
}, "confirmed");`}</DocsCode>
        <p>Use the returned blockhash validity when confirming. If submission is uncertain, check the signature status before preparing a replacement order; the original transaction may already have landed.</p>
      </DocsSection>

      <DocsSection id="node-sdk" title="Node.js direct-submit option">
        <p>If your Node process has the Anchor-compatible wallet that should sign and submit the user transaction, the high-level helper performs the bind and submission directly. It does not return an unsigned transaction.</p>
        <DocsCode>{`const quote = await calder.perps.quote(market, order);
const result = await quote.bind({
  approval: async () => app.authorizePerp({
    owner, market, ...order,
    expiresAt: () => BigInt(Math.floor(Date.now() / 1000) + 20),
  }, appSigner),
  priceUpdate,
});`}</DocsCode>
        <p>Here <DocsInlineCode>calder</DocsInlineCode> is created with that signing wallet. Use the server-prepare handoff above when a browser wallet must sign without exposing its key to your server.</p>
      </DocsSection>

      <DocsSection id="close" title="4. Close a position">
        <p>For a direct user close, build Anchor’s generated <DocsInlineCode>closePosition</DocsInlineCode> instruction with the position owner as <DocsInlineCode>closer</DocsInlineCode> and payer, include a fresh Pyth update, then send the transaction through the same wallet handoff. The high-level <DocsInlineCode>positions.get(address).close()</DocsInlineCode> helper submits directly from its configured Anchor wallet. Omit the size for a full close or pass a size for a partial close.</p>
      </DocsSection>

      <DocsSection id="oracle" title="Oracle checks and errors">
        <ul className="list-disc space-y-1.5 pl-5 marker:text-[#EA6A32]">
          <li><DocsInlineCode>pythPriceSource</DocsInlineCode> accepts 1–99 candidate accounts and verifies Pyth receiver ownership, <DocsInlineCode>PriceUpdateV2</DocsInlineCode> format, feed ID, exponent, full verification, positive price, and freshness. Default maximum age is 5 seconds, matching Calder’s on-chain limit; its option accepts 0–5 seconds.</li>
          <li>Pass a callback rather than a fixed key when using the Node SDK helper, so stale oracle failures can be retried with a fresh selection.</li>
          <li><DocsInlineCode>PythPriceUnavailableError</DocsInlineCode> means no acceptable update was found. <DocsInlineCode>TransactionUnconfirmedError</DocsInlineCode> carries the signature; check it before retrying.</li>
        </ul>
      </DocsSection>

      <DocsSection id="next" title="Related guides">
        <div className="grid gap-3 sm:grid-cols-2">
          <DocsNext href="/docs/market-setup" label="App and market setup" detail="Register the app and create the market through Anchor." />
          <DocsNext href="/docs/reference" label="SDK reference" detail="Units, exported methods, addresses, and limitations." />
        </div>
      </DocsSection>
    </DocsPage>
  );
}
