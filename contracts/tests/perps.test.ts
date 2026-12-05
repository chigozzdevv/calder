import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { AnchorProvider, BN, BorshAccountsCoder, EventParser, Program, Wallet } from "@coral-xyz/anchor";
import type { IdlEvents } from "@coral-xyz/anchor";
import {
  createAssociatedTokenAccountInstruction,
  createMintToInstruction,
  getAccount,
  getAssociatedTokenAddressSync,
  MintLayout,
  MINT_SIZE,
  TOKEN_PROGRAM_ID,
} from "@solana/spl-token";
import { Ed25519Program, Keypair, PublicKey, SystemProgram, SYSVAR_INSTRUCTIONS_PUBKEY, Transaction } from "@solana/web3.js";
import { pnl, reserveOf, tradingFee } from "../../packages/core/src/index.ts";
import type { Calder } from "../target/types/calder.ts";
import { startValidator, validatorTime } from "./fixtures/localnet.ts";
import type { GenesisAccount } from "./fixtures/localnet.ts";

const USDC_MINT = new PublicKey("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");
const PYTH_RECEIVER = new PublicKey("rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ");
const UPGRADEABLE_LOADER = new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111");
const SOL_USD_FEED = Buffer.from("ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d", "hex");
const USDC = 1_000_000n;
const OPEN_PRICE = 100_00000000n;
const CLOSE_PRICE = 110_00000000n;
const SIZE = 1_000n * USDC;
const COLLATERAL = 200n * USDC;
const LIQUIDITY = 100_000n * USDC;
const BACKING = 5_000n * USDC;
const TRADER_FUNDS = 1_000n * USDC;
const MAX_MOVE_BPS = 2_000n;
const CALDER_FEE_BPS = 6n;
const APP_FEE_BPS = 2n;

const bn = (value: bigint) => new BN(value.toString());
const amount = (value: BN) => BigInt(value.toString());
const hash = (value: string | Buffer) => createHash("sha256").update(value).digest();

function u64(value: bigint): Buffer {
  const buffer = Buffer.alloc(8);
  buffer.writeBigUInt64LE(value);
  return buffer;
}

function priceAddress(price: bigint, timestamp: bigint): PublicKey {
  return new PublicKey(hash(`calder-local-sol-usd/${price}/${timestamp}`));
}

function priceAccount(authority: PublicKey, price: bigint, timestamp: bigint): GenesisAccount {
  const exponent = Buffer.alloc(4);
  exponent.writeInt32LE(-8);
  return {
    address: priceAddress(price, timestamp),
    owner: PYTH_RECEIVER,
    data: Buffer.concat([
      hash("account:PriceUpdateV2").subarray(0, 8), authority.toBuffer(), Buffer.from([1]), SOL_USD_FEED,
      u64(price), u64(0n), exponent, u64(timestamp), u64(timestamp - 1n), u64(price), u64(0n), u64(0n),
    ]),
  };
}

function usdcAccount(authority: PublicKey): GenesisAccount {
  const data = Buffer.alloc(MINT_SIZE);
  MintLayout.encode({
    mintAuthorityOption: 1,
    mintAuthority: authority,
    supply: 0n,
    decimals: 6,
    isInitialized: true,
    freezeAuthorityOption: 0,
    freezeAuthority: PublicKey.default,
  }, data);
  return { address: USDC_MINT, owner: TOKEN_PROGRAM_ID, data };
}

