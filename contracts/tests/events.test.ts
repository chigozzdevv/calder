import assert from "node:assert/strict";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { Wallet } from "@coral-xyz/anchor";
import type { Program } from "@coral-xyz/anchor";
import {
  createAssociatedTokenAccountInstruction,
  createMintToInstruction,
  getAccount,
  getAssociatedTokenAddressSync,
  TOKEN_PROGRAM_ID,
} from "@solana/spl-token";
import { Keypair, PublicKey, SystemProgram, SYSVAR_INSTRUCTIONS_PUBKEY, Transaction } from "@solana/web3.js";
import type { Connection } from "@solana/web3.js";
import { tradingFee } from "../../packages/core/src/index.ts";
import { createCalder } from "../../packages/sdk/src/index.ts";
import type { Calder } from "../target/types/calder.ts";
import {
  amount, bn, hash, localCalder, readCalderIdl, readyChange, signCalderMessage, u64,
  UPGRADEABLE_LOADER, USDC, usdcAccount, USDC_MINT,
} from "./fixtures/calder.ts";
import { validatorTime } from "./fixtures/localnet.ts";

const VENUE = "polymarket";
const VENUE_MARKET = "test-team-a-wins";
const CATEGORY = "sports";
const LIQUIDITY = 100_000n * USDC;
const BACKING = 5_000n * USDC;
const BOND = 25_000n * USDC;
const DISPUTE_BOND = 500n * USDC;
const TRADER_FUNDS = 1_000n * USDC;
const SHARES = 10n * USDC;
const MAX_COST = 4n * USDC;
const BUY_COST = 3_100_000n;
const APP_FEE_BPS = 2n;
const BUY_FEES = tradingFee(BUY_COST, 50n) + tradingFee(BUY_COST, APP_FEE_BPS);
const DISPUTE_WINDOW = 86_400n;

async function waitForClose(connection: Connection, closesAt: bigint) {
  const deadline = Date.now() + 45_000;
  while (await validatorTime(connection) < closesAt) {
    assert.ok(Date.now() < deadline, "Validator clock did not reach the market close");
    await delay(250);
  }
}

