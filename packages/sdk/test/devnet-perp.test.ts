import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { Wallet } from "@coral-xyz/anchor";
import { getAccount } from "@solana/spl-token";
import { Keypair, PublicKey } from "@solana/web3.js";
import { authorizePerp, createCalder, pythPriceSource } from "../src/index.ts";

const keyPath = process.env.CALDER_DEVNET_PERP_TEST_WALLET;

test("opens and closes a perp through the SDK on Devnet", { skip: !keyPath, timeout: 240_000 }, async () => {
  const { CALDER_RPC_URL: rpcUrl, CALDER_RPC_WS_URL: rpcWsUrl, CALDER_DEVNET_PERP_TEST_MARKET: marketId,
    CALDER_DEVNET_PERP_TEST_PRICE_ACCOUNT: priceAccount, CALDER_DEVNET_PERP_TEST_NONCE: nonceInput } = process.env;
  assert.ok(keyPath && rpcUrl && marketId && priceAccount && nonceInput, "Set the Devnet perp test wallet, RPC, market, price account and nonce");
  assert.match(nonceInput, /^\d+$/);
  const nonce = BigInt(nonceInput);
  const trader = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(await readFile(keyPath, "utf8"))));
  const calder = await createCalder({ network: "devnet", wallet: new Wallet(trader), rpcUrl, rpcWsUrl });
  const { program } = calder;
  const { connection } = program.provider;
  assert.equal(await connection.getGenesisHash(), "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG");
  const market = new PublicKey(marketId);
  const marketState = await program.account.perpMarket.fetch(market);
  const feed = await program.account.feed.fetch(marketState.feed);
  const pda = (...seeds: Buffer[]) => PublicKey.findProgramAddressSync(seeds, program.programId)[0];
  const nonceBytes = Buffer.alloc(8);
  nonceBytes.writeBigUInt64LE(nonce);
  const position = pda(Buffer.from("cover"), marketState.app.toBuffer(), trader.publicKey.toBuffer(), nonceBytes);
  const escrow = pda(Buffer.from("escrow"), position.toBuffer());
  const collateral = 1_000_000n;
  const size = 500_000n;
  const source = pythPriceSource(connection, {
    feedId: Uint8Array.from(feed.pythFeedId), exponent: feed.exponent, accounts: [new PublicKey(priceAccount)], attempts: 10,
  });
  async function atFreshPrice<T>(run: () => Promise<T>): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await run();
      } catch (error) {
        if (attempt === 3 || !(error instanceof Error) ||
          !/No fully verified fresh Pyth update|\bStaleOracle\b|"Custom":6005/.test(error.message)) throw error;
      }
    }
  }

  console.log(JSON.stringify({ position: position.toBase58(), escrow: escrow.toBase58() }));
  const existing = await program.account.position.fetchNullable(position);
  if (!existing) {
    const app = await program.account.app.fetch(marketState.app);
    assert.ok(app.authorization.signer?.[0].equals(trader.publicKey), "The test wallet must be the app's authorized signer");
    const result = await atFreshPrice(async () => {
      const { price } = await source();
      const order = { side: "long" as const, size, collateral, price, slippageBps: 100n, autoRenew: false, nonce };
      const quote = await calder.perps.quote(market, order);
      return quote.bind({ priceUpdate: source, approval: async () => authorizePerp("devnet", trader, {
        ...order, owner: trader.publicKey, market, expiresAt: BigInt(Math.floor(Date.now() / 1000) + 28),
      }) });
    });
    assert.ok(result.address.equals(position));
    console.log(JSON.stringify({ openSignature: result.signature }));
  }

  const opened = await calder.positions.get(position);
  assert.ok(opened.account.owner.equals(trader.publicKey) && opened.account.market.equals(market));
  assert.equal(BigInt(opened.account.collateral.toString()), collateral);
  assert.equal(BigInt(opened.account.size.toString()), size);
  assert.equal((await getAccount(connection, escrow, "confirmed")).amount, collateral);
  const closed = await atFreshPrice(() => opened.close({ priceUpdate: source }));
  const [positionAfter, escrowAfter] = await connection.getMultipleAccountsInfo([position, escrow], "confirmed");
  assert.equal(positionAfter, null);
  assert.equal(escrowAfter, null);
  console.log(JSON.stringify({ closeSignature: closed.signature }));
});
