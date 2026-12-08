import { A, C, Callout, Card, Cards, Code, H2, Ol, P, Step, Steps, Table, Ul } from "@/components/docs/ui";

export const PROGRAM_ID = "9aoAZYDb1nEBgymJ96EBze4iRmM6WnKfma2kAPVUS7m1";
export const DEVNET_USDC_MINT = "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU";

export function Overview() {
  return (
    <>
      <P>
        Apps keep their own interface, users and order flow. When they want Calder to take a trade, they authorize it and the trader
        binds it on chain. Calder checks the authorization, reads the market data itself, prices the trade, checks every cap and moves the
        trader&apos;s USDC. If any check fails, the transaction fails and nothing moves.
      </P>

      <H2>Markets</H2>
      <Table
        head={["Market", "Priced from", "Trader holds"]}
        rows={[
          ["Perp", "An approved Pyth feed", "A position with collateral, long or short"],
          ["Event", "The Polymarket bid and ask, signed by an approved relayer", "Yes or no claims that settle on the venue's result"],
          ["Binary", "An approved Pyth feed", "Claims that pay if the price ends above or below a strike at expiry"],
        ]}
      />
      <P>
        Each app lists its own markets, but only on feeds, venues and categories that Calder has approved. See{" "}
        <A href="/docs/apps/markets">List markets</A>. Event markets mirror Polymarket, the only venue implemented today.
      </P>
      <P>
        Binary markets exist on chain only: the SDK doesn&apos;t wrap them and the Calder web app doesn&apos;t list or trade them. Use
        the Anchor client to create and trade them.
      </P>

      <H2>How a trade binds</H2>
      <Ol>
        <li>The trader asks your app for a trade. Your server checks it against your own rules.</li>
        <li>
          Your app authorizes the exact order. A signer app signs it with its Ed25519 key. A program app signs the call with its app
          address through CPI.
        </li>
        <li>
          The trader&apos;s transaction carries the authorization and fresh market data: a Pyth price update account for perps and
          binaries, or a relayer-signed venue update for event markets.
        </li>
        <li>Calder verifies both, prices the trade, checks the caps and opens the position or claim.</li>
      </Ol>

      <H2>Who provides the USDC</H2>
      <Ul>
        <li>
          <strong className="font-medium text-[#e4e4f0]">LPs</strong> deposit USDC into the shared vault and receive vault shares. See{" "}
          <A href="/docs/liquidity/vault">Vault deposits</A>.
        </li>
        <li>
          <strong className="font-medium text-[#e4e4f0]">Backers</strong> deposit USDC behind one app and receive that app&apos;s backing
          tokens. Backing takes losses on the app&apos;s markets before LPs and sets how much risk the app can take. See{" "}
          <A href="/docs/apps/backing">Back your app</A>.
        </li>
      </Ul>

      <H2>Ways to integrate</H2>
      <Table
        head={["Path", "Use it when"]}
        rows={[
          [<C key="sdk">@calder/sdk</C>, "Your backend runs Node.js and can sign with an Anchor wallet. It registers apps, authorizes orders and binds perps and event claims."],
          ["Anchor client", "You need an instruction the SDK doesn't wrap, such as creating markets or vault deposits, or a browser wallet must sign the trade."],
          ["Rust CPI", "Your app is a Solana program and signs each call with its app address."],
        ]}
      />

      <H2>Addresses</H2>
      <Table
        head={["Account", "Address"]}
        rows={[
          ["Calder program", <C key="program">{PROGRAM_ID}</C>],
          ["USDC mint (devnet)", <C key="usdc">{DEVNET_USDC_MINT}</C>],
        ]}
      />
      <P>
        USDC amounts and claim shares are integers with 6 decimals: <C>1_000_000</C> is 1 USDC or one share. Pyth prices keep the
        feed&apos;s own exponent.
      </P>

      <H2>Next</H2>
      <Cards>
        <Card href="/docs/quickstart" title="Quickstart">
          Install the SDK and register your first app.
        </Card>
        <Card href="/docs/perps/open" title="Open a position">
          Authorize and bind a perp trade.
        </Card>
        <Card href="/docs/predictions/buy" title="Buy a claim">
          Bind an event claim with a signed venue update.
        </Card>
        <Card href="/docs/cpi" title="Rust CPI">
          Call Calder from your own program.
        </Card>
      </Cards>
    </>
  );
}