test("opens and settles a profitable SOL/USD long on a local validator", { timeout: 120_000 }, async (t) => {
  const idl = JSON.parse(await readFile(new URL("../target/idl/calder.json", import.meta.url), "utf8")) as Calder;
  const programId = new PublicKey(idl.address);
  const admin = Keypair.generate();
  const trader = Keypair.generate();
  const appSigner = Keypair.generate();
  const pda = (seed: string, ...rest: Buffer[]) => PublicKey.findProgramAddressSync([Buffer.from(seed), ...rest], programId)[0];
  const protocol = pda("protocol");
  const sharedReserve = pda("shared-reserve");
  const vault = pda("vault");
  const vaultTokens = pda("vault-tokens");
  const shareMint = pda("shares");
  const app = pda("app", u64(0n));
  const backing = pda("backing", app.toBuffer());
  const backingMint = pda("backing-mint", app.toBuffer());
  const market = pda("market", app.toBuffer(), u64(0n));
  const feed = pda("feed", SOL_USD_FEED);
  const traderUsdc = getAssociatedTokenAddressSync(USDC_MINT, trader.publicKey);
  const adminUsdc = getAssociatedTokenAddressSync(USDC_MINT, admin.publicKey);
  const adminShares = getAssociatedTokenAddressSync(shareMint, admin.publicKey);
  const adminBacking = getAssociatedTokenAddressSync(backingMint, admin.publicKey);
  const tokenProgram = TOKEN_PROGRAM_ID;
  const systemProgram = SystemProgram.programId;
  const vaultAccounts = { vault, vaultTokens, sharedReserve, tokenProgram };
  const backingAccounts = { app, backing };
  const programData = PublicKey.findProgramAddressSync([programId.toBuffer()], UPGRADEABLE_LOADER)[0];
  const [change, changeBump] = PublicKey.findProgramAddressSync([Buffer.from("change"), u64(0n)], programId);

  // Preload a ready feed-listing change so the trading test does not wait through the timelock.
  const genesis = [usdcAccount(admin.publicKey), {
    address: change,
    owner: programId,
    data: await new BorshAccountsCoder(idl).encode("Change", {
      id: bn(0n),
      action: { ListFeed: { 0: {
        pyth_feed_id: [...SOL_USD_FEED], symbol: "SOL/USD", asset_class: { Crypto: {} }, tier: { One: {} },
        exponent: -8, schedule: { sessions: [{ start: 0, end: 10_080 }], closures: [] },
        typical_daily_move_bps: bn(300n), feed_net_cap_bps: bn(1_000n),
        volatility: bn(500_000_000_000_000_000n), volatility_lowest: bn(100_000_000_000_000_000n),
        volatility_highest: bn(1_000_000_000_000_000_000n),
      } } },
      queued_at: bn(0n), ready_at: bn(0n), cancellable: true, bump: changeBump,
    }),
  }];
  // Select a genesis price at the current validator time to exercise the normal freshness check.
  const startTime = BigInt(Math.floor(Date.now() / 1_000));
  for (let timestamp = startTime - 5n; timestamp <= startTime + 120n; timestamp++) {
    genesis.push(priceAccount(admin.publicKey, OPEN_PRICE, timestamp), priceAccount(admin.publicKey, CLOSE_PRICE, timestamp));
  }

  const connection = await startValidator(t, programId, admin.publicKey, genesis);
  const provider = new AnchorProvider(connection, new Wallet(admin), {
    commitment: "confirmed", preflightCommitment: "confirmed",
  });
  const program = new Program<Calder>(idl, provider);
  const events = new EventParser(programId, program.coder);

  async function event<K extends keyof IdlEvents<Calder>>(name: K, signature: string): Promise<IdlEvents<Calder>[K]> {
    const tx = await connection.getTransaction(signature, { commitment: "confirmed" });
    const match = [...events.parseLogs(tx?.meta?.logMessages ?? [])].find((item) => item.name === name);
    assert.ok(match, `${String(name)} missing from transaction ${signature}`);
    return match.data as IdlEvents<Calder>[K];
  }

  const tokenBalance = async (address: PublicKey) => (await getAccount(connection, address, "confirmed")).amount;

  await program.methods.initializeProtocol({
    admin: admin.publicKey, guardian: admin.publicKey, council: admin.publicKey,
    listingSigner: admin.publicKey, volatilityPublisher: admin.publicKey,
  }).accountsStrict({
    deployer: admin.publicKey, program: programId, programData, protocol, sharedReserve,
    usdcMint: USDC_MINT, loader: UPGRADEABLE_LOADER, tokenProgram, systemProgram,
  }).rpc();
  await program.methods.initializeVault().accountsStrict({
    payer: admin.publicKey, protocol, vault, usdcMint: USDC_MINT, vaultTokens, shareMint,
    lockedShares: pda("locked-shares"), bondTokens: pda("bond-tokens"), tokenProgram, systemProgram,
  }).rpc();
  await program.methods.executeFeedListing([...SOL_USD_FEED]).accountsStrict({
    admin: admin.publicKey, protocol, change, feed, systemProgram,
  }).rpc();
  await program.methods.registerSignerApp("Local Perps", bn(APP_FEE_BPS), appSigner.publicKey).accountsStrict({
    authority: admin.publicKey, protocol, app, backing, backingMint,
    lockedBacking: pda("locked-backing", app.toBuffer()), tokenProgram, systemProgram,
  }).rpc();
  await program.methods.createPerpMarket(bn(10n), bn(MAX_MOVE_BPS)).accountsStrict({
    authority: admin.publicKey, app, feed, market, systemProgram,
  }).rpc();
  await provider.sendAndConfirm(new Transaction().add(
    SystemProgram.transfer({ fromPubkey: admin.publicKey, toPubkey: trader.publicKey, lamports: 1_000_000_000 }),
    createAssociatedTokenAccountInstruction(admin.publicKey, adminUsdc, admin.publicKey, USDC_MINT),
    createAssociatedTokenAccountInstruction(admin.publicKey, traderUsdc, trader.publicKey, USDC_MINT),
    createAssociatedTokenAccountInstruction(admin.publicKey, adminShares, admin.publicKey, shareMint),
    createAssociatedTokenAccountInstruction(admin.publicKey, adminBacking, admin.publicKey, backingMint),
    createMintToInstruction(USDC_MINT, adminUsdc, admin.publicKey, LIQUIDITY + BACKING),
    createMintToInstruction(USDC_MINT, traderUsdc, admin.publicKey, TRADER_FUNDS),
  ));
  await program.methods.deposit(bn(LIQUIDITY)).accountsStrict({
    ...vaultAccounts, owner: admin.publicKey, shareMint, ownerUsdc: adminUsdc, ownerShares: adminShares,
  }).rpc();
  await program.methods.depositBacking(bn(BACKING)).accountsStrict({
    ...vaultAccounts, ...backingAccounts, backingMint, owner: admin.publicKey, ownerUsdc: adminUsdc, ownerTokens: adminBacking,
  }).rpc();
  assert.equal(await tokenBalance(vaultTokens), LIQUIDITY + BACKING);
  assert.equal(await tokenBalance(adminShares), LIQUIDITY);
  assert.equal(await tokenBalance(adminBacking), BACKING);

  const nonce = 1n;
  const position = pda("cover", app.toBuffer(), trader.publicKey.toBuffer(), u64(nonce));
  const escrow = pda("escrow", position.toBuffer());
  const tradeAccounts = {
    ...vaultAccounts, ...backingAccounts, market, feed, position, escrow,
    owner: trader.publicKey, ownerUsdc: traderUsdc, instructions: SYSVAR_INSTRUCTIONS_PUBKEY, systemProgram,
  };
  const openTime = await validatorTime(connection);
  const expiresAt = openTime + 25n;
  const approvalFields = Buffer.concat([
    trader.publicKey.toBuffer(), market.toBuffer(), Buffer.from([0]),
    u64(SIZE), u64(COLLATERAL), u64(OPEN_PRICE), Buffer.from([0]), u64(nonce), u64(expiresAt),
  ]);
  const approval = Ed25519Program.createInstructionWithPrivateKey({
    privateKey: appSigner.secretKey,
    message: Buffer.concat([Buffer.from("calder.markets/mainnet/perp"), hash(approvalFields)]),
  });
  const openTx = await program.methods.bindPosition({
    side: { long: {} }, size: bn(SIZE), collateral: bn(COLLATERAL), price: bn(OPEN_PRICE),
    slippageBps: bn(25n), autoRenew: false, nonce: bn(nonce),
  }, { autoRenew: false, expiresAt: bn(expiresAt) }).accountsStrict({
    ...tradeAccounts, appAddress: null, protocol, usdcMint: USDC_MINT,
    fill: pda("fill", market.toBuffer(), u64(0n)), priceUpdate: priceAddress(OPEN_PRICE, openTime),
  }).preInstructions([approval]).signers([trader]).rpc();

  const [opened, bound] = await Promise.all([program.account.position.fetch(position), event("positionBound", openTx)]);
  const openFees = tradingFee(SIZE, CALDER_FEE_BPS) + tradingFee(SIZE, APP_FEE_BPS);
  assert.equal(amount(opened.size), SIZE);
  assert.equal(amount(opened.collateral), COLLATERAL);
  assert.equal(amount(opened.reserve), reserveOf(SIZE, MAX_MOVE_BPS));
  assert.equal(amount(bound.calderFee) + amount(bound.appFee), openFees);
  assert.equal(await tokenBalance(escrow), COLLATERAL);
  assert.equal(await tokenBalance(traderUsdc), TRADER_FUNDS - COLLATERAL - openFees);
  assert.equal(amount((await program.account.vault.fetch(vault)).positionsWorstCase), amount(opened.reserve));

  const closeTime = await validatorTime(connection);
  const closeTx = await program.methods.closePosition(null, bn(CLOSE_PRICE), null).accountsStrict({
    ...tradeAccounts, closer: trader.publicKey, payer: admin.publicKey,
    fill: pda("fill", market.toBuffer(), u64(1n)), priceUpdate: priceAddress(CLOSE_PRICE, closeTime),
  }).signers([trader]).rpc();

  const closed = await event("positionClosed", closeTx);
  const profit = pnl("long", amount(opened.quantity), amount(opened.entryPrice), CLOSE_PRICE, amount(opened.reserve));
  const closeFees = tradingFee(SIZE, CALDER_FEE_BPS) + tradingFee(SIZE, APP_FEE_BPS);
  const payout = COLLATERAL + profit - closeFees - amount(closed.borrowFees);
  assert.ok(profit > 0n);
  assert.equal(amount(closed.exitPrice), CLOSE_PRICE);
  assert.equal(amount(closed.pnl), profit);
  assert.equal(amount(closed.sizeLeft), 0n);
  assert.equal(amount(closed.calderFee) + amount(closed.appFee), closeFees);
  assert.equal(amount(closed.toOwner), payout);
  assert.equal(await tokenBalance(traderUsdc), TRADER_FUNDS - COLLATERAL - openFees + payout);
  assert.equal(await tokenBalance(vaultTokens), LIQUIDITY + BACKING + openFees + COLLATERAL - payout);
  assert.deepEqual(await connection.getMultipleAccountsInfo([position, escrow]), [null, null]);

  const [finalVault, finalMarket, finalApp] = await Promise.all([
    program.account.vault.fetch(vault), program.account.perpMarket.fetch(market), program.account.app.fetch(app),
  ]);
  assert.equal(amount(finalVault.positionsWorstCase), 0n);
  assert.equal(amount(finalMarket.capacity.capacityUsed), 0n);
  assert.equal(amount(finalMarket.fills), 2n);
  assert.equal(amount(finalApp.ledger.backingCovered), profit);
  assert.equal(amount(finalApp.ledger.lpCovered), 0n);
});