for (const challenged of [false, true]) {
  const path = challenged ? "a corrected, disputed result" : "an unchallenged result";
  test(`lists an event market, buys a claim, and redeems after ${path}`, { timeout: 120_000 }, async (t) => {
    const idl = await readCalderIdl();
    const programId = new PublicKey(idl.address);
    const admin = Keypair.generate();
    const trader = Keypair.generate();
    const appSigner = Keypair.generate();
    const listingSigner = Keypair.generate();
    const council = Keypair.generate();
    const resolverKey = Keypair.generate();
    const relayerKeys = [Keypair.generate(), Keypair.generate()] as const;
    const pda = (seed: string, ...rest: Buffer[]) => PublicKey.findProgramAddressSync([Buffer.from(seed), ...rest], programId)[0];
    const protocol = pda("protocol");
    const sharedReserve = pda("shared-reserve");
    const vault = pda("vault");
    const vaultTokens = pda("vault-tokens");
    const shareMint = pda("shares");
    const bondTokens = pda("bond-tokens");
    const programData = PublicKey.findProgramAddressSync([programId.toBuffer()], UPGRADEABLE_LOADER)[0];
    const app = pda("app", u64(0n));
    const backing = pda("backing", app.toBuffer());
    const backingMint = pda("backing-mint", app.toBuffer());
    const market = pda("market", app.toBuffer(), u64(0n));
    const venue = pda("venue", Buffer.from(VENUE));
    const category = pda("category", Buffer.from(CATEGORY));
    const resolver = pda("resolver", resolverKey.publicKey.toBuffer());
    const resolverBond = pda("bond", Buffer.from([1]), resolverKey.publicKey.toBuffer());
    const [relayer, secondRelayer] = relayerKeys.map(({ publicKey }) => pda("relayer", publicKey.toBuffer()));
    const tag = hash(VENUE_MARKET);
    const group = pda("group", Buffer.from([1]), tag);
    const groups = [{ pubkey: group, isSigner: false, isWritable: true }];
    const adminUsdc = getAssociatedTokenAddressSync(USDC_MINT, admin.publicKey);
    const traderUsdc = getAssociatedTokenAddressSync(USDC_MINT, trader.publicKey);
    const adminShares = getAssociatedTokenAddressSync(shareMint, admin.publicKey);
    const adminBacking = getAssociatedTokenAddressSync(backingMint, admin.publicKey);
    const tokenProgram = TOKEN_PROGRAM_ID;
    const systemProgram = SystemProgram.programId;
    const instructions = SYSVAR_INSTRUCTIONS_PUBKEY;
    const settlementAccounts = { market, app, backing, vault, sharedReserve };
    const poolAccounts = { vault, vaultTokens, sharedReserve, tokenProgram };
    const adminAccounts = { admin: admin.publicKey, protocol, systemProgram };

    // Approvals start ready, while registry creation and bond deposits use normal instructions.
    const changes = await Promise.all([
      readyChange(idl, 0n, { SetVenue: { name: VENUE, approved: true } }),
      readyChange(idl, 1n, { SetCategory: { name: CATEGORY, approved: true } }),
      readyChange(idl, 2n, { ApproveRelayer: { 0: relayerKeys[0].publicKey } }),
      readyChange(idl, 3n, { ApproveRelayer: { 0: relayerKeys[1].publicKey } }),
      readyChange(idl, 4n, { ApproveResolver: { 0: resolverKey.publicKey } }),
    ]);
    const [venueChange, categoryChange, relayerChange, secondRelayerChange, resolverChange] = changes;
    const { connection, provider, program, stop } = await localCalder(t, idl, admin, [usdcAccount(admin.publicKey), ...changes]);
    const tokenBalance = async (address: PublicKey, rpc = connection) => (await getAccount(rpc, address, "confirmed")).amount;

    await program.methods.initializeProtocol({
      admin: admin.publicKey, guardian: admin.publicKey, council: council.publicKey,
      listingSigner: listingSigner.publicKey, volatilityPublisher: admin.publicKey,
    }).accountsStrict({
      deployer: admin.publicKey, program: programId, programData, protocol, sharedReserve,
      usdcMint: USDC_MINT, loader: UPGRADEABLE_LOADER, tokenProgram, systemProgram,
    }).rpc();
    await program.methods.initializeVault().accountsStrict({
      payer: admin.publicKey, protocol, vault, usdcMint: USDC_MINT, vaultTokens, shareMint,
      lockedShares: pda("locked-shares"), bondTokens, tokenProgram, systemProgram,
    }).rpc();
    await provider.sendAndConfirm(new Transaction().add(
      await program.methods.executeVenueChange(VENUE).accountsStrict({ ...adminAccounts, change: venueChange.address, venue }).instruction(),
      await program.methods.executeCategoryChange(CATEGORY).accountsStrict({ ...adminAccounts, change: categoryChange.address, category }).instruction(),
      await program.methods.executeRelayerChange(relayerKeys[0].publicKey).accountsStrict({
        ...adminAccounts, change: relayerChange.address, relayer,
      }).instruction(),
      await program.methods.executeRelayerChange(relayerKeys[1].publicKey).accountsStrict({
        ...adminAccounts, change: secondRelayerChange.address, relayer: secondRelayer,
      }).instruction(),
      await program.methods.executeResolverChange(resolverKey.publicKey).accountsStrict({
        ...adminAccounts, change: resolverChange.address, resolver,
      }).instruction(),
    ));
    await program.methods.registerSignerApp("Local Events", bn(APP_FEE_BPS), appSigner.publicKey).accountsStrict({
      authority: admin.publicKey, protocol, app, backing, backingMint,
      lockedBacking: pda("locked-backing", app.toBuffer()), tokenProgram, systemProgram,
    }).rpc();
    await provider.sendAndConfirm(new Transaction().add(
      SystemProgram.transfer({ fromPubkey: admin.publicKey, toPubkey: trader.publicKey, lamports: 1_000_000_000 }),
      createAssociatedTokenAccountInstruction(admin.publicKey, adminUsdc, admin.publicKey, USDC_MINT),
      createAssociatedTokenAccountInstruction(admin.publicKey, traderUsdc, trader.publicKey, USDC_MINT),
      createAssociatedTokenAccountInstruction(admin.publicKey, adminShares, admin.publicKey, shareMint),
      createAssociatedTokenAccountInstruction(admin.publicKey, adminBacking, admin.publicKey, backingMint),
      createMintToInstruction(USDC_MINT, adminUsdc, admin.publicKey, LIQUIDITY + BACKING + 3n * BOND),
      createMintToInstruction(USDC_MINT, traderUsdc, admin.publicKey, TRADER_FUNDS),
    ));
    await program.methods.deposit(bn(LIQUIDITY)).accountsStrict({
      ...poolAccounts, owner: admin.publicKey, shareMint, ownerUsdc: adminUsdc, ownerShares: adminShares,
    }).rpc();
    await program.methods.depositBacking(bn(BACKING)).accountsStrict({
      ...poolAccounts, app, backing, backingMint, owner: admin.publicKey, ownerUsdc: adminUsdc, ownerTokens: adminBacking,
    }).rpc();
    const bondAccounts = { owner: admin.publicKey, ownerUsdc: adminUsdc, vault, bondTokens, tokenProgram, systemProgram };
    await provider.sendAndConfirm(new Transaction().add(
      ...await Promise.all(relayerKeys.map((key, index) => program.methods.registerRelayer(bn(BOND)).accountsStrict({
        ...bondAccounts, relayerKey: key.publicKey, relayer: [relayer, secondRelayer][index],
        bond: pda("bond", Buffer.from([0]), key.publicKey.toBuffer()),
      }).instruction())),
      await program.methods.registerResolver(bn(BOND)).accountsStrict({
        ...bondAccounts, resolverKey: resolverKey.publicKey, resolver, bond: resolverBond,
      }).instruction(),
    ), [...relayerKeys, resolverKey]);
    assert.equal(await tokenBalance(bondTokens), 3n * BOND);

    const now = await validatorTime(connection);
    const closesAt = now + 15n;
    const listing = {
      app, venue: VENUE, venueMarket: VENUE_MARKET, category: CATEGORY, venueClosesAt: bn(closesAt),
      closesAt: bn(closesAt), tags: [[...tag]], assetClass: null, expiresAt: bn(closesAt),
    };
    const signedListing = signCalderMessage(listingSigner, "listing", program.coder.types.encode("listing", listing));
    await program.methods.createEventMarket(listing).accountsStrict({
      authority: admin.publicKey, app, protocol, sharedReserve, venue, category, market, instructions, systemProgram,
    }).remainingAccounts(groups).preInstructions([signedListing]).rpc();
    const listed = await program.account.eventMarket.fetch(market);
    assert.equal(listed.venueMarket, VENUE_MARKET);
    assert.ok(listed.venue.equals(venue));

    const quote = (readAt: bigint) => ({
      venue: VENUE, venueMarket: VENUE_MARKET, bid: bn(290_000n), ask: bn(300_000n),
      bidDepth: bn(500n * USDC), askDepth: bn(500n * USDC), readAt: bn(readAt),
    });
    const firstQuote = quote(await validatorTime(connection));
    const quoteFields = program.coder.types.encode("signedUpdate", firstQuote);
    await program.methods.markEventMarket(firstQuote, firstQuote).accountsStrict({
      ...settlementAccounts, relayer, secondRelayer, instructions,
    }).remainingAccounts(groups).preInstructions(relayerKeys.map((key) => signCalderMessage(key, "update", quoteFields))).rpc();

    const nonce = 0n;
    const claim = pda("cover", app.toBuffer(), trader.publicKey.toBuffer(), u64(nonce));
    // Regression: keep the quote newer than the stored mark while making it
    // six seconds old at execution, matching the wallet-signing delay that
    // previously pushed this flow past the five-second cutoff.
    const firstReadAt = BigInt(firstQuote.readAt.toString());
    while (await validatorTime(connection) < firstReadAt + 7n) await delay(250);
    const buyQuote = quote((await validatorTime(connection)) - 6n);
    assert.ok(BigInt(buyQuote.readAt.toString()) >= firstReadAt);
    const signedQuote = signCalderMessage(relayerKeys[0], "update", program.coder.types.encode("signedUpdate", buyQuote));
    const sdk = await createCalder({ network: "mainnet", wallet: new Wallet(trader), rpcUrl: connection.rpcEndpoint });
    const quoteOrder = { outcome: "yes" as const, shares: SHARES, maxCost: MAX_COST, nonce };
    const sdkApp = await sdk.apps.get(app);
    const approval = () => sdkApp.authorize({ ...quoteOrder, owner: trader.publicKey, market, expiresAt: () => closesAt }, appSigner);
    const sdkQuote = await sdk.events.quote(market, quoteOrder);
    const { signature: buy } = await sdkQuote.bind({ approval, venueUpdate: {
      update: { venue: VENUE, venueMarket: VENUE_MARKET, bid: 290_000, ask: 300_000,
        bidDepth: Number(500n * USDC), askDepth: Number(500n * USDC), readAt: Number(buyQuote.readAt.toString()) },
      signer: relayerKeys[0].publicKey.toBase58(),
      signature: signedQuote.data.subarray(48, 112).toString("base64"),
      message: signedQuote.data.subarray(112).toString("base64"),
    } });
    assert.ok(buy);
    const purchased = await program.account.claim.fetch(claim);
    assert.equal(amount(purchased.shares), SHARES);
    assert.equal(amount(purchased.cost), BUY_COST);
    const afterBuy = TRADER_FUNDS - BUY_COST - BUY_FEES;
    assert.equal(await tokenBalance(traderUsdc), afterBuy);
    const reserved = await program.account.sharedReserve.fetch(sharedReserve);
    assert.equal(amount(reserved.lock), SHARES - BUY_COST);
    assert.equal(amount(reserved.premiumsHeld), BUY_COST);

    const finalResult = { resolved: { yesFraction: bn(USDC) } };
    const postedResult = challenged ? { resolved: { yesFraction: bn(0n) } } : finalResult;
    const post = () => program.methods.postResult(postedResult).accountsStrict({
      resolverKey: resolverKey.publicKey, resolver, bond: resolverBond, vault, market,
    }).signers([resolverKey]).rpc();
    const settle = (client: Program<Calder>) => client.methods.settleEventMarket()
      .accountsStrict(settlementAccounts).remainingAccounts(groups).rpc();
    const redeem = (client: Program<Calder>) => client.methods.redeemClaim().accountsStrict({
      owner: trader.publicKey, claim, market, vault, ownerUsdc: traderUsdc, vaultTokens, tokenProgram,
    }).signers([trader]).rpc();

    await assert.rejects(post, /WrongPhase/);
    await waitForClose(connection, closesAt);
    await post();
    const posted = await program.account.eventMarket.fetch(market);
    assert.deepEqual(posted.phase, { posted: {} });
    assert.ok(posted.posted?.result.resolved);
    assert.equal(amount(posted.posted.result.resolved.yesFraction), amount(postedResult.resolved.yesFraction));
    await assert.rejects(() => settle(program), /NotTriggered/);
    await assert.rejects(() => redeem(program), /NotSettled/);

    let settledProgram = program;
    let settledConnection = connection;
    if (challenged) {
      const dispute = pda("dispute", market.toBuffer());
      await program.methods.disputeResult().accountsStrict({
        disputer: trader.publicKey, market, dispute, bondTokens, disputerUsdc: traderUsdc, tokenProgram, systemProgram,
      }).signers([trader]).rpc();
      assert.equal(await tokenBalance(traderUsdc), afterBuy - DISPUTE_BOND);
      assert.deepEqual((await program.account.eventMarket.fetch(market)).phase, { disputed: {} });
      await assert.rejects(() => settle(program), /WrongPhase/);
      await program.methods.decideDispute(finalResult).accountsStrict({
        ...settlementAccounts, council: council.publicKey, protocol, dispute, resolverBond, bondTokens,
        disputerUsdc: traderUsdc, resolverUsdc: adminUsdc, tokenProgram,
      }).remainingAccounts(groups).signers([council]).rpc();
      const bond = await program.account.bond.fetch(resolverBond);
      assert.equal(amount(bond.amount), 0n);
      assert.equal(amount(bond.cut), BOND);
      assert.equal((await program.account.dispute.fetch(dispute)).decision?.upheld, true);
      assert.equal(await tokenBalance(bondTokens), 2n * BOND);
    } else {
      // Replay the posted accounts in a fresh ledger with the challenge window elapsed.
      posted.posted.postedAt = bn(amount(posted.posted.postedAt) - DISPUTE_WINDOW);
      const expired = await program.coder.accounts.encode("eventMarket", posted);
      const addresses = [market, app, backing, vault, sharedReserve, group, claim, vaultTokens, traderUsdc, trader.publicKey, USDC_MINT];
      const snapshot = (await connection.getMultipleAccountsInfo(addresses)).map((account, index) => {
        const address = addresses[index];
        assert.ok(account, `Missing account ${address} from settlement fixture`);
        if (address.equals(market)) {
          assert.ok(expired.length <= account.data.length);
          expired.copy(account.data.fill(0));
        }
        return { address, data: account.data, owner: account.owner, lamports: account.lamports };
      });
      await stop();
      ({ program: settledProgram, connection: settledConnection } = await localCalder(t, idl, admin, snapshot));
      await settle(settledProgram);
    }

    const final = await settledProgram.account.eventMarket.fetch(market);
    assert.deepEqual(final.phase, { settled: {} });
    assert.ok(final.resolution);
    assert.equal(amount(final.resolution.yesFraction), USDC);
    assert.equal(amount(final.resolution.haircut), 0n);
    assert.equal(amount(final.capacity.capacityUsed), 0n);
    const released = await settledProgram.account.sharedReserve.fetch(sharedReserve);
    assert.equal(amount(released.lock), 0n);
    assert.equal(amount(released.premiumsHeld), 0n);
    const beforeRedeem = afterBuy + (challenged ? BOND : 0n);
    assert.equal(await tokenBalance(traderUsdc, settledConnection), beforeRedeem);
    const vaultBeforeRedeem = await tokenBalance(vaultTokens, settledConnection);
    const settledSdk = await createCalder({ network: "mainnet", wallet: new Wallet(trader), rpcUrl: settledConnection.rpcEndpoint });
    await (await settledSdk.claims.get(claim)).redeem();
    assert.equal(await tokenBalance(traderUsdc, settledConnection), beforeRedeem + SHARES);
    assert.equal(await tokenBalance(vaultTokens, settledConnection), vaultBeforeRedeem - SHARES);
    assert.equal(await settledConnection.getAccountInfo(claim), null);
  });
}