export function Quickstart() {
  return (
    <>
      <P>
        This page registers an app on devnet with the TypeScript SDK. You need Node.js 25.6 or later and a Solana keypair with devnet
        SOL. The SDK runs on your server: it uses <C>node:crypto</C> and signs with the wallet you give it.
      </P>

      <Steps>
        <Step title="Install">
          <P>
            <C>@calder/sdk</C> is not on npm yet. Pack it from the repository and install the tarball in your app.
          </P>
          <Code lang="bash">{`
git clone https://github.com/chigozzdevv/calder.git
cd calder && pnpm install
cd packages/sdk && npm pack   # writes calder-sdk-0.1.0.tgz

cd /path/to/your-app
npm install /path/to/calder/packages/sdk/calder-sdk-0.1.0.tgz @coral-xyz/anchor @solana/web3.js
`}</Code>
        </Step>

        <Step title="Create a client">
          <Code title="calder.ts" lang="ts">{`
import { readFileSync } from "node:fs";
import { Wallet } from "@coral-xyz/anchor";
import { Keypair } from "@solana/web3.js";
import { createCalder } from "@calder/sdk";

export const loadKeypair = (path: string) =>
  Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(path, "utf8"))));

const authority = loadKeypair(process.env.AUTHORITY_KEYPAIR!);

export const calder = await createCalder({
  network: "devnet",
  wallet: new Wallet(authority),
  rpcUrl: process.env.SOLANA_RPC_URL, // optional
});
`}</Code>
          <P>
            <C>network</C> is <C>&quot;devnet&quot;</C>, <C>&quot;testnet&quot;</C> or <C>&quot;mainnet&quot;</C>. It selects the signing
            domain and, without <C>rpcUrl</C>, the public Solana RPC for that cluster. The wallet is the app&apos;s authority and pays for
            every transaction the client sends.
          </P>
        </Step>

        <Step title="Register an app">
          <Code title="register.ts" lang="ts">{`
import { calder, loadKeypair } from "./calder.ts";

const signer = loadKeypair(process.env.APP_SIGNER_KEYPAIR!);

const app = await calder.apps.create({
  name: "My app",
  feeBps: 5,
  publicKey: signer.publicKey,
});

console.log(app.address.toBase58(), app.id, app.signature);
`}</Code>
          <P>
            <C>publicKey</C> is the key that will authorize your users&apos; orders. Keep its secret key on your server and reuse it: the
            program only accepts orders signed by the key registered on chain.
          </P>
        </Step>

        <Step title="Trade">
          <P>
            A new app can take up to 2,000 USDC of risk on Tier 1 perp and binary markets before anyone backs it. List a market, then
            authorize and bind a trade.
          </P>
        </Step>
      </Steps>

      <Callout>
        The SDK sends transactions with its own wallet. To let a browser wallet sign a trade, build the transaction on your server with
        the Anchor client and return it unsigned. See <A href="/docs/perps/open#browser-wallets">Browser wallets</A>.
      </Callout>

      <H2>Next</H2>
      <Cards>
        <Card href="/docs/apps/markets" title="List markets">
          Create perp, binary and event markets.
        </Card>
        <Card href="/docs/apps/backing" title="Back your app">
          Add backing to take more risk.
        </Card>
        <Card href="/docs/perps/open" title="Open a position">
          Authorize and bind a perp trade.
        </Card>
        <Card href="/docs/predictions/buy" title="Buy a claim">
          Bind an event claim.
        </Card>
      </Cards>
    </>
  );
}
