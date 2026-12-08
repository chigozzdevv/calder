import type { AnchorProvider, Program } from "@coral-xyz/anchor";
import type { Calder } from "@calder/bindings";
import { ComputeBudgetProgram, PublicKey } from "@solana/web3.js";
import type { TransactionInstruction } from "@solana/web3.js";
import { pda } from "../../common/rpc.ts";
import { latestPrice, postPrice } from "../pyth.ts";
import type { PythQuote } from "../pyth.ts";
import { TOKEN_PROGRAM_ID, usdcDestination } from "./withdrawals.ts";

type Action = "liquidate" | "cap" | "renew";
type Value = { toString(): string };

const BPS = 10_000n;
const SCALE = 10n ** 18n;
const MAINTENANCE_MARGIN_BPS = { 1: 250n, 2: 750n, 3: 1_000n } as const;
const AUTO_RENEW_TRIGGER_BPS = 8_000n;
// Positions this close to a trigger get a fresh oracle price and an on-chain attempt; the program decides.
const NEAR_BPS = BigInt(process.env.CALDER_PERP_NEAR_BPS ?? 50);

const big = (value: Value) => BigInt(value.toString());
const ceilDiv = (a: bigint, b: bigint) => (a + b - 1n) / b;
const near = (price: bigint, trigger: bigint, above: boolean) =>
  above ? price * BPS >= trigger * (BPS - NEAR_BPS) : price * BPS <= trigger * (BPS + NEAR_BPS);

function tierOf(tier: object): 1 | 2 | 3 {
  if ("two" in tier || "tier2" in tier) return 2;
  if ("three" in tier || "tier3" in tier) return 3;
  return 1;
}

type Terms = {
  long: boolean; size: bigint; quantity: bigint; entry: bigint; collateral: bigint;
  reserve: bigint; cap: bigint; storedIndex: bigint; autoRenew: boolean;
};

function dueAction(terms: Terms, price: bigint, borrowIndex: bigint, tier: 1 | 2 | 3): Action | null {
  const { long, size, quantity, entry, collateral, reserve, cap, storedIndex } = terms;
  if (size === 0n || quantity === 0n) return null;
  const owed = borrowIndex > storedIndex ? ceilDiv(reserve * (borrowIndex - storedIndex), SCALE) : 0n;
  const cushion = collateral - owed - ceilDiv(size * MAINTENANCE_MARGIN_BPS[tier], BPS);
  const distance = (cushion * SCALE) / quantity;
  const liquidation = long ? entry - distance : entry + distance;
  if (near(price, liquidation, !long)) return "liquidate";
  if (near(price, cap, long)) return "cap";
  if (terms.autoRenew) {
    const trigger = ceilDiv((long ? cap - entry : entry - cap) * AUTO_RENEW_TRIGGER_BPS, BPS);
    if (near(price, long ? entry + trigger : entry - trigger, long)) return "renew";
  }
  return null;
}

// Liquidate, cap-close and auto-renew perps. These instructions are permissionless and pay the caller.
export async function maintainPerps(program: Program<Calder>, submit: boolean): Promise<void> {
  const positions = await program.account.position.all();
  if (!positions.length) return;
  const id = program.programId;
  const vaultAddress = pda(id, "vault");
  const vault = await program.account.vault.fetch(vaultAddress);
  const feeds = new Map<string, Awaited<ReturnType<typeof program.account.feed.fetch>>>();
  for (const { account } of positions) {
    const key = account.feed.toBase58();
    if (!feeds.has(key)) feeds.set(key, await program.account.feed.fetch(account.feed));
  }

  const quotes = new Map<string, PythQuote>();
  for (const [key, feed] of feeds) {
    const quote = await latestPrice(Buffer.from(feed.pythFeedId).toString("hex"));
    if (quote.exponent === feed.exponent) quotes.set(key, quote);
  }

  const due: { address: PublicKey; account: (typeof positions)[number]["account"]; action: Action }[] = [];
  for (const { publicKey, account } of positions) {
    const feedKey = account.feed.toBase58();
    const quote = quotes.get(feedKey);
    const feed = feeds.get(feedKey);
    if (!quote || !feed) continue;
    const action = dueAction({
      long: "long" in account.side,
      size: big(account.size),
      quantity: big(account.quantity),
      entry: big(account.entryPrice),
      collateral: big(account.collateral),
      reserve: big(account.reserve),
      cap: big(account.capPrice),
      storedIndex: big(account.storedIndex),
      autoRenew: account.autoRenew,
    }, quote.price, big(vault.borrowIndex), tierOf(feed.tier));
    if (action) due.push({ address: publicKey, account, action });
  }
  if (!due.length) return;
  if (!submit) {
    for (const { address, action } of due) console.log(`${address} ${action} due`);
    return;
  }

  const provider = program.provider as AnchorProvider;
  const keeper = provider.wallet.publicKey;
  const { connection } = provider;
  const keeperUsdc = await usdcDestination(connection, keeper, vault.usdcMint, keeper);
  const posted = new Map<string, PublicKey>();
  for (const { address, account, action } of due) {
    try {
      const feedKey = account.feed.toBase58();
      let priceUpdate = posted.get(feedKey);
      if (!priceUpdate) {
        const feed = feeds.get(feedKey)!;
        priceUpdate = await postPrice(provider, await latestPrice(Buffer.from(feed.pythFeedId).toString("hex")));
        posted.set(feedKey, priceUpdate);
      }
      const ownerUsdc = await usdcDestination(connection, keeper, vault.usdcMint, account.owner);
      const create: TransactionInstruction[] = [keeperUsdc.create, ownerUsdc.create].filter((ix) => ix !== null);
      const shared = {
        position: address, app: account.app, backing: pda(id, "backing", account.app.toBuffer()),
        market: account.market, feed: account.feed, vault: vaultAddress, sharedReserve: pda(id, "shared-reserve"),
        escrow: pda(id, "escrow", address.toBuffer()), ownerUsdc: ownerUsdc.address, vaultTokens: vault.tokens,
        priceUpdate, tokenProgram: TOKEN_PROGRAM_ID,
      };
      const method = action === "liquidate"
        ? program.methods.liquidatePosition().accountsStrict({
          ...shared, liquidator: keeper, owner: account.owner, liquidatorUsdc: keeperUsdc.address,
        })
        : action === "cap"
          ? program.methods.capPosition().accountsStrict({
            ...shared, keeper, owner: account.owner, keeperUsdc: keeperUsdc.address,
          })
          : program.methods.autoRenewPosition().accountsStrict({
            ...shared, keeper, protocol: pda(id, "protocol"), keeperUsdc: keeperUsdc.address,
          });
      const signature = await method
        .preInstructions([ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 }), ...create])
        .rpc({ preflightCommitment: "processed" });
      console.log(`${address} ${action} ${signature}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (/NotTriggered/.test(message)) {
        console.log(`${address} ${action} not triggered yet`);
        continue;
      }
      if (/StaleOracle/.test(message)) posted.delete(account.feed.toBase58());
      console.error(`${address} ${action} ${message}`);
      if (process.argv.includes("--once")) throw error;
    }
  }
}
