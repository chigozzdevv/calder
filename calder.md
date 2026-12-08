# Calder

Calder underwrites markets that settle on approved data: Pyth prices, or results relayed from major prediction venues.

Domain: calder.markets. Status: design specification, December 2026. Nothing is implemented yet. Figures in the worked examples are illustrative. Governance and waiting durations are mainnet values: devnet and testnet use shorter ones (section 17.4).

## Contents

1. [Identity and positioning](#1-identity-and-positioning)
2. [Terms](#2-terms)
3. [Problem and evidence](#3-problem-and-evidence)
4. [How Calder works](#4-how-calder-works)
5. [Roles](#5-roles)
6. [Markets, feeds and venues](#6-markets-feeds-and-venues)
7. [Perp rules](#7-perp-rules)
8. [Binary rules](#8-binary-rules)
9. [Event market rules](#9-event-market-rules)
10. [Oracle and market hours](#10-oracle-and-market-hours)
11. [Capacity](#11-capacity)
12. [Accounting and loss order](#12-accounting-and-loss-order)
13. [Fees](#13-fees)
14. [Withdrawals and tokens](#14-withdrawals-and-tokens)
15. [Authorization](#15-authorization)
16. [Keepers](#16-keepers)
17. [Admin and security](#17-admin-and-security)
18. [SDK](#18-sdk)
19. [On-chain interface for app programs](#19-on-chain-interface-for-app-programs)
20. [Keeper package](#20-keeper-package)
21. [Worked examples](#21-worked-examples)
22. [Research basis](#22-research-basis)
23. [Open items outside the design](#23-open-items-outside-the-design)
24. [Points to confirm](#24-points-to-confirm)
25. [Agreed repository layout](#25-agreed-repository-layout)

---

## 1. Identity and positioning

### 1.1 Hero

> **Launch any market. We'll underwrite it.**
>
> Plug your Solana perps or prediction app into one shared vault. When a trade has no match, the vault takes the other side, with every payout reserved or risk-checked before it fills.
>
> **[Integrate]** **[Deposit]**

"Any market" means a perp or price binary on an approved Pyth feed, or an event market mirrored from an approved prediction venue (section 6). The landing page should say this close to the headline, for example with a line under the buttons: "Markets settle on approved Pyth feeds, or on results from Polymarket and Kalshi."

### 1.2 What Calder is

Calder is an underwriting layer for Solana perps and prediction apps. Apps keep their own engines, interfaces and users, and send Calder the trades they can't match (or all their flow). Calder decides whether to take each trade, prices it, caps it, and, before the trade fills, either reserves its payout or checks it against the claim book's tail-risk bound.

Calder underwrites three market types:

- **Perps** on approved Pyth feeds. This is the core of Calder: perps from many apps share one vault, longs and shorts net across apps, and each app's backers take first loss on that app's flow.
- **Event markets** mirrored from approved prediction venues, initially Polymarket and Kalshi. This is the new part: from the first day, Calder sells long shots at the primary venue's ask plus a markup, and as its claim book holds more independent markets it locks less capital per claim. It can fill orders that are too large for the primary venue's book. On Polymarket, 92% to 93% of long shots can't fill a 100K-share order below twice the mid (Chaliasos and Xu 2026). Calder never writes questions or decides outcomes. It is tail liquidity on Solana for markets people already trade.
- **Binaries** on approved Pyth feeds: claims that pay if a price ends above or below a strike at an expiry at least 15 minutes after the market is created. They are priced from Pyth and a published volatility, with a lag spread for the oracle's delay.

Calder is not a market maker and not an AMM. Perp prices come from Pyth plus a spread, binary prices come from a formula, and event prices come from the primary venue's bid and ask plus a markup, so there is no quoting strategy or curve at the center of the design. What Calder does is underwrite:

- decide which risk to accept from many apps at once;
- price that risk;
- cap it per market, per app and across the vault;
- set aside each position's largest possible win (its reserve) before the trade fills, and back all binary and event claims together as one claim book, with the premiums it holds and a shared reserve that holds at least the book's lock;
- make each app's backers take first loss on that app's flow;
- net exposure across apps so LP capital goes further.

Every claim has one price (section 8.4): fair odds plus a markup plus an exposure spread, and for price binaries a lag spread. The markup is 1¢ per share or 2% of fair odds, whichever is greater, but at most half of 1 minus fair odds. A 5% long shot costs 6¢ before spreads, whatever the size of the book.

All claims sit in one claim book (section 8.5). Its tail-risk bound sets only how much capital the book locks, never the price. A small book is fully locked: it sets aside every claim's payout minus its premium, so its winners are always paid in full. The bound starts saving capital from about 6 independent markets at 5% odds and about 3 at 2% (section 8.8):

- 10 independent event markets at 5%, 1,000 shares each, lock 6,757 instead of 9,400: about $1.48 of claims per reserve dollar.
- 100 independent event markets at 2%, 1 share each, lock 12.93 instead of 97: about $7.7 of claims per reserve dollar.
- 100 price binaries spread evenly over the four asset classes get no saving. Under the 0.5 correlation floor between asset classes (section 8.6), their bound is about 112.1, above their total payout of 100, so the book stays fully locked.

Event markets reach these savings because markets with different correlation tags count as independent (section 9.3).

Fill size is set by the caps. For each $1M of vault, the 0.25% per-market cap on LP allocation allows about 8,000 shares of a 5% event claim at full lock. A 100K-share order needs about a $12.5M vault and about 62,700 of the app's backing (section 9.6).

Calder is also not a social trading or social liquidity platform. Backing lets a community fund an app's first-loss capital, but what Calder offers is underwriting for apps.

---

## 2. Terms

These terms are used with one meaning throughout the spec.

| Term | Meaning |
| - | - |
| App | A perps or prediction application that integrates Calder. Also called the operator. Anyone can register one, with no vote and no approval (section 15). |
| App address | For an app registered by program id, the program-derived address of that program id and the seed `"calder-app"`. Only the app's program can sign for it, and it signs the app's registration and every call the program makes to Calder (section 15). |
| Trader | A user of an app whose trade Calder takes. |
| Feed | An approved Pyth price feed, with a tier and a trading schedule. |
| Tier | The risk class of a feed (1, 2 or 3): how hard the feed is to manipulate and how reliable it is. It sets Calder's risk limits for every market on that feed. |
| Primary venue | An approved prediction venue whose market an event market mirrors: initially Polymarket and Kalshi. |
| Market | One perp, binary or event market that an app lists on Calder. A perp or binary is on one feed. An event market mirrors one market on a primary venue. |
| Binary | A market on a feed that pays if the price is above or below a strike at expiry. Also called a price binary. |
| Event market | A market that mirrors a yes-or-no market already listed on a primary venue, and settles on that venue's result (section 9). |
| Correlation tag | A label on an event market for what its outcome depends on, for example an election, a match or a data release. Markets that share a tag count as one risk in the tail-risk bound. |
| Listing service | Calder's service that checks an event market's source on the primary venue, sets its trading close and correlation tags, and signs the listing (section 9.1). It never signs prices. |
| Relayed bid and ask | The primary venue's bid and ask for `yes`, each averaged over the set depth (proposed $500 per side), signed by a relayer and carried in the trader's transaction. An update must be at most 30 seconds old and at least as new as the newest update seen on its market, and it can price a trade only within the relayer move limit (section 9.4). Also called relayed prices. |
| Relayer | An approved, bonded account that signs each event market's depth-averaged venue bid and ask on request. Traders carry its signed updates in their transactions. It doesn't push prices on-chain. |
| Reference bid and ask | Per event market, the bid and ask the relayer move limit is measured from. Two updates from different relayer keys set it before the market's first trade, and every newer valid update then moves it toward its own bid and ask, by at most 5¢ per minute, except on a side thinner than the set depth. Markouts never move it (section 9.4). |
| Relayer move limit | How far a relayer update's bid or ask can be from its market's reference bid and ask and still price a bind, sale or mark: 3¢ + 5¢ × the minutes since the stored `readAt`, the newest update seen on the market, counting at most 2 minutes, so never more than 13¢ (proposed). An update outside the limit is refused, never clamped (section 9.4). |
| Resolver | An approved, bonded account that posts a primary venue's final result on-chain, and any change the venue makes to a listed market's rules or close time. |
| Dispute window | The 24 hours after a resolver posts an event market's result, during which anyone can dispute it. |
| Resolution council | The multisig that decides disputes on event results, checking them only against the primary venue's published result. Calder holds a minority of its seats (section 9.7). |
| Cover | The on-chain account Calder opens for each trade it takes. It holds the trader's collateral (it is the escrow) and records the terms. A cover is either a position or a claim. |
| Position | A perp cover. |
| Claim | A binary or event cover: shares that pay 1 USDC each if the outcome happens. |
| Bind | To open a cover. Calder binds a trade when it accepts it. |
| Size | A position's size in USDC at entry. It stays fixed until the position renews. |
| Quantity | The amount of the asset a position holds: size ÷ entry price. |
| Max move | A perp market's setting: the largest price move from entry, in percent, that a position can profit from. |
| Reserve | The vault money set aside for one position: size × max move, the most the position can win. Claims have no reserve of their own. Each market's claims count their market's share of the claim book's lock instead. |
| Borrow index | The vault's running total of the borrow fee per dollar of reserve since launch. A position owes its reserve × the rise in the index since its fees were last charged (section 7.5). |
| Cap price | Entry price × (1 + max move) for a long, entry price × (1 − max move) for a short. At the cap price a position closes automatically with its full reserve as profit. |
| Renewal | Restarting a profitable position at the current price with the same quantity and the leverage it has just before renewal. Size, collateral, reserve and cap price are reset, and the profit is paid out, less any collateral top-up (section 7.6). |
| Payout | What a claim pays if it wins: 1 USDC per share. In a split result each share pays the venue's fraction instead (section 9.7). |
| Claim price | The only price a claim has: fair odds plus the markup plus the exposure spread, plus the lag spread for price binaries (section 8.4). It is the same at every book size. |
| Markup | What the claim price adds to fair odds: 1¢ per share or 2% of fair odds, whichever is greater, but at most half of (1 − fair odds). |
| Lag spread | Price binaries only: φ(d2) × √(2/π) × √(max price age ÷ time to expiry) per share, for the edge a trader gets from the oracle's delay. Added on buys and subtracted on sells (section 8.4). |
| Pre-expiry cutoff | The time 5 minutes before a binary's expiry. From then on, binds and sells are refused with `TradingCutoff` (section 8.9). |
| Claim book | All open binary and event claims, across every app, backed together by the premiums held and the shared reserve (section 8.5). |
| Tail-risk bound | μ + 9.95 × sd of the claim book's total payout, with correlated claims grouped as in section 8.6. It sets the book's lock, never a price (section 8.7). |
| Full lock | A claim's payout minus its premium. A book whose lock equals the full lock of all its claims is fully locked, and its winners can't be cut. |
| Lock | What the claim book sets aside beyond the premiums it holds: min(tail-risk bound, total payout Σqᵢ) − premiums held, never below zero and never more than the book's full lock (section 8.7). |
| Share of the lock | The part of the lock assigned to one market, by its contribution to the tail-risk bound. It counts against its app's capacity (section 8.7). |
| Vault | The shared USDC pool funded by LPs. |
| Shared reserve | LP money in the vault set aside for the claim book. It must hold at least the lock. App backing is not counted in it. |
| Backing | USDC that backers put behind one app. It takes that app's losses before LPs do. |
| LP allocation | The part of an app's capacity that LP money provides, set by the app's backing and capped per market when covers bind (sections 11.1 and 11.3). The caps limit what covers use, not what one market can lose: once the app's backing and fee reserve are used up, LPs pay the rest of the app's losses, up to its positions' reserves and, for claims, from the whole shared reserve (section 12.4). |
| Capacity | What an app or market can carry, counted as in section 11: what its backing covers plus its LP allocation. Positions count their reserve, and claims their market's share of the lock. |
| App ledger | One ledger per app across all its markets: the backing used, the app's fee reserve, its LP allocation, and how much each layer has covered in past losses (section 12). |
| Fee reserve | A per-app buffer, filled from fees, that takes losses after backing. It is capped at 5% of the app's backing × the capacity-weighted average effective ratio of the capacity its markets use (section 12.2). |
| First-loss bonus | The 1.25 multiplier on backers' share of fees and trading results, paid by LPs, for losing first. Backers' cut is at most 90%, so LPs always keep at least 10% of what is split (section 12.2). |
| Trading result | Traders' losses minus traders' wins, plus claim premiums minus claim payouts. It can be a gain or a loss. |
| Loss order | The fixed order in which losses on an app's ledger are paid (section 12.4). |
| Net worst case | Per feed, the most the vault can owe all positions on that feed at once, computed from each side's total quantity and total reserves, the lowest long entry and the highest short entry (section 11.5). The vault-wide cap, utilization and withdrawals use it. |
| Keeper | Anyone running the permissionless jobs: liquidations, cap closes, auto-renewals, marks, markouts, claim book top-ups, withdrawals, settlement and result checks. |
| Test networks | Solana devnet and testnet. They use shorter governance and waiting durations than mainnet, fixed when the program is deployed there, and the same pricing and safety durations (section 17.4). |
| Guardian | A separate small multisig (proposed) that can only cancel queued timelocked changes and suspend a relayer key. A suspended key is never valid again: its suspension ends only when the key's removal runs through the timelock (section 17.1). The guardian also holds the emergency pause, which can only stop new risk (section 17.1). |

---

## 3. Problem and evidence

Full data and sources are in [`research/solana-evidence.md`](research/solana-evidence.md). Figures are from DefiLlama on 3 December 2026 unless dated otherwise.

### 3.1 Counterparty liquidity on Solana sits in one pool

Jupiter's perp pool (JLP) holds 90.7% of Solana derivatives TVL, about $571M of $629M, and it backs only SOL, BTC and ETH. The other 16 venues with any TVL share about $58M. A new perp market outside those three assets needs its own small pool or a market maker on an order book.

Prediction markets are thinner still. Solana-native prediction venues (Pascal, World, Hedgehog, Divvy) hold about $2.0M in total. Jupiter Prediction, Solana's main prediction front end, fills its orders on Polymarket and Kalshi.

### 3.2 Long shots on prediction venues are thin

Polymarket and Kalshi books are deep at the top and thin in the tail:

- On Polymarket, 92% to 93% of long shots (one side priced between 0.5¢ and 5¢) can't fill a 100K-share order below twice the mid. Outside the most liquid quartile, 10K shares cost 6.6 times the mid at the median (Chaliasos and Xu 2026, Polymarket order books from September 2026).
- Longtail, a World's Fair project, counts 186K open Polymarket markets: the top 0.1% take 61% of volume, and most of the rest have about $4 of depth.
- In a sample of 3,196 open markets pulled through Jupiter Prediction, 27.5% of the Polymarket-sourced markets and 23.1% of the Kalshi-sourced ones had no two-sided quote.

Demand is growing faster than that depth. Kalshi and Polymarket monthly volume rose from under $5B in September 2025 to about $24B in April 2026 (Dai, Jia and Yu 2026).

### 3.3 Small pools drain and freeze

Percolator Trade, a Solana perp venue built on Anatoly Yakovenko's Percolator engine, reported that in its V2 the LP pool was the only counterparty in one-sided markets, so "one big pump could drain that pool and cause that entire market to freeze". Rocket Perp ($288K, later returned, September 2026) and Papertrade ($1.28M, October 2026) are two more cases of one long-tail market with one LP pool behind it.

### 3.4 Shared pools fail through listing paths and missing isolation

- **Drift, 1 April 2026, about $295M.** Attackers took admin control through pre-signed durable-nonce transactions, whitelisted a worthless token as collateral, deposited it and withdrew real assets in about 12 minutes. In a shared vault, market and collateral registration is the most dangerous path.
- **Drift, May 2022, $14.5M.** Part of the cause was that insurance funds weren't isolated per market.
- **Mango Markets, October 2022, $115M.** One actor moved a thin feed and borrowed against the inflated value. This is the operator-plus-trader manipulation pattern: caps must follow how much it costs to move a feed.

### 3.5 Closest existing designs

| Design | Who takes the other side | How Calder differs |
| - | - | - |
| Hyperliquid HIP-3 | Each deployer stakes 500K HYPE and brings its own liquidity. Slashed stake is burned. | Calder supplies the counterparty from one shared vault, and an app's backing pays that app's losses before LPs instead of being burned. Solana has nothing similar. |
| Jupiter (JLP) | One team-run pool for SOL, BTC and ETH | Calder serves many apps and many feeds, with first loss per app |
| Flash Trade | Team-run pools per asset group | One vault for all apps, with netting across apps |
| Percolator | Isolated backing per market | Calder keeps each app's losses separate but shares senior capital, and caps the LP money each market's covers use when they bind |
| Fade | A shared vault that reserves fixed-odds checkout payouts | Same idea of reserving payouts, applied to price markets |
| Daejin | Creator-launched prediction exchanges; LPs get 70% of fees, creators 20% | Calder doesn't run the exchange. Apps keep their engines and send Calder unmatched flow. |
| Longtail | AI agents quote the long tail of Polymarket markets through a risk engine, after Claude refuses insider-prone or vaguely worded ones | Calder refuses insider-prone markets in the same way, but takes the other side from one claim book whose capital is sized by a solvency bound, for apps on Solana, instead of market making on the primary venue |

### 3.6 Counter-evidence

LP appetite for counterparty risk is weak. JLP is down 78% from its peak (partly because SOL's price fell), and Flash Trade went from $26.4M to $0.2M. More markets alone won't bring LPs. Calder has to offer LPs a better risk-adjusted return, which is why backers lose first, LPs earn fees whether or not traders win, always at least 10% of each split (section 12.2), and every market's use of LP money is capped when it binds.

Event markets add two risks that price markets don't have: traders who know the outcome in advance, and wrong results. Calder refuses insider-prone markets and settles only on the primary venue's published result, with a dispute window (section 9).

---

## 4. How Calder works

### 4.1 Integration model: plug-in counterparty

Apps keep their own engines, interfaces and users. When a trade has no match on the app's own book (or for all of its flow, if the app prefers), the app sends the trade to Calder. The app decides which trades count as unmatched. Calder underwrites what it is sent, within limits.

Calder never reads the app's program, order book or deployment. It trusts exactly four things:

1. the app's authorization for the trade;
2. the order terms in the bind call: market, side or outcome, size or shares, collateral and, for perps, whether auto-renewal is on;
3. collateral actually arriving in the cover;
4. market data from approved sources: Pyth prices that Calder reads itself and, for event markets, the primary venue's bid and ask, signed by approved, bonded relayers and carried in the trader's transaction, plus results posted by approved, bonded resolvers (section 9).

Prices, odds, results and PnL never come from the app.

### 4.2 Trade lifecycle

1. The trader requests a quote from Calder through the app's frontend. A quote is a preview: nothing in it is signed, and the program prices the trade again when it binds.
2. The app checks the trade against its own rules and, if it wants Calder to take it, authorizes it for that trader.
3. The trader binds the quote. Collateral moves into a new cover. Calder reads Pyth or, for an event market, verifies the relayer's signed bid and ask carried in the transaction (section 9.4). It checks every limit (section 11), prices the trade on-chain, and either sets aside the position's reserve or checks that the claim book still passes its tail-risk bound and the per-market check (section 8.7). If any check fails, the bind fails and nothing moves.
4. While the cover is open, the app watches it. Keepers liquidate positions at or below maintenance margin and close positions that reach their cap price. Borrow fees accrue on positions. A profitable position can renew, by the trader with the app's approval or by a keeper if auto-renewal is on (section 7.6). The app can close or reduce a position it bound when one of its take-profit or stop-loss orders triggers (section 7.7).
5. The trader exits: closes a position, sells a claim before a binary's pre-expiry cutoff (section 8.9) or an event market's trading close, or redeems a claim after settlement.

### 4.3 The cover is the source of truth

Each cover holds its own collateral and terms. For any trade Calder has taken, the cover is the record of that position, and the app must reflect what happens to it. When a keeper liquidates a position, closes it at its cap price or renews it, the app learns about it through `watch` or program events and updates its own state.

The trader owns the cover. The trader can always exit directly on Calder (close, sell, redeem, remove collateral) without the app's approval, including if the app is paused or offline. The app that bound a position can also close or reduce it, with the payout always going to the trader, unless the trader turns this off (section 7.7). Market conditions still apply: nothing moves while the market is closed or its oracle is stale (section 10), and an event trade fails if it carries no valid relayer update at most 30 seconds old and within the relayer move limit, if the market's first price isn't set yet, or if the venue's book is thinner than the set depth (section 9.4).

---

## 5. Roles

| Role | What they do | What they earn | What they risk |
| - | - | - | - |
| Traders | Trade through apps | Their PnL, capped at the position's reserve | Their collateral |
| Apps | Register, with no vote and no approval (section 15), list markets, approve trades and renewals, run their own engine and interface. May close or reduce positions they bound, for their take-profit and stop-loss orders. | Their own app fee, charged on top of Calder's | Nothing, unless they also back themselves |
| Backers | Put USDC behind one app. Backing is per app, with per-market caps. | A large share of fees and trading gains on that app's markets, at most 90% (section 12) | First loss on that app's markets |
| LPs | Deposit USDC into the shared vault | The rest of fees and trading gains, always at least 10% of what is split (section 12.2) | Losses only after an app's backing and fee reserve are used up, not capped per market: up to the app's positions' reserves, and for claims from the whole shared reserve (section 12.4) |
| Protocol | Runs the registry, the listing service (which only checks and signs event listings) and launch keepers. Holds a minority of the seats on the resolution council for event disputes (proposed 2 of 5). | 10% of fees | Never shares trading gains or losses |
| Keepers | Run liquidations, cap closes, auto-renewals, marks, markouts, claim book top-ups, withdrawal processing, settlement and result checks. Anyone can run them. Calder runs the volatility publisher at launch, bounded on-chain. | Liquidation, cap close and auto-renewal rewards | Transaction costs |
| Relayers | Sign each event market's primary venue bid and ask, averaged over the set depth, on request. Traders carry the signed update in their transactions. Approved in the registry and bonded. Calder runs the first ones. | Nothing at launch, because Calder runs them (proposed) | Their bond, cut if a signed bid is more than 2¢ above the highest venue trade price, or a signed ask more than 2¢ below the lowest, within 5 minutes either side of the update's `readAt` (proposed, section 9.7) |
| Resolvers | Post each event market's final result from its primary venue, and any change the venue makes to the market's rules or close time. Approved in the registry and bonded. Calder runs the first ones. If no result is posted within 7 days of the venue's close, the resolution council posts it (section 9.7). | Nothing at launch, because Calder runs them (proposed) | Their bond, cut if a dispute shows a wrong result |
| Disputers | Anyone who disputes a posted result during the dispute window, by posting a dispute bond | The resolver's cut bond, if the result was wrong | The dispute bond, if the dispute fails |

---

## 6. Markets, feeds and venues

### 6.1 Scope: approved data only

Every market settles on approved data. Perps and binaries are priced and settled from approved Pyth feeds. Event markets settle on the final result of an approved primary venue, relayed on-chain (section 9). Calder never writes questions or decides outcomes: an event market exists only where a primary venue already lists the market, and it follows that venue's question, resolution rules and result.

### 6.2 Market types

- **Perp:** a perpetual position on a feed, priced from Pyth (section 7).
- **Binary:** a claim that pays 1 USDC per share if the feed is above a strike at expiry, or below it ("SOL-USD above 150 at T"). Each binary market has two outcomes: `yes` (the condition holds) and `no` (it doesn't) (section 8).
- **Event market:** a claim that pays 1 USDC per share on a yes-or-no market listed on a primary venue, for example an election or a match on Polymarket or Kalshi. It has the same two outcomes, `yes` and `no`, and settles on the primary venue's result (section 9).

### 6.3 Feed registry and tiers

Calder keeps a registry of approved feeds. Each entry has a Pyth feed id, an asset class (crypto, metals, FX, equities), a tier, a trading schedule, a typical daily move and max move limit (section 7.2), a feed net cap (section 7.1) and volatility bounds (section 8.3). Feeds are added or changed only through the admin timelock (section 17).

**What tiers are for.** A feed's tier measures how hard the feed is to manipulate and how reliable it is. Calder uses the tier to set its risk limits for every market on the feed: max leverage, maintenance margin, trading fee, skew spread, LP allocation per dollar of backing, the per-market cap, and the oracle freshness and confidence limits. The feed's volatility bounds are set when its tier is assigned, from the same review.

**How a tier is assigned.** Calder measures two inputs:

- **Depth of the underlying market:** what it costs to move the price, from volume and order-book depth on major exchanges.
- **Pyth feed quality:** publisher count, typical confidence width, update frequency and staleness history.

Volatility and trading hours don't set the tier. They set the feed's max move limit (section 7.2) and its trading schedule (section 10.2).

Starting thresholds:

| | Tier 1 | Tier 2 | Tier 3 |
| - | - | - | - |
| Pyth publishers | 10 or more | 5 or more | 3 or more |
| Typical confidence band | 0.05% or less | 0.2% or less | 0.5% or less |
| Underlying daily volume | $1B or more | $50M or more | $5M or more |
| Cost to move the price 2% on major exchanges (proposed) | $5M or more | $500K or more | $50K or more |
| Pyth update interval (proposed) | 1 s or less | 2 s or less | 5 s or less |
| Longest gap between Pyth updates in the last 30 days (proposed) | 10 s or less | 30 s or less | 60 s or less |

A feed qualifies for a tier when it meets all six of that tier's thresholds. A feed below Tier 3 can't be listed. The typical confidence band is a listing threshold. The max confidence in the limits table below is a separate, per-trade limit (section 10.1).

Calder assigns a feed's tier when it adds the feed to the registry, so every tier assignment and change goes through the 3-day timelock. Later, tiers can be computed automatically from on-chain and exchange data. Apps never choose a tier.

**Limits by tier:**

| | Tier 1 | Tier 2 | Tier 3 |
| - | - | - | - |
| Examples | SOL, BTC, ETH, gold, major FX | Large-cap tokens, major stocks | Thinner assets |
| Max leverage | 20× | 10× | 5× |
| Maintenance margin (of size) | 2.5% | 7.5% | 10% |
| Max skew spread | 10 bps | 20 bps | 40 bps |
| Max price age for trades | 5 s | 5 s | 5 s |
| Max confidence (of price) | 0.2% | 0.5% | 1% |
| Calder trading fee, each side | 0.06% | 0.08% | 0.12% |
| Per-market cap on LP allocation (of vault) | 2% | 1% | 0.25% |
| LP allocation per dollar of backing | 2 | 1 | 0.5 |
| Backers' cut of shared fees and gains | 41.7% | 62.5% | 83.3% |

Max move has no tier limit. Each feed has its own max move limit, from its typical daily move (section 7.2).

The per-app cap (10% of the vault) and the vault-wide cap (50% of the vault reserved, with each feed's positions counted at their net worst case, section 11.5) apply to every tier (section 11.3). Each feed also has a cap on binary exposure: the LP allocation of all binaries on the feed together can't exceed the tier's per-market cap (proposed, section 11.3).

Event markets have no feed and no tier. Their limits are in section 9.6.

### 6.4 Venue and category registry

The registry also lists, for event markets:

- the approved primary venues, initially Polymarket and Kalshi;
- the approved event categories (section 9.2);
- the approved relayers and resolvers, with their bonds (section 9.7).

These entries change only through the 3-day timelock, like feeds (section 17).

### 6.5 What apps set

Apps create markets on registry feeds and venues, and choose their own values at or below the tier's and feed's limits:

- perps: max leverage (at or below the tier's limit) and max move (at or below the feed's limit);
- binaries: strike, direction (above or below) and expiry, at least 15 minutes after creation (section 8.9);
- event markets: only the primary venue market to mirror. The question, resolution rules, trading close and correlation tags come from the listing service's check (section 9.1);
- the app fee, which applies to all of the app's markets.

An app can't raise any value above its tier's or feed's limit, and can't list a feed, venue or category that isn't in the registry. Market creation refuses:

- a perp max move above the feed's max move limit, with `MaxMoveTooHigh`;
- a feed that isn't in the registry, with `FeedNotApproved`;
- a binary expiry less than 15 minutes after creation, with `ExpiryTooSoon`, or outside the feed's trading hours, with `ExpiryOutsideHours` (section 8.9);
- an event market that fails the listing check, with `EventNotApproved` (section 9.1).

### 6.6 Market statuses

| Status | Meaning |
| - | - |
| `open` | Trading normally |
| `closed` | Outside the feed's trading hours. Quotes are refused, covers can't change, and liquidations wait. `nextOpen` gives the reopening time. Event markets don't use this status. |
| `reduceOnly` | Covers can be closed, reduced or sold, but nothing new opens and positions can't renew: binds and renewals are refused with `ReduceOnly`. Set when the app's backing is used up (apps on starting capacity excepted, section 11.2), when the app pauses itself, or when the primary venue changes an event market's rules or close time (section 9.5). |
| `expired` | A binary past its expiry, or an event market past its trading close, waiting for settlement. For an event market this includes the 24-hour dispute window after its result is posted. |
| `disputed` | An event market whose posted result is under dispute. Claims can't be redeemed until the resolution council decides (section 9.7). |
| `settled` | A binary with a settlement price, or an event market with a final result. Claims can be redeemed. |
| `void` | An event market whose primary venue voided the market, that the resolution council voided after a material rule change on the venue, or that the venue hasn't resolved within 60 days of its close (section 9.7). Claims are refunded at cost (section 9.8). |

A stale oracle doesn't change a market's status. Each action checks its own data instead: a perp or binary action without a valid Pyth price is refused with `StaleOracle` (section 10.1), so covers can't change until a fresh price arrives. An event trade that carries no relayer update at most 30 seconds old, or one that is older than the newest update seen on the market or outside the relayer move limit, or that comes before the market's first price is set, is refused with `SourceStale`, and one where either side of the venue's book is thinner than the set depth with `DepthTooThin` (section 9.4).

---

## 7. Perp rules

### 7.1 Pricing

A position opens and closes at the Pyth price, moved against the trader by Pyth's confidence band and by a skew spread:

```
long price  = pyth price + confidence + skew spread
short price = pyth price − confidence − skew spread

skewSpreadBps = maxSkewSpreadBps × |vault net exposure after the trade| ÷ feed net cap
```

- The vault's net exposure on a feed is the net size of all open positions on that feed, across every app, from the vault's side.
- The feed net cap is the largest net size the vault will hold on that feed. It is set in the feed registry, at most 10% of the vault for a Tier 1 feed, 5% for Tier 2 and 1% for Tier 3 (proposed). A trade that would push net exposure past it is refused with `CapacityExceeded`.
- `maxSkewSpreadBps` is 10 for Tier 1, 20 for Tier 2 and 40 for Tier 3.
- A trade that reduces the vault's net exposure pays no skew spread. It still pays the confidence band.
- The Pyth price must come from a fully verified price update that is at least as new as the last update Calder used for that feed. Calder stores the last publish time per feed, so nobody can trade against an older price by submitting an older update. An update that fails either check is refused with `StaleOracle` (section 10.1).

Closing a long is a sale and closing a short is a purchase, so the same formula applies on the way out.

PnL for a long is `quantity × (exit price − entry price)`, and for a short `quantity × (entry price − exit price)`, where quantity = size ÷ entry price.

### 7.2 Leverage, max move and cap price

- Leverage at bind is size ÷ collateral. It must not exceed the market's max leverage, which must not exceed the tier's (20×, 10×, 5×). Otherwise the quote is refused with `LeverageTooHigh`.
- Collateral must be at least the minimum collateral (proposed 10 USDC), or the quote is refused with `BelowMinCollateral`.
- Each perp market has a max move, a percent the app sets. A position's reserve is size × max move. Calder sets the reserve aside at bind, and it is the most the position can win.
- A position's cap price is entry price × (1 + max move) for a long and entry price × (1 − max move) for a short. When the closing price (section 7.1) reaches the cap price, the position's PnL equals its reserve, and the position closes automatically with the full reserve as profit. Anyone can trigger the close. The caller receives a small fixed keeper reward (proposed 0.25 USDC), paid from the payout. If the price has moved past the cap price by the time the close runs, the profit is still the reserve.
- The reserve and cap price stay fixed until the position closes or renews (section 7.6).

Calder caps the price move instead of the gain as a multiple of collateral. A cap based on collateral made high-leverage positions hit it after small price moves: a cap of 2× collateral was reached after a 20% move at 10× leverage but a 100% move at 2×. A price-move cap gives every position on a market the same cap, measured from its entry price, whatever its leverage.

**Max move limit per feed.** The highest max move an app can set on a feed is the lower of 10 × the feed's typical daily move, rounded down to a whole percent (proposed), and 100%:

```
max move limit = min(10 × typical daily move, 100%)
```

Apps can set any value at or below it. The 100% ceiling keeps a short's cap price at or above zero: at 100% the cap price is zero and the reserve equals the size, the most a short can win. The typical daily move is the 30-day average of absolute daily returns from Pyth, recomputed weekly. The volatility publisher (section 8.3) publishes it on-chain each week, and each weekly update can move it by at most 25% (proposed). A change to the limit applies to new positions only: open positions keep their reserve and cap price, and new positions on a market whose max move is above a lowered limit use the limit.

Illustrative limits:

| Feed | Typical daily move | Max move limit |
| - | - | - |
| SOL | about 5% | 50% |
| ETH | about 4% to 5% | 50% |
| BTC | about 3% | 30% |
| Gold | about 1% to 1.5% | 15% |
| EUR/USD | about 0.5% | 5% |

### 7.3 Changing a position

- **Add collateral:** always allowed while the market is open with a valid price. It lowers leverage and moves the liquidation price away. It doesn't change the reserve or the cap price.
- **Remove collateral:** allowed while leverage after the removal (below) stays within the market's max leverage and the position stays above maintenance margin. No app approval is needed.
- **Partial close:** closing part of the size realizes that fraction of PnL and releases the same fraction of the collateral and of the reserve. The cap price doesn't change.
- **Full close:** returns collateral plus PnL, minus borrow fees owed and the closing fees.

The owner can do all of these. The app that bound the position can also close it fully or partly (section 7.7).

Leverage for removing collateral counts unrealized losses but not unrealized profit, so a trader can't take out collateral against a gain that hasn't been realized:

```
leverage after removal = size ÷ (collateral after the removal + min(0, PnL at the closing price) − borrow fees owed)
```

A removal that would leave the denominator at zero or below, or leverage above the market's max, is refused with `LeverageTooHigh`.

### 7.4 Maintenance margin and liquidation

A position can be liquidated when its equity falls to the maintenance margin or below:

```
equity = collateral + PnL at the closing price − borrow fees owed
liquidatable when equity ≤ maintenance margin × size
```

Maintenance margin is 2.5% of size for Tier 1, 7.5% for Tier 2 and 10% for Tier 3. At max leverage, Tier 1 (20×, collateral 5% of size) and Tier 2 (10×, collateral 10% of size) both leave 2.5% of size between opening and liquidation. Tier 3 (5×, collateral 20% of size) leaves 10%.

Liquidation closes the whole position. Anyone can call it. The liquidator receives 0.5% of size, capped at the collateral that remains after the loss. The liquidation fee replaces the closing fees (Calder's and the app's). Whatever collateral remains after the loss and the liquidator's fee is returned to the trader. If the loss is larger than the collateral (a price gap), the shortfall is handled as in section 12.5.

### 7.5 Borrow fee

Positions pay an hourly borrow fee on their reserve, because the reserve ties up vault capital:

```
borrow rate per hour = 0.002% + 0.018% × utilization ÷ 50%
utilization          = vault reserves ÷ vault value
```

Vault reserves are every feed's net worst case for positions plus the shared reserve for claims, counted at no less than the lock (section 11.5).

The rate runs from 0.002% per hour at 0% utilization to 0.02% per hour at the 50% utilization cap. A 1,000 USDC reserve costs 0.02 USDC per hour at 0% utilization and 0.20 USDC per hour at 50%. The fee is paid from collateral, and fees owed count against equity before they are taken, so they can trigger liquidation (section 7.4).

**How the fee builds up.** Utilization changes with every trade, so the vault keeps a running total instead of charging each position every hour:

```
borrow index      = borrow fee per dollar of reserve built up since launch
rolled index      = index + borrow rate per hour × hours since its last update
borrow fees owed  = reserve × (index now − the position's stored index)
```

- **Rolling the index.** Every transaction that changes utilization first rolls the index forward by the rate × the hours since its last update, at the utilization before the change, and then makes its change. That covers binds, closes, renewals, liquidations and marks, and also claim sales and settlements, deposits and paid withdrawals, which change vault reserves or vault value.
- **The stored index.** Each position stores the index at bind, and again each time its fees are charged.
- **Charging.** A position's fees owed are taken whenever the position is touched: a close or partial close, a collateral change, a renewal, a liquidation, a cap close or an app close. They come from its collateral, before its PnL is paid or collected, except at a renewal, where they come out of the profit paid out (section 7.6). The stored index is reset to the current index at that moment, and the fees are split as in section 12.2.
- **No separate transaction.** Nobody signs a transaction for the fee itself. It is settled inside whichever transaction touches the position, signed by whoever sends it: the owner, the app or a keeper.
- **Between charges.** Equity and the leverage check for removing collateral count the fees owed (sections 7.3 and 7.4), and marks count them in vault value without moving funds (section 12.7).

For example, a position with a 1,250 reserve, bound when the index stood at 0.40%, owes 1,250 × (0.60% − 0.40%) = 2.50 once the index reaches 0.60%, 100 hours later near 0% utilization (section 21.1, path E).

### 7.6 Renewal

A profitable position can renew. Renewal restarts the position at the current price with the same quantity and the same leverage it has just before renewal:

```
leverage        = size ÷ collateral, just before renewal
new entry price = closing price at renewal
new size        = quantity × new entry price
new collateral  = new size ÷ leverage
new reserve     = new size × max move
new cap price   = new entry price × (1 + max move)    for a long
new cap price   = new entry price × (1 − max move)    for a short
```

- **Leverage stays the same.** For a long, size grows with the price, so part of the profit tops up collateral: top-up = profit ÷ leverage. For example, 25 SOL at 5× with 500 of collateral, renewed at $140: new size 3,500, collateral needed 700, top-up 200, and 800 paid out before fees (section 21.1, path F). For a short, size falls with the price, so collateral of profit ÷ leverage is released and paid out with the profit. Collateral the owner added or removed after bind carries through: had the owner of that position added 125 of collateral (4×), the renewal would keep 4×, with collateral 875, a top-up of 250 and 750 paid out before fees.
- **Profit.** The position's PnL at the closing price is paid to the owner, less the collateral top-up (or plus the released collateral, for a short), borrow fees owed, the renewal fee and, for an auto-renewal, the keeper reward. The market books the whole profit as a trading loss through the loss order, as on a close (section 12.4).
- **Fee.** The opening fees on the new size, Calder's and the app's. There is no closing fee.
- **Manual renewal.** The owner calls `position.renew({ authorization })`. Renewal adds risk, so it needs the app's approval (section 15).
- **Automatic renewal.** A position with `autoRenew` on renews without further approval, because the app approved it at bind or when the owner turned it on (section 7.8). A keeper renews it when the closing price is 80% of the way from the entry price to the cap price, and receives a small fixed reward (proposed 0.25 USDC) from the profit paid out.
- **Checks.** The new reserve needs free capacity at the moment of renewal, and the leverage just before renewal must still be within the market's max leverage (which can fall if the feed's tier changes). If a check fails, the position doesn't renew. It stays open on its current terms and closes at its cap price as usual if the price gets there. A keeper can try again while the price stays past the trigger.
- **Who can renew.** Only a profitable position can renew: its PnL must cover the collateral top-up, the borrow fees owed, the renewal fee and any keeper reward. A long at 1× leverage or less can't renew, because its top-up would take the whole profit. Its owner can remove collateral first to raise its leverage. Renewal can't reset a losing position or be used to avoid liquidation. Positions on a reduce-only market can't renew, and claims can't renew.
- **Size.** Size stays fixed in USDC between renewals. A renewal recomputes it from quantity, so the new reserve, borrow fees and later closing fees are based on the new size.

### 7.7 Take-profit and stop-loss

Take-profit and stop-loss orders are not part of Calder. Apps that offer them run them in their own engines. When an order triggers, the app that bound the position can close or reduce it, even while the trader is offline:

- the payout always goes to the owner;
- the app can only close or reduce. It can't remove collateral, renew the position, change its settings or send funds anywhere else;
- the owner can turn this off, and back on, with `position.update` (section 7.8).

Calder closes a position on its own only through liquidation (section 7.4) and the cap (section 7.2).

### 7.8 Settings after bind

The owner can change two settings on an open position with `position.update`:

- **`appCanClose`:** whether the app that bound the position can close or reduce it (section 7.7). It is on at bind. Turning it off or back on needs no approval.
- **`autoRenew`:** whether keepers renew the position automatically (section 7.6). Turning it off reduces risk and needs no approval. Turning it on adds risk, so it needs the app's approval, like a manual renewal (section 15).

---

## 8. Binary rules

### 8.1 Payoff

A binary market is "feed above K at T" or "feed below K at T". A `yes` share pays 1 USDC if the condition holds at settlement, and a `no` share pays 1 USDC if it doesn't. "Above" means strictly above the strike, and "below" means strictly below. A settlement price exactly at the strike pays `no`.

### 8.2 Fair odds

Calder prices binaries as digital options:

```
P(above K at T) = N(d2)
P(below K at T) = N(−d2)
d2 = (ln(S ÷ K) − σ²T ÷ 2) ÷ (σ√T)
```

S is the current Pyth price, K the strike, T the time to expiry in years, σ the feed's annualized volatility, and N the standard normal distribution function. The `no` outcome's odds are 1 minus the `yes` odds.

### 8.3 Volatility

- Each feed has a volatility σ: a 7-day weighted average of realized volatility from Pyth price history.
- A keeper publishes it every 5 minutes. At launch, Calder runs this keeper (permissioned).
- On-chain bounds limit what the publisher can set. Each feed has a range in the registry, set when the feed is listed and changed only through the timelock (proposed), for example SOL 50% to 200% annualized, gold 10% to 60%, EUR/USD 4% to 30%.
- Each update can move σ by at most 20% from the previous value, and σ can't move more than 50% from its value 24 hours earlier (proposed), so a run of capped updates can't walk it far in one day.
- Each feed also caps the LP allocation of all binaries on it at the tier's per-market cap (proposed, section 11.3), which limits what a wrong σ can cost.

### 8.4 Claim price

Every claim has one price, computed on-chain when the claim binds:

```
claim price = fair odds + markup + exposure spread                   event markets
claim price = fair odds + markup + exposure spread + lag spread      price binaries
markup      = min(max(1¢ per share, 2% of fair odds), (1 − fair odds) ÷ 2)
lag spread  = φ(d2) × √(2/π) × √(max price age ÷ time to expiry)
```

- **Fair odds** for a binary are N(d2) for `yes` on "above" and N(−d2) for `yes` on "below" (section 8.2), and 1 minus those for `no`. For an event market the buy-side price takes their place: the relayed ask for `yes` and 1 − bid for `no` (section 9.4).
- **Markup.** 1¢ per share or 2% of fair odds, whichever is greater, but at most half of 1 − fair odds. A 5% claim costs 6¢ before spreads, and a 2% claim 3¢. The cap binds above about 96% (1 ÷ 1.04): a 98% claim costs 99¢ instead of 99.96¢, and a 99.5% claim 99.75¢ instead of more than 1 USDC. So near-certain outcomes can still be bought, which is how a trader bets against a long shot.
- **Exposure spread.** It widens as the vault's binary exposure on the feed grows toward its cap, the per-feed binary cap (section 11.3), in the same shape as the perp skew spread (section 7.1): it rises linearly from 0 to 1¢ per share as exposure approaches the cap (proposed). For event markets it follows the exposure on the correlation tag, toward the tag cap (section 9.4).
- **Lag spread.** Price binaries only. A trader who sees the price move before Pyth publishes it gains about φ(d2) × √(2/π) × √(max price age ÷ time to expiry) per share, where φ is the standard normal density, and the gain grows as expiry nears. At the strike φ(d2) is about 1 ÷ √(2π), so the lag spread is (1/π) × √(max price age ÷ time to expiry). With the 5-second max price age (section 6.3), that is about 1.2¢ at 1 hour to expiry, 2.4¢ at 15 minutes and 4.1¢ at 5 minutes, when the pre-expiry cutoff stops trading (section 8.9). It is added on buys and subtracted on sells (section 8.10).
- The price is the same at every book size. The tail-risk bound sets only how much the claim book locks (section 8.5), never the price.
- The claim price is never below fair odds.

Event markets are priced the same way from the relayed bid and ask (section 9.4).

### 8.5 The claim book and the shared reserve

All binary and event claims, across every app, sit in one claim book. The book is backed by the premiums it holds and by the shared reserve: LP money in the vault set aside for it. The book's tail-risk bound (section 8.7) sets only how much the shared reserve must hold, never the price:

```
lock = min(tail-risk bound, Σ qᵢ) − premiums held,    never below 0
```

Σ qᵢ is the book's total payout, so the lock is never more than the book's full lock: every claim's payout minus its premium.

- **Small books are fully locked.** Until the bound falls below the total payout, the lock is the full lock and every winner is paid in full, so the book carries no shortfall risk. For independent markets of equal size this holds up to 5 markets at 5% odds and up to 2 at 2%, so the bound saves capital from about 6 and about 3 markets (section 8.8).
- **Larger books lock less.** Once the bound is below the total payout, premiums plus the lock cover the book's payouts with at least 99% probability, given the grouping in section 8.6. In an outcome worse than that, the book's winners are paid pro rata (section 12.4). Each quote shows this chance as `shortfallChance`, and each claim shows any cut applied at settlement as `haircut`. Both are zero while the book is fully locked.
- **Premiums are held** until each market settles, except that a sold share's premium pays its own sale (section 12.4). So the premiums held are what was paid for the shares still held. They pay that market's winners first, and void refunds can always be paid from them (section 9.8). A sale never draws on the premiums of shares still held: what its own premium doesn't cover is paid through its app's ledger, from backing, the fee reserve and then LPs (section 12.4).
- **The shared reserve is LP money.** It must hold at least the lock, and it counts toward the vault's 50% cap at no less than the lock, even while a drift top-up is pending (sections 8.7 and 11.5). App backing is left out of the bound: premiums plus the shared reserve must cover the book on their own. Backing still takes first loss on its app's claims (section 12.4), so it protects LPs without being counted in the bound.
- **`yes` and `no` claims in one event market offset**, because they can't both win. The bound combines them into one payout using the conservative rule in section 8.7, because the relayed ask for `yes` and 1 − bid for `no` add up to more than 1. Claims with the same expiry on one feed combine exactly (section 8.6).

The idea follows Chaliasos and Xu (arXiv 2611.41626, 30 November 2026, "A Portfolio Underwriting AMM for Tail Liquidity in Rare-Event Prediction Markets"): independent long shots can share one reserve sized for a solvency level, instead of each locking its full payout. Calder uses only that solvency idea, with its own on-chain bound (section 8.7). It doesn't use the paper's premium rules, because claim prices don't depend on the book (section 8.4). For research context only: the paper reports that its exact check lets one reserve dollar back $55.34 of claims on 100 independent markets at 2% odds. That is not Calder's figure. Calder's bound backs about $7.7 on the same book (section 8.8). Both results assume independent events.

That assumption fits event markets with different correlation tags (section 9.3), so event markets are where the bound saves capital. The paper replays 907 resolved Polymarket long shots over 30 months and finds no month with more tail results than independence allows. Price binaries are correlated: crypto assets move together, and several strikes on one feed are close to one bet. For price binaries the saving comes mainly from offsetting claims within one feed (`yes` against `no`, "above" against "below"). The 0.5 floor between asset classes (section 8.6) removes most of what spreading the book across classes would save.

### 8.6 How correlated claims are grouped

- **Within one feed**, all binaries are one risk. Their payouts are summed in the worst price outcome. Claims with the same expiry can be combined exactly, because both pay only if the settlement price lands where both conditions hold.
- **Within one event market**, `yes` and `no` claims offset exactly, because only one of them can win (or each pays its fraction of a split result, section 9.7). Their payouts combine into one, like claims with the same expiry on one feed. Because the relayed ask for `yes` and 1 − bid for `no` add up to more than 1, the bound uses one conservative probability for the pair (section 8.7).
- **Within one asset class** (crypto, metals, FX, equities), worst cases are assumed to happen together.
- **Within one correlation tag**, event markets are one risk, and worst cases are assumed to happen together (section 9.3). An event market about the price of an asset Calder lists joins that asset class's group.
- **Across asset classes**, price binary groups have a correlation floor of 0.5 (decided, section 24.5) instead of being treated as independent, because crypto, metals, FX and equities can fall together in a broad sell-off.
- **Across correlation tags**, event groups are treated as independent of each other and of the asset-class groups, and combined with a mean-and-variance bound (section 8.7).

### 8.7 On-chain enforcement

The program computes every claim's price on-chain, at bind and at sale: from Pyth and the published σ for a binary (sections 8.2 and 8.3), or, for an event market, from the relayer's signed bid and ask carried in the transaction and verified with the Ed25519 precompile (section 9.4). Calder signs nothing for a claim trade, and no off-chain service prices it.

At each bind the program also checks the claim book. It adds the claim, recomputes the bound and the lock, and sets aside any increase in the lock from free LP capital into the shared reserve:

```
lock  = max(0, min(bound, Σ qᵢ) − premiums held)
bound = μ + sd × √((1 − α) ÷ α)

α     = 1%, so √((1 − α) ÷ α) ≈ 9.95
μ     = Σ qᵢ × pᵢ
var   = Σ qᵢ² × pᵢ × (1 − pᵢ) + group covariance terms
sd    = √var
```

qᵢ is the shares of claim i and pᵢ its odds: fair odds for a binary, and for an event claim the buy-side price (the ask for `yes`, 1 − bid for `no`) from the market's bound bid and ask, the more conservative of its reference and its newest relayer update (section 9.4), so the bound doesn't understate what the book can owe. Σ qᵢ is the book's total payout, so the lock never exceeds the book's full lock. The covariance terms follow section 8.6:

- for two claims on one feed with the same expiry they are exact, and `yes` and `no` in one event market combine into one payout (below);
- every other pair within an asset class or a correlation tag (including claims on one feed with different expiries) is treated as perfectly correlated, which gives the largest variance any dependence can produce;
- between two asset-class groups g and h of price binaries, the term is 0.5 × sd_g × sd_h for each ordered pair (g, h) with g ≠ h, from the correlation floor;
- between tags, and between a tag and an asset class, it is zero.

**`yes` and `no` in one event market.** The relayed ask for `yes` and 1 − bid for `no` add up to 1 plus the spread, so no single probability fits both sides. The program writes the market's payout as q_no + (q_yes − q_no) × X, where X is 1 if `yes` wins and 0 if `no` wins, and bounds its mean and variance conservatively:

```
μₘ   = q_yes × ask + q_no × (1 − bid)
varₘ = (q_yes − q_no)² × p × (1 − p)
p    = the value between bid and ask closest to 50%
```

The mean values each side at its buy-side price, so it is at least the expected payout at any probability between bid and ask. p gives the largest variance that any such probability can. Here bid and ask are the market's bound bid and ask (section 9.4). These replace the two sides' own variance and covariance terms in the formula above, and the market joins its tag's group with sd = |q_yes − q_no| × √(p × (1 − p)). A market with claims on one side only uses the same rule, with the other side's shares at zero.

The program keeps these sums per group, so a bind updates the bound without reading every open claim. Keepers refresh pᵢ, the sums and each market's share of the lock at every mark, including an event mark whose update is thin or outside the relayer move limit (sections 9.4 and 12.7).

By Cantelli's inequality, the chance that payouts exceed μ + sd × √((1 − α) ÷ α) is at most α for any distribution with that mean and variance. So, given the grouping assumptions, a book that isn't fully locked has at most a 1% chance of a shortfall. This bound is Calder's own derivation, not from the paper. It uses only the mean and variance, so it locks more than an exact check would, but its saving still grows with the square root of the number of independent groups.

**Each market's share of the lock.** The lock is split across the markets that hold claims, in proportion to each market's contribution to the bound:

```
share of market m = lock × cₘ ÷ Σ c
cₘ                = μₘ + 9.95 × covₘ ÷ sd
backing used      = share ÷ (1 + ratio)
LP allocation     = share − backing used
```

- μₘ is market m's expected payout, and covₘ the covariance of market m's payout with the whole book's. The contributions add up to μ + 9.95 × sd.
- A market whose contribution is negative (its claims offset others) gets no share, and the other shares are scaled to add up to the lock. When the bound is capped at Σ qᵢ, the shares keep the same proportions.
- Each market's share counts against its app's capacity like a position's reserve (section 11.1). The ratio is the market's LP allocation per dollar of backing. The backing used can't exceed the app's backing not used by its other covers, and the rest of the share is LP allocation, within the market's cap (section 11.3). An app on starting capacity (section 11.2) has no backing, so its markets' shares are all LP allocation.
- The shared reserve holds the whole lock in LP money. The backing used is capacity accounting: it limits how much risk the app can add, and the app's backing takes its markets' losses first (section 12.4), but it isn't part of the shared reserve or the bound.

**Per-market check.** A claim binds only if, after the bind, its market's largest payout (on `yes` or on `no`) minus that market's premiums fits within its app's available backing plus that market's cap on LP allocation:

```
max payout of market m − premiums of market m ≤ app's available backing + LP cap of market m
```

The app's available backing is its backing not used by its other covers. The check keeps one market's worst case inside what its own app and its own cap can pay, whatever the bound says about the whole book.

**Refusals at bind.** A bind is refused with `TailRiskLimit` if the book would fail its bound afterwards (the shared reserve would hold less than the lock) or the per-market check fails. It is refused with `CapacityExceeded` if the market's share doesn't fit its app's capacity or a cap (section 11.3).

**Drift.** Odds move between binds, so the bound moves too. If a mark shows the book failing its bound, new claims are refused with `TailRiskLimit` while sells still work, and a keeper tops up the shared reserve from free LP capital until the book passes again. Selling never raises what the book can pay in any outcome, so sells are allowed even while the book fails its bound. A sale takes the sold shares' premiums out of the book with their payouts, so the lock is recomputed at once, and any increase is set aside from free LP capital, as at a bind. A sale is never refused for this. If free LP capital can't cover the increase, the rules below apply, as for any drift (sections 8.10 and 9.9).

- **Top-ups come first.** While the shared reserve holds less than the lock, free LP capital goes to the top-up before any queued withdrawal is paid, and the vault counts the shared reserve at no less than the lock for the 50% cap, utilization and withdrawals (sections 11.5 and 14.1). Because the cap already counts the lock, a top-up is never refused by it.
- **When the top-up can't be covered.** If the vault doesn't have enough LP capital outside what its positions need to cover the whole top-up, the book stays closed to new claims until later gains, deposits or settlements let it pass. Meanwhile quotes show `shortfallChance` above 1%, computed from what the book actually holds.

### 8.8 What the book locks

Computed from the rules above, for books of independent claims of equal size bought at their claim price: 6¢ at 5% fair odds and 3¢ at 2%, before spreads. Per share of payout, lock = min(bound, 1) − claim price, never below zero, and claims per reserve dollar = total payout ÷ lock.

| Independent markets | 5%: bound per share | 5%: lock per share | 5%: claims per reserve dollar | 2%: bound per share | 2%: lock per share | 2%: claims per reserve dollar |
| -: | -: | -: | -: | -: | -: | -: |
| 1 | 2.2185, capped at 1 | 94¢ | 1.06 | 1.4130, capped at 1 | 97¢ | 1.03 |
| 3 | 1.3020, capped at 1 | 94¢ | 1.06 | 0.8242 | 79.4¢ | 1.26 |
| 5 | 1.0198, capped at 1 | 94¢ | 1.06 | 0.6430 | 61.3¢ | 1.63 |
| 6 | 0.9353 | 87.5¢ | 1.14 | 0.5887 | 55.9¢ | 1.79 |
| 10 | 0.7357 | 67.6¢ | 1.48 | 0.4605 | 43.0¢ | 2.32 |
| 30 | 0.4459 | 38.6¢ | 2.59 | 0.2743 | 24.4¢ | 4.09 |
| 100 | 0.2669 | 20.7¢ | 4.83 | 0.1593 | 12.9¢ | 7.73 |
| 300 | 0.1752 | 11.5¢ | 8.68 | 0.1004 | 7.0¢ | 14.20 |
| 1,000 | 0.1186 | 5.9¢ | 17.07 | 0.0640 | 3.4¢ | 29.37 |

- **Small books are fully locked.** The bound per share stays at or above 1 up to 5 independent markets at 5% and up to 2 at 2%. So the bound starts saving capital from about 6 markets at 5% and about 3 at 2%, and smaller books lock every claim's payout minus its premium.
- **The price doesn't change with the book.** Every row is priced at 6¢ or 3¢. Only the lock per share falls as the book holds more independent markets.
- **10 markets at 5%, 1,000 shares each.** The lock is 6,757 instead of the full lock of 9,400, about $1.48 of claims per reserve dollar. Section 21.2 walks through this book as event markets.
- **100 markets at 2%, 1 share each.** The lock is 12.93 instead of 97, about $7.7 of claims per reserve dollar.

```
10 markets at 5%, 1,000 shares each
μ     = 10 × 1,000 × 0.05              = 500
sd    = √(10 × 1,000² × 0.05 × 0.95)    ≈ 689.2
bound = 500 + 9.95 × 689.2              ≈ 7,357
lock  = 7,357 − 600                     = 6,757

100 markets at 2%, 1 share each
μ     = 100 × 0.02                      = 2
sd    = √(100 × 0.02 × 0.98)            = 1.4
bound = 2 + 9.95 × 1.4                  = 15.93
lock  = 15.93 − 3                       = 12.93
```

The table assumes every claim is independent, which holds for event markets with different tags. Price binaries fall into at most four asset-class groups (section 8.6), claims in one class count as perfectly correlated, and the 0.5 floor ties the classes together. For the same 100 claims at 2%, split evenly over the four classes:

```
group sd = 25 × √(0.02 × 0.98)          = 3.5
var      = 4 × 3.5² + 12 × 0.5 × 3.5²   = 49 + 73.5 = 122.5
sd       = √122.5                       ≈ 11.07
bound    = 2 + 9.95 × 11.07             ≈ 112.1, capped at Σ qᵢ = 100
lock     = 100 − 3                      = 97
```

So these 100 price binaries get no saving: the book stays fully locked, with 97 locked against 12.93 for the same claims as independent event markets. At 2% odds this holds at any book size split evenly over the four classes, because adding claims within a class doesn't spread the risk. Price binaries save capital mainly through offsetting claims on one feed.

### 8.9 Settlement

- A binary settles on the Pyth price averaged over the 60 seconds ending at expiry, read from a fully verified Pyth TWAP update (the Pyth Solana receiver's `TwapUpdate` account). The program accepts the update only if:
  - its `end_time` is exactly the expiry;
  - its window is 60 seconds;
  - its `down_slots_ratio` is at most 10% (100,000 of 1,000,000, proposed), so prices were live for most of the window.
- Pyth's `get_twap_no_older_than` checks only the update's age and window length, so the program checks `end_time` and `down_slots_ratio` itself.
- The minimum time from market creation to expiry is 15 minutes. A shorter expiry is refused with `ExpiryTooSoon` when the market is created. Polymarket's 5-minute BTC market was manipulated at settlement until it switched to a 60-second average price: manipulators took $8.2M and retail traders lost $7.6M. Manipulation was largely absent in 15-minute contracts (Dai, Jia and Yu 2026).
- Expiry must fall inside the feed's trading hours. Otherwise market creation fails with `ExpiryOutsideHours`.
- Binds and sells stop at the pre-expiry cutoff, 5 minutes before expiry, and are refused with `TradingCutoff` from then on. The cutoff keeps trading out of the settlement window and out of the last minutes, where the lag spread grows fastest (section 8.4).
- After expiry the market is `expired`. A keeper posts the TWAP and settles it, and the market becomes `settled`.
- If no update for the window ending at expiry passes these checks, the market stays `expired` and settles on the first full window after prices resume: the window ending at expiry + k × 60 seconds, for the smallest whole number k ≥ 1 for which a fully verified `TwapUpdate` exists with `end_time` equal to that time, a 60-second window and `down_slots_ratio` within the cap.
- **Challenge period for a fallback window.** The program can verify a window that is posted, but it can't verify that no smaller k has a valid window. So posting the first valid fallback window (k ≥ 1) starts a challenge period (proposed 1 hour). Until it ends, anyone can post a valid window with a smaller k, including the window ending at expiry, and the program keeps the smallest k posted. A valid window ending at expiry settles the market at once. Otherwise the market settles on the smallest k posted when the period ends, so whoever settles first can't choose the window.

### 8.10 Selling and redeeming

- **Sell (`claim.sell`):** before the pre-expiry cutoff, a claim can be sold back at fair odds minus the exposure spread minus the lag spread, computed on-chain. Selling needs nothing signed by Calder and no app approval, and it is allowed even while the book fails its bound (section 8.7). It shrinks the claim book and what it can owe. The proceeds are paid first from what was paid for the sold shares, which leaves the market's held premiums, and the rest through the app's ledger, from its backing, its fee reserve and then LPs. A sale never draws on the premiums of shares still held (section 12.4). The lock is recomputed at once, and any increase is set aside from free LP capital without refusing the sale (section 8.7).
- **Redeem (`claim.redeem`):** after settlement, winning claims receive 1 USDC per share, less any pro-rata cut, which is possible only if the book wasn't fully locked (section 8.5). Losing claims receive nothing.

---

## 9. Event market rules

### 9.1 What Calder lists

An event market mirrors one yes-or-no market that is already listed on a primary venue. The approved venues are in the registry (section 6.4), initially Polymarket and Kalshi. The question, the resolution rules and the close time come from the primary venue. Calder never writes questions or decides outcomes. It acts as tail liquidity on Solana for markets people already trade: when an order is too large for the primary venue's book, or the app has no match, Calder can take the other side.

An app lists an event market by naming its source: the venue and the venue's market id. Calder's listing check, run by the listing service, reads the market from the venue, checks it (section 9.2), sets its trading close (section 9.5) and its correlation tags (section 9.3), and signs the listing. The program verifies that signature when the market is created. A market that doesn't pass is refused with `EventNotApproved`. Two apps can list the same venue market. They get separate Calder markets with the same tags. The listing service never signs prices.

### 9.2 Refused markets

Calder refuses markets where a small group controls the outcome or knows it in advance, because an insider can buy the long shot they know will win.

Event categories are approved in the registry, through the 3-day timelock. At launch (proposed):

- **Approved:** national elections; central bank rate decisions and scheduled official economic data releases; major professional sports results, traded before the game starts only; and official weather and climate records.
- **Refused:** mention markets (whether someone says a given word), individuals' private decisions, company announcements, anything settled by one person's statement, and live in-play markets.

The listing check refuses markets outside the approved categories, and markets it judges insider-prone or vaguely worded even inside them. Longtail, a World's Fair project, screens Polymarket markets the same way, using Claude to refuse insider-prone or vaguely worded ones.

### 9.3 Correlation tags

Every event market carries one or more correlation tags naming what its outcome depends on, for example the election, the match or the data release. In the tail-risk bound:

- markets that share a tag count as one risk;
- markets with different tags are treated as independent;
- a market with more than one tag joins those tags into one group;
- an event market about the price of an asset Calder lists (for example a Polymarket market on BTC's price) joins that asset class's group (section 8.6);
- anything unclear goes into a shared group.

The listing check assigns tags. Apps can't choose them. After listing, tags can be added to a market, which merges groups and lowers capacity, but never removed.

Mis-tagging is the main model risk in event underwriting. Two markets that depend on the same thing but carry different tags count as independent, so the lock ends up smaller than the bound intends. Chaliasos and Xu show how fast this bites: a book of 100 markets at 2%, certified as independent with a 0.4% chance of insolvency, has a 3.4% chance if the true correlation is just 0.01. Overstating dependence costs capacity but is safe, which is why unclear markets share a group. The per-market cap (section 9.6), the per-market check (section 8.7) and the app's first-loss backing limit what one mistake can cost. Mis-tagging changes the lock (and which tag cap and exposure spread a market counts toward), never the odds or markup a claim is priced from. A fully locked book doesn't depend on tags at all, because it sets aside every claim's payout minus its premium.

### 9.4 Prices

- An event market is priced from the primary venue's bid and ask for `yes`, each averaged over the set depth (proposed $500 per side): the bid is the average price of the best $500 of bids, and the ask of the best $500 of offers. Calder never prices from the venue's mid.
- **Pull model.** Approved, bonded relayers sign the depth-averaged bid and ask on request. The trader's transaction carries a signed update, and the program verifies the signature with the Ed25519 precompile and checks that the signer is an approved relayer whose key isn't suspended (section 17.1). The update must be at most 30 seconds old, at least as new as the newest update seen on the market, and within the relayer move limit of the market's reference (below). Relayers don't push prices on-chain on a schedule.

**Signed update.** Each update a relayer signs holds these fields (proposed, section 24.3). The program checks every one of them. An update that fails a signature, source, range or time check is not valid and is never used. A valid update that is thin or outside the relayer move limit can't price a trade, but if it is newer than any update seen on the market, it still moves the market's reference, on each side at the set depth, and can raise the market's odds in the tail-risk bound (below). A mark records it as a stale mark (section 12.7). A markout uses it held to the band around its fill's own update, and never moves the reference (section 11.6). A markout's `readAt` is checked against its fill instead of the clock (section 11.6).

| Field | What it holds | What the program checks |
| - | - | - |
| `domain` | A fixed prefix naming Calder and the network | Equal to the program's own, so the signature can't be used anywhere else |
| `venue`, `venueMarket` | The primary venue and the venue's market id the update is for | Equal to the market's source, so an update for one market can't be replayed on another. Two Calder markets that mirror the same venue market can use the same update. |
| `bid`, `ask` | The depth-averaged bid and ask for `yes`, in USDC per share at 6 decimals (section 18.1). A side with less than the set depth is averaged over the orders found, and a side with no orders is signed as a bid of 0 or an ask of 1 USDC. | Each between 0 and 1 USDC, with the bid at or below the ask |
| `bidDepth`, `askDepth` | The USDC of orders the relayer found on each side, up to the set depth, and 0 for a side with no orders | Either below the set depth makes the update thin: a quote, bind or sell is refused with `DepthTooThin`, a mark counts the missing depth at the worst price (section 12.7), and a markout takes the thin side at its signed price (section 11.6) |
| `readAt` | When the relayer read the venue's book, as a Unix time in seconds | At most 30 seconds before the on-chain clock time and at most 1 second after it, or the trade is refused with `SourceStale`. The 1-second allowance keeps honest updates valid when the cluster clock runs slightly behind, and an update dated ahead of the clock stays valid for at most 31 seconds. It must also be at least as new as the newest update seen on the market (below). Markouts check `readAt` against the fill instead of the clock (section 11.6). |

The signer must be an approved relayer whose key isn't suspended (section 17.1), and the Ed25519 verification instruction for the update must be in the same transaction.

**Forward rule.** Relayer updates only move forward per market. For each event market, Calder stores the `readAt` of the newest valid relayer update it has seen there, whether that update priced a trade, was outside the relayer move limit or was thin. An update whose `readAt` is older than the stored one is refused with `SourceStale`, so a trader holding several signed updates can't go back to an older one that suits them better. Markouts are exempt, because they are posted after the fact, and a markout's update never becomes the stored one (section 11.6). A bind or sale that is refused fails as a whole and changes nothing, so its update doesn't count as seen. A mark doesn't fail for a valid update that is thin or outside the limit: it records a stale mark instead (section 12.7), so the reference keeps following the venue through Calder's marks every minute.

**Reference and relayer move limit** (proposed). Calder also keeps a reference bid and ask for each event market. Let m be the minutes from the stored `readAt`, the `readAt` of the newest update seen on the market (forward rule, above), to the update's `readAt`:

```
time term       = min(m, 2 minutes)
relayer band    = 3¢ + 5¢ per minute × time term     at most 13¢
reference step  = 5¢ per minute × time term          at most 10¢
```

- **Pricing.** An update can price a bind, sale or mark only if its bid and its ask are each within the relayer band of the reference bid and ask, as the reference stood before the update. An update outside the band is refused with `SourceStale`.
- **Following the venue.** Every valid update newer than the stored `readAt`, other than a markout's, moves the reference bid and the reference ask each toward its own by at most the reference step, and its `readAt` becomes the stored one. This holds whether the update priced anything or was outside the band. So the reference follows the venue at up to 5¢ per minute however the updates are spaced, chaining updates seconds apart can't add up the 3¢ allowance, and no gap in updates, including an outage, can make one step larger than 10¢ or the band wider than 13¢.
- **Thin sides.** A side thinner than the set depth leaves that side of the reference where it is, because its signed price, the average of a few orders or 0 or 1 USDC for an empty side, isn't the venue's price at depth. The update still sets the stored `readAt`, moves the other side if that side is at the set depth, and raises the market's odds in the bound (below). So an empty or thin side can't drag the reference toward 0 or 1, and once the side refills near its old price, honest updates are in band again at once. If the venue's price moved while the side was thin, the reference catches up as after a real jump (below).
- **First price.** A new event market has no reference. Its first reference is set by two valid updates at the set depth, signed by two different approved relayer keys, whose bids are within 1¢ of each other, whose asks are within 1¢ of each other, and whose `readAt`s are at most 60 seconds apart. The reference takes the second update's bid and ask, and the stored `readAt` its `readAt`. Until then, the program keeps the newest such update as a candidate: one at least as new as the candidate, from another key, that agrees with it sets the reference, and any other that is at least as new replaces it. A mark can carry two updates, which the program applies in `readAt` order, so Calder's mark keeper sets the reference on its first mark after listing, from two of its relayers, even when both were read in the same second. Binds and sales are refused with `SourceStale` until the reference is set. So no single key, honest or compromised, can set a market's first price. Each Calder market needs its own two updates, including a second market on a venue market that another Calder market already mirrors.
- **Refused, never clamped.** Nothing trades at a price outside the band, and no trade price is ever moved to the band's edge. Only the reference's own movement is capped. Markouts, which move no money, are the one place an update is held to the band's edge (section 11.6).
- **Real jumps.** After a real jump on the venue, honest updates are outside the band, so trades on the market are refused, while each newer update, at least Calder's mark every minute, moves the reference toward the new price. As long as the market gets an update at least every 2 minutes, which Calder's marks every minute provide, the reference plus the band reach 3¢ + 5¢ per minute past the old price, so a move from 5¢ to 95¢ resumes after (90¢ − 3¢) ÷ 5¢ per minute = 17.4 minutes. Longer gaps slow the recovery, because each step is at most 10¢: with updates 5 minutes apart, the same move takes about 41 minutes.
- **Marks.** A mark whose update is thin or outside the band is recorded as stale for the share price (section 12.7). Its update still moves the reference, on each side at the set depth, and can raise the market's odds in the bound (below).
- **Odds in the tail-risk bound.** For each event market the bound uses a bound bid and ask: the more conservative of the reference bid and ask, after the newest update has moved them, and that newest update's own bid and ask, with a thin side's missing depth counted at the worst price (section 12.7). For each side held, the higher payout probability counts:

  ```
  bound ask = max(reference ask, newest update's ask)
  bound bid = min(reference bid, newest update's bid)
  ```

  So `yes` counts at the bound ask and `no` at 1 − bound bid (section 8.7). An update that is thin or outside the band still raises the market's odds in the bound at once, so the drift rule sees a real jump at the next mark instead of after the band catches up. A newer update can never lower the odds below the reference's, which moves at most 5¢ per minute. The bound bid and ask price nothing: trades and the share price use only updates at the set depth inside the band. The cost is that a forged update can raise the bound on many markets at once and trigger top-ups, which come before queued withdrawals (section 8.7), until the next honest mark about a minute later.
- **Markouts** are posted after the fact and checked against their fill (section 11.6). A markout's update doesn't have to be newer than the stored `readAt`. Its band is centred on the bid and ask of the fill's own update, the one that priced the fill, with m the minutes from the fill's `readAt` to the markout's. An update outside that band, or thin, isn't refused: the markout takes each side at its signed price, a side with no orders at its value at the fill, and then holds each of the bid and ask to the band's edge. A markout never moves the reference or the stored `readAt` and doesn't change the bound bid and ask, so a markout dated ahead of the clock can't make the market's honest trades and marks fail the forward rule. Marks already follow the venue every minute.

- Traders can buy and sell either outcome:

```
buy yes  = ask + markup + exposure spread
buy no   = 1 − bid + markup + exposure spread
sell yes = bid − exposure spread
sell no  = 1 − ask − exposure spread
markup   = min(max(1¢ per share, 2% of buy-side price), (1 − buy-side price) ÷ 2)
```

- The buy-side price (the ask for `yes`, 1 − bid for `no`) takes the place of fair odds. The markup is computed on it (section 8.4), the tail-risk bound uses it from the bound bid and ask above (section 8.7), and marks value claims at it (section 12.7), so the book doesn't understate what it owes.
- **Refusals.** A quote, bind or sell is refused with `SourceStale` if it carries no valid relayer update for the market at most 30 seconds old, if its update is older than the newest one seen on the market or outside the relayer move limit, or if the market's first price isn't set yet. One where either side of the venue's book is thinner than the set depth is refused with `DepthTooThin`.
- The exposure spread widens as the vault's exposure on the market's correlation tag grows toward the tag cap (section 9.6), rising linearly from 0 to 1¢ per share as it approaches the cap (proposed).
- A buy is never priced below the venue's ask for `yes` or 1 − bid for `no`, and a sell never above the bid for `yes` or 1 − ask for `no`.
- A trader can carry any valid update up to 30 seconds old that is at least as new as the newest one seen on the market, so they can act on prices that are a few seconds behind the venue. The 30-second limit keeps that window bounded, and once a newer update has been seen, older ones are refused.
- **What the program can't check.** The program checks who signed an update, for which market and when, and how far its bid and ask are from the market's reference, but not that they match the venue. A compromised relayer key can sign any price, and the program accepts it in binds, sales and marks when it is within the relayer move limit. With marks carrying its updates, the key can also walk the market's reference at 5¢ per minute, and the prices it gets used along with it: from a 90¢ ask down to 1¢ in about 17 minutes, letting traders buy `yes` cheaply on the way, or from a 5¢ bid up to 98¢ in 18 minutes, letting holders sell `yes` near 1 USDC. It can't set a new market's first price alone, because that takes two keys. A forged mark misstates what the vault owes on the market, and so the share price for deposits and withdrawals (section 12.7). The app's authorization doesn't help, because the app sees the same relayed price, and sales and marks need no app approval.
- **What limits a forged price.** No single step can move a market's reference by more than 10¢ or price an update more than 13¢ from it, even after an outage or on a new market. The move limit slows a compromised key down but doesn't stop it. Counting T from the market's last update before the forged ones, the key can move the prices it gets used on one market by up to 3¢ + 5¢ × T minutes: 28¢ in 5 minutes, 53¢ in 10 and 78¢ in 15. It can do this on every event market at once. Ending the damage depends on the guardian suspending the key, which takes effect at once (section 17.1), while removing a key from the registry takes the 3-day timelock. The launch trust model assumes monitoring that alerts when a market's reference moves away from the venue's own book, and a guardian response target of suspending the key within 15 minutes of an alert (proposed, section 17.3). After the suspension, honest updates pull the reference back at the same 5¢ per minute, and trades wait until those updates are in band again. Binds are also limited by the per-market check, the 0.25% per-market cap on LP allocation, the 1% tag cap and the per-app cap (sections 8.7 and 11.3). A sale pays at most 1 USDC per share held, so one market's sales can pay out up to its `yes` and `no` payouts together, about twice what the per-market check allows for one side. Beyond the sold shares' own premiums, each app's backing pays first (section 12.4), and the relayer's bond is at stake (section 9.7). The emergency pause doesn't help, because it stops only binds and renewals.

Why the bid and ask, averaged over depth: on a thin book the mid is not a price anyone can trade at. In a sample of 3,196 open markets pulled through Jupiter Prediction, 27.5% of the Polymarket-sourced markets and 23.1% of the Kalshi-sourced ones had no two-sided quote, and median `yes` spreads in the bottom volume quartile were 2¢ and 4.8¢. Papertrade lost $1.28M in October 2026 by pricing from the instantaneous order-book mid ([`research/solana-evidence.md`](research/solana-evidence.md)). Buying at the ask and selling at the bid means nobody can buy from Calder below the venue's price and sell back above it, and averaging over depth stops one small order at the top of the venue's book from setting Calder's price.

### 9.5 Trading close and venue changes

- Trading closes at the primary venue's close time, or earlier where the outcome could become known before it. For example, a scheduled sports event closes at its start time.
- Live in-play markets are not underwritten.
- At trading close, buys and sells stop and the market becomes `expired` until it settles.
- **Changes after listing.** Approved resolvers post any change the primary venue makes to a listed market's rules or close time. Any such change makes the event market reduce-only until it settles: claims can be sold, but nothing new can be bought. An earlier close time applies at once. A later close time doesn't extend Calder's trading close. If the rule change is material, the resolution council can void the market, and claims are refunded at cost (section 9.8). A material change is a change to the resolution source, the outcome definition or the conditions for `yes`, or a change of more than 24 hours to the close time (proposed).

### 9.6 Underwriting, backing and caps

- Event claims have one price (sections 8.4 and 9.4) and sit in the same claim book as binaries (sections 8.5 to 8.7). The tail-risk bound sets only how much the book locks. A bind is refused with `TailRiskLimit` if the book would fail its bound or the market fails the per-market check (section 8.7). In the rare outcome worse than the 1% level, which is possible only once the book isn't fully locked, the book's winners are paid pro rata. Quotes disclose this as `shortfallChance`.
- Markets with different tags are independent, so this is where the bound saves capital: about $1.48 of claims per reserve dollar on 10 markets at 5%, and about $7.7 on 100 independent markets at 2% (section 8.8). Small books are fully locked.
- The app's backing takes first loss on its event markets, as for other market types (section 12.4). Event markets get 0.5 of LP allocation per dollar of backing, the Tier 3 ratio (section 11.1).
- Caps, measured on LP allocation: each event market at most 0.25% of the vault, and all markets with one correlation tag, across every app, at most 1% of the vault (section 11.3).
- **Fill size.** At full lock, each share of a 5% claim locks 94¢. At the event ratio of 0.5, two thirds of that is the app's backing used and one third (about 31.3¢) LP allocation. So for each $1M of vault, the 0.25% per-market cap (2,500 of LP allocation) allows about 8,000 shares of a 5% claim. A 100K-share order needs about 31,300 of LP allocation, so about a $12.5M vault, and about 62,700 of the app's backing.

### 9.7 Resolution and disputes

1. When the primary venue's result is final, an approved resolver posts it on-chain: `yes`, `no`, or, when the venue splits the result, the fraction each `yes` share pays. Final means Polymarket's resolved status, after UMA's resolution process has finished, and Kalshi's settled status. In a split, each `yes` share pays that fraction and each `no` share pays the rest: a 50-50 result pays 50¢ on `yes` and 50¢ on `no`. If no resolver has posted a result within 7 days of the venue's close, the resolution council posts it once the venue's result is final (proposed). Until the result is posted, the market stays `expired`.
2. A 24-hour dispute window starts. Anyone can dispute the posted result by posting a dispute bond, and the market becomes `disputed`.
3. The resolution council checks the posted result against the primary venue's published result. The council has 5 seats, Calder holds 2 of them (proposed, section 24.2), and a decision needs a majority, so Calder can't decide a dispute alone. It decides within 72 hours of the dispute (proposed). The council doesn't judge the event. It only checks whether the relay matches the venue's published result, which keeps its role narrow and lets anyone check its decisions.
4. If the relay was wrong, the resolver's bond is cut and paid to the disputer, the dispute bond is returned, and the market settles on the venue's published result. If the dispute fails, the dispute bond goes to the resolver and the market settles on the posted result.
5. If the window passes without a dispute, a keeper settles the market and it becomes `settled`. Claims can then be redeemed.

If the venue hasn't resolved the market within 60 days of its close, the event market becomes `void` and claims are refunded at cost (proposed, section 9.8).

Calder's settlement is final. If the venue changes its result after the event market has settled on Calder, Calder doesn't reopen the market.

A split result never pays more in total than the larger side would, so the tail-risk bound, which counts only `yes` and `no`, and the premiums held still cover it.

Relayers post a bond too. The council can cut a relayer's bond only on a checkable trigger (proposed): a signed bid more than 2¢ above the highest price the venue traded at, or a signed ask more than 2¢ below the lowest, within 5 minutes either side of the update's `readAt`. If the venue has no trades in that window, the bond isn't cut. An honest depth-averaged bid sits at or below the venue's best bid, and an honest ask at or above its best ask, while trades happen between the two. So an honest update trips the trigger only if every trade in the window was more than 2¢ below its bid, or every trade more than 2¢ above its ask, which takes a move of more than 2¢ and no trades near `readAt`. Anyone can check the trigger from the venue's public trade data. Resolver and relayer bonds are each the larger of 25,000 USDC or 0.5% of the vault, and the dispute bond is 500 USDC (proposed, section 24.2).

### 9.8 Void markets

If the primary venue voids the market, the resolution council voids it after a material rule change on the venue (section 9.5), or the venue hasn't resolved it within 60 days of its close (section 9.7), the event market becomes `void`. Each claim is refunded at cost: what was paid for the shares still held. Trading fees aren't refunded. Refunds are paid from the market's premiums. A share's premium is held until the market settles, unless the share is sold, and then it pays only that sale (sections 8.5 and 12.4). So the premiums held are always what was paid for the shares still held, and refunds can always be paid.

### 9.9 Selling and redeeming

- **Sell (`claim.sell`):** before trading close, a `yes` claim can be sold back at the relayed bid and a `no` claim at 1 − ask, minus the exposure spread, computed on-chain (section 9.4). As for binaries, selling needs nothing signed by Calder and no app approval, and the proceeds are paid first from what was paid for the sold shares, then through the app's ledger, never from the premiums of shares still held (section 12.4). The transaction must carry a relayer update at most 30 seconds old that passes the forward rule and the relayer move limit, and both sides of the venue's book must meet the set depth. After a real jump on the venue, sales wait until the market's reference has followed the venue to within the band (section 9.4).
- **Redeem (`claim.redeem`):** after settlement, winning claims receive 1 USDC per share, less any pro-rata cut, and losing claims receive nothing. In a split result, each share receives its outcome's fraction, less any pro-rata cut. In a void market, claims receive their cost.
- **Fees:** Calder's event trading fee is 0.5% of the cost when buying and of the proceeds when selling. The app fee is added on top. Redeeming has no fee.

### 9.10 Legal

Event contracts are regulated in some jurisdictions, notably the US. Apps restrict access in their own regions, as Jupiter Prediction already blocks US and South Korean IP addresses. The approved category list leaves out the riskiest categories.

---

## 10. Oracle and market hours

### 10.1 Price validity

Every perp and binary trade, close, renewal, collateral change and liquidation reads a fresh Pyth price:

| | Tier 1 | Tier 2 | Tier 3 |
| - | - | - | - |
| Max price age | 5 s | 5 s | 5 s |
| Max confidence ÷ price | 0.2% | 0.5% | 1% |

Each price update must also be:

- fully verified, at the Pyth Solana receiver's full verification level;
- at least as new as the last update Calder used for that feed. Calder stores the last publish time per feed and refuses an older update, so nobody can act on an older price by submitting an older update.

A price that fails any of these checks is not valid, and the quote or action is refused with `StaleOracle`. Binary settlement reads a fully verified TWAP update instead (section 8.9). Markouts read a past price by design, so they follow their own timing rule and don't move the feed's last publish time (section 11.6).

This per-action check is the only rule for stale prices. A market's status doesn't change when prices stop arriving (section 6.6). Each action that needs a price is refused until a valid one arrives, so nobody can trade or be liquidated against a price that might be wrong.

Event markets don't read Pyth. Their buys and sells carry a relayer update at most 30 seconds old, at least as new as the newest one seen on the market and within the relayer move limit (section 9.4). A trade without one is refused with `SourceStale`, and the market doesn't pause.

### 10.2 Market hours

Each feed carries a trading schedule in the registry (for example US equity hours for stocks, the FX week for currencies). Crypto feeds trade around the clock.

Outside the schedule the market is `closed`:

- quotes are refused with `MarketClosed`;
- covers can't change;
- liquidations wait.

When the market reopens, liquidations run at the first valid price. If the price has gapped past a position's liquidation price, the loss beyond its collateral goes through the loss order (section 12).

For vault valuation while a market is closed, see section 12.7.

---

## 11. Capacity

Capacity counts what each open cover needs set aside:

- a position: its reserve;
- claims: their market's share of the claim book's lock (section 8.7), refreshed at every mark.

### 11.1 Capacity per app and market

An app's backing supports a larger LP allocation, scaled by tier:

```
LP allocation = backing × tier ratio
tier ratio: Tier 1 = 2, Tier 2 = 1, Tier 3 = 0.5, event markets = 0.5
capacity      = backing + LP allocation
```

With 10,000 of backing behind a Tier 1 market, the LP allocation is 20,000 and capacity is 30,000 of reserves.

An app with markets in several tiers shares one backing pool across them. Each dollar of capacity a market uses (a position's reserve or a claim market's share of the lock) takes 1 ÷ (1 + ratio) of a dollar of backing (one third in Tier 1, one half in Tier 2, two thirds in Tier 3 and in event markets), and the rest of that dollar comes from the LP allocation, within the market's cap (section 11.3).

The program checks this invariant at every bind and renewal:

```
backing used = Σ (reserve or share of the lock) ÷ (1 + effective ratio), over all of the app's markets
backing used ≤ the app's backing
```

A bind or renewal that would break it is refused with `CapacityExceeded`. The effective ratio is the tier ratio until the app's flow score is active (below). An app on starting capacity has no backing and uses the limits in section 11.2 instead. A claim also has to pass the per-market check at bind: its market's largest payout minus that market's premiums must fit within the app's available backing plus the market's cap on LP allocation (section 8.7).

For claims, the backing part of a market's share is capacity accounting. It limits how much risk the app can add, and the app's backing takes its markets' losses first (section 12.4). The shared reserve still holds the whole lock in LP money, because app backing is left out of the tail-risk bound (section 8.5). On the ten-market event book in section 21.2, taken as the whole claim book, the full lock would be 9,400 and the book's lock is 6,757. About 4,505 of the lock is Tally's backing used and about 2,252 is LP allocation, while the shared reserve holds the whole 6,757.

When the flow score is active (section 11.6), the tier ratio is multiplied by the app's flow multiplier. The result is the market's effective ratio, which backing used, the fee split, the blended cut and the fee reserve limit all use (section 12.2).

### 11.2 Starting capacity

An app that has never posted backing can carry up to 2,000 USDC of capacity, carried entirely by LPs. This lets a new app integrate and build trade history before anyone backs it.

- Starting capacity covers perps and binaries on Tier 1 feeds only. Event markets and markets on Tier 2 and Tier 3 feeds need backing.
- All apps on starting capacity together can use at most 0.5% of the vault (proposed). A bind that would pass this ceiling, or an app's 2,000, is refused with `CapacityExceeded`.
- An app on starting capacity has no backing to use up, so it is exempt from the reduce-only rule for apps whose backing is used up (section 11.4). The 2,000 limit and the overall ceiling bound it instead.
- An app on starting capacity has no backers, so its backers' cut is 0. Its fee reserve limit is 5% × 0 of backing × the ratio, which is zero, so its fee reserve takes nothing, and the whole remainder of its fees after the protocol's 10% goes to LPs. Its blended cut is 0 too, because it uses no backing, so its trading results go to LPs (section 12.2).

### 11.3 Caps

| Cap | Limit |
| - | - |
| LP allocation per market | Tier 1: 2%, Tier 2: 1%, Tier 3: 0.25%, event markets: 0.25% of the vault |
| LP allocation per feed for binaries | All binaries on one feed together, across every app: at most the per-market cap of the feed's tier (proposed) |
| LP allocation per correlation tag | 1% of the vault, across all event markets with that tag in every app |
| LP allocation per app | 10% of the vault. A program constant, which changes only through a timelocked program upgrade (section 17.1). |
| Starting capacity | 2,000 USDC per app, and 0.5% of the vault (proposed) across all apps on starting capacity (section 11.2) |
| Vault-wide reserves | 50% of the vault, counting every feed's net worst case for positions plus the shared reserve for claims, counted at no less than the lock (section 11.5) |
| Net size per feed (perps) | The feed net cap in the registry |

A trade or renewal that would break any cap is refused with `CapacityExceeded`.

### 11.4 When backing changes

- When backing shrinks (through losses or withdrawals), new covers get less LP money, because the allocation follows the formula above.
- Existing positions keep their reserves. Claim markets' shares of the lock are refreshed at every mark (section 12.7). Where an app's backing no longer covers the backing part of its covers (for example because its markets' shares grew), the app takes no new risk until it has free capacity again. The shared reserve holds the whole lock in LP money either way (section 8.7).
- A renewal counts as new risk: its new reserve needs free capacity under the formula at the time of renewal (section 7.6).
- When an app's backing is used up, its markets become reduce-only. They leave reduce-only when backing is back above a minimum (proposed 1,000 USDC), through later trading gains or top-ups. Apps on starting capacity are exempt (section 11.2).
- New backing raises capacity immediately.

### 11.5 Netting: gross for apps, net for the vault

Each app's capacity counts its full (gross) exposure, because each app's backing covers its own traders' wins. A claim market's share of the lock already reflects how the claim book spreads its risk (section 8.7). Netting makes LP capital go further. It doesn't give apps extra capacity.

The vault counts its reserves on net:

- **Perps:** each feed's net worst case, across every app (below).
- **Claims (binary and event):** the claim book's shared reserve, counted at no less than the lock. The shared reserve must hold at least the lock, but while the book drifts it holds less until a top-up refills it (section 8.7), and the vault counts the lock either way, so withdrawals and new risk can't take capital the top-up needs. The tail-risk bound already nets offsetting claims. `yes` and `no` claims in one event market offset because they can't both win, and the bound combines them into one payout using the conservative rule in section 8.7. Claims with the same expiry on one feed combine exactly (section 8.6).

```
vault reserves = Σ over feeds of the net worst case + max(shared reserve, lock)
```

Positions and claims are added, never netted against each other. The vault-wide 50% cap (section 11.3), utilization for the borrow rate (section 7.5) and free capital for withdrawals (section 14.1) all use this total.

**Net worst case per feed.** When longs and shorts on one feed entered at different prices, both sides can be owed at the same price, so the larger of the two sides' reserves can understate what the vault owes. For each feed the program keeps:

```
Q_L = total quantity of all open longs
Q_S = total quantity of all open shorts
a   = lowest entry price among open longs
b   = highest entry price among open shorts
R_L = total reserves of all open longs
R_S = total reserves of all open shorts
```

Every long entered at or above a and every short at or below b, and no position is owed more than its reserve. So at a price P, where x⁺ means max(x, 0):

```
longs owed at P   ≤ min(R_L, Q_L × (P − a)⁺)
shorts owed at P  ≤ min(R_S, Q_S × (b − P)⁺)
net worst case    = the largest sum of the two, at P = a, a + R_L ÷ Q_L, b − R_S ÷ Q_S and b
```

Both bounds are piecewise linear in P, so their sum is largest at one of these four prices. If a feed has positions on one side only, its net worst case is that side's total reserves. When every long entered at or above every short (a ≥ b), longs and shorts are never owed at the same price, and the net worst case is the larger side's reserves, as when all entries coincide.

Example on SOL with a 50% max move. A short of 5 SOL opens at $200 (size 1,000, reserve 500, cap price $100). The price falls to $105, and a long of 10 SOL opens there (size 1,050, reserve 525, cap price $157.50). If the price then rises to $157.50, the long is owed its full 525 and the short still 212.50:

```
Q_S = 5,  b = $200,  R_S = 500
Q_L = 10, a = $105,  R_L = 525

P = a             = $105:     longs 0   + shorts 475     = 475
P = a + R_L ÷ Q_L = $157.50:  longs 525 + shorts 212.50  = 737.50
P = b − R_S ÷ Q_S = $100:     longs 0   + shorts 500     = 500
P = b             = $200:     longs 525 + shorts 0       = 525

net worst case    = 737.50, against 525 for the larger side's reserves
```

The sums Q_L, Q_S, R_L and R_S are exact: every bind, renewal, close (including partial closes and cap closes) and liquidation updates them. The lowest long entry a only moves down while the feed has open longs, even when the long that set it closes, and it resets only when the long side empties. Likewise the highest short entry b only moves up until the short side empties. A stale a or b can only overstate the net worst case, so the bound stays conservative without tracking every entry. The cost is on busy feeds: where one side never empties, a and b keep the most extreme entries since it last did, and once the price has moved far from both, the bound tends to R_L + R_S, the gross sum, so netting fades on the feeds with the most flow. The bound stays safe, so v1 accepts this. Refreshing a and b is deferred to v2 (section 23).

### 11.6 Flow score

The flow score activates once an app has 30 days and 1,000 fills of trade history (proposed). From day one, a keeper job records a markout on-chain for every fill (section 16): how far the fill's value moved 1 second, 10 seconds and 60 seconds after the fill, in the trader's favor, as a fraction of the base the fill's trading fee is charged on:

```
perp markout  = price move in the trader's favor × quantity ÷ size
claim markout = fair value move per share in the trader's favor × shares ÷ cost
```

- **Perps** use the Pyth price, and the base is the fill's size.
- **Claims** use the claim's fair value per share. For a binary it is the fair odds of section 8.2, computed at the fill and again at fill + horizon from that time's Pyth price and time to expiry, with the σ the fill used. For an event `yes` claim it is the midpoint of the bid and ask of the fill's own update, the one that priced it, and at fill + horizon the midpoint of the markout's bid and ask, each held to the band around the fill's update (section 9.4). So an event fill is measured from the price it used, as a perp or binary fill is measured from the Pyth price it used. For `no` it is 1 minus those midpoints. The base is the fill's cost, what it paid for its shares, or for a sale its proceeds, which is what the claim's trading fee is charged on (section 13).
- In the trader's favor means a rise after a buy and a fall after a sale.

**Which price a markout uses.** Let t be the publish time of the Pyth price the fill used, or the `readAt` of its relayer update, and h the horizon. A markout carries a fully verified Pyth update, or a valid relayer update for the market (section 9.4), exempt from the on-chain freshness limits and the forward rule. A relayer update outside the band around the fill's update, or thin, isn't refused. The markout takes each side at its signed price, which for a thin side is the average of the orders found, and a side with no orders at its value at the fill, and then holds the bid and ask to the band's edge (section 9.4). A markout never counts missing depth at the worst price: that rule keeps marks from understating what the vault owes (section 12.7), but in a markout it would show a move the venue's price didn't make. So a fill followed by a large move still counts, and a forged markout can't go beyond the band. Its publish time or `readAt` must be at or after t + h and at most 1 second later (proposed). The program checks this against the fill's recorded t, not the clock, so a markout can be posted after the fact. A relayer signs only books it reads live, so an event markout's update has to be read within that second, but it can be posted later.

- **The closest update wins.** A fill's markouts can be posted until 10 minutes after t + h. Until then, anyone can replace a recorded markout with one whose update is closer to t + h, and the program refuses one that isn't closer. When the 10 minutes end, the closest markout posted is final, so the first poster can't pick the update in the tolerance that suits it. Updates with the same publish time or `readAt` count as equally close, and the one recorded first stays, so a poster can choose only among updates that share the same second.
- **Missing markouts.** A fill with no markout for a horizon when its 10 minutes end is left out of the score for that horizon. A thin venue book or a large move at t + h doesn't leave a fill out, because its markout takes a thin side at its signed price and is held to the band instead. Calder's keeper records every fill at launch (section 16), and anyone can post, so an app can't keep its own fills out of the score by not posting them.
- A markout's Pyth update doesn't have to be newer than the last one used for its feed, and doesn't change the feed's last publish time (section 10.1). A markout's relayer update doesn't have to be newer than the newest one seen on the market either, and never moves the market's reference or its stored `readAt` (section 9.4).

Once the score switches on, it uses the average 60-second markout of the app's fills to set two things, each on a straight line between two ends (proposed):

- a capacity multiplier, applied to the tier ratio: 1.5× when the average markout is at or below 0, falling to 0.5× when it is at or above the market's fee rate;
- a fee adjustment per app, on the same line: −25% of Calder's trading fee at or below 0, rising to +50% at or above the market's fee rate.

The market's fee rate is the rate its trading fee charges on the markout's base: the tier's trading fee for perps and binaries, and the 0.5% event trading fee for event markets (section 13). For an app with markets in more than one tier or market type, each fill's markout is divided by its own market's fee rate before averaging, and the line runs from 0 to 1 instead.

Because a claim's markout is a fraction of its cost, a small move on a cheap claim counts for a lot: on a 6¢ claim, a move of 0.03¢ per share already reaches the 0.5% event fee, against 0.5¢ if markouts were measured on the payout, 16.7× apart. Before the score activates, `sim/` checks where binary and event apps' average markouts fall on this line (section 24.1, point 11).

Apps whose traders systematically win quickly (toxic flow) get less capacity and pay more. Apps with uninformed retail flow get more capacity and pay less. The approach follows Cartea and Sánchez-Betancourt (2025): a broker should price each client's liquidity by the information in its flow. Markouts are on-chain and public.

---

## 12. Accounting and loss order

Each app keeps one ledger across all its markets: the backing its covers use, the app's fee reserve, its LP allocation, and how much each layer has covered in past losses. Each app's backing is one pool across that app's markets, and each market still has its own caps (section 11.3), which limit how much of the vault one market can put at risk.

### 12.1 Two kinds of income

- **Fees** (trading fees and borrow fees) are always distributed. They can't be negative.
- **The trading result** (traders' losses minus traders' wins, plus claim premiums minus claim payouts) can be a gain or a loss.

### 12.2 Fee split

Fees are split by the tier cut of the market they were earned in:

```
protocol          = 10% of fees
fee reserve       = 10% of fees, until the app's fee reserve holds its limit
fee reserve limit = 5% × the app's backing × weighted ratio
weighted ratio    = Σ (capacity used × ratio) ÷ Σ capacity used, over the covers counted
remainder         = fees − protocol − fee reserve
first-loss bonus  = 1.25
backers' cut      = min(90%, first-loss bonus × the market's backing share of capacity)
backers           = remainder × backers' cut
LPs               = remainder − backers
```

A market's backing share of capacity is 1 ÷ (1 + ratio) (section 11.1). Throughout this section, a market's ratio is its effective ratio: the tier ratio, times the app's flow multiplier once the flow score is active (sections 11.1 and 11.6). The fee reserve is per app: it fills from fees earned in any of the app's markets, and once it holds its limit, its 10% joins the remainder.

**The 90% cap.** Backers' cut is at most 90%, so LPs always keep at least 10% of the remainder, whatever the first-loss bonus and the flow multiplier. At 1.25 the cap binds only on Tier 3 and event markets of an app whose flow multiplier is below about 0.78. At the 0.5× end, an event app's effective ratio is 0.25, its backing share 0.8, and its backers' cut 90% instead of 1.25 × 0.8 = 100%. An app on starting capacity has no backers, so its backers' cut is 0, and the whole remainder of its fees goes to LPs (section 11.2).

**Fee reserve limit.** The weighted ratio is the capacity-weighted average effective ratio of the capacity the app's markets use. It is measured when fees are split, over the app's open covers plus the cover that earned the fee, as it stood just before it closed, like the blended cut below. If those covers use no capacity, it is the ratio of the market where the fee was earned. An app on one tier gets that tier's ratio, so SolPerps' limit is 5% × 10,000 × 2 = 1,000 (section 21.3). An app whose markets use 90% of their capacity in Tier 3 and 10% in Tier 1 has a weighted ratio of 0.9 × 0.5 + 0.1 × 2 = 0.65, so 10,000 of backing gives a limit of 5% × 6,500 = 325. The limit moves as covers open and close. When it falls below what the fee reserve holds, nothing is taken out, and the reserve stops filling until it is below the limit again.

| | Tier 1 | Tier 2 | Tier 3 | Event markets |
| - | - | - | - | - |
| Backing share of capacity | 1/3 | 1/2 | 2/3 | 2/3 |
| Backers' cut (× 1.25, flow multiplier 1) | 41.7% | 62.5% | 83.3% | 83.3% |
| LPs' cut | 58.3% | 37.5% | 16.7% | 16.7% |

The 1.25 is the first-loss bonus: LPs pay it to backers for losing first. With it, a backer earns 1.25× the market's average fee per dollar in every tier, and an LP earns less (0.875× in Tier 1, 0.75× in Tier 2, 0.5× in Tier 3 and event markets), as long as the 90% cap doesn't bind. The worked examples round Tier 1 to 42%. The value is proposed, and is confirmed before launch from simulated returns (section 24.1, point 10).

Trading results are netted on the app ledger across all its markets, so they are split by one blended cut for the whole app (proposed):

```
backing used       = Σ (reserve or share of the lock) ÷ (1 + ratio), over the covers counted
capacity used      = Σ (reserve or share of the lock), over the covers counted
LP allocation used = capacity used − backing used
blended cut        = min(90%, first-loss bonus × backing used ÷ capacity used)
```

The blended cut is measured when a result is split. The covers counted are the app's covers open at that moment plus the covers that produced the result, each as it stood just before it closed, settled or was sold: a position at its reserve, and a claim market at its share of the lock at its last mark. So a result always counts the covers that produced it, even when none of the app's covers are still open. If the covers counted use no capacity, for example when the only one is a claim market whose share of the lock was zero, the result is split by the tier cut of the market where it arose (the table above). At a flow multiplier of 1, an app with only event markets has a blended cut of 83.3%, an app with only Tier 1 markets 41.7%, and a mix falls in between. An app on starting capacity uses no backing, so its blended cut is 0, and so is its fallback cut when the covers counted use no capacity.

App fees go to the app and are not part of this split.

### 12.3 Trading gains

A trading gain anywhere in the app is used in this order:

1. repay LPs for losses they covered earlier, in any of the app's markets;
2. refill the app's fee reserve for losses it covered;
3. repay backers for losses they covered;
4. split the rest between backers and LPs by the blended cut (section 12.2).

Gains in one market repay losses in the app's other markets before anything is split. The protocol takes no share of trading gains.

### 12.4 Trading losses and the loss order

A trading loss anywhere in the app is paid in this order:

1. the losing traders' margin: their collateral for positions, and the market's premiums for claims;
2. the app's backing;
3. the app's fee reserve;
4. LPs: from the reserves set aside for positions, and from the shared reserve for claims;
5. only in the claim book's worst-1% case, when the shared reserve runs out, a pro-rata cut of the book's winners.

- **Reduce-only** starts when step 2 is used up (section 11.4).
- **Positions and fully locked claims are never cut.** A position's reserve is set aside in full at bind (section 7.2), and a fully locked book holds every claim's payout minus its premium (section 8.5). Step 5 can reach only claims in a book that isn't fully locked, and the tail-risk bound keeps its chance at or below 1% (section 8.7).
- **Losses never cross apps.** One app's losses never draw on another app's backing or fee reserve. The one exception is the claim book: claims across every app share the shared reserve by design, so in step 5 every winner in the book is cut by the same fraction.
- **Per-market caps still limit concentration.** Each market's cap on LP allocation (section 11.3) limits how much LP allocation its covers can use when they bind, and the per-market check keeps each claim market's largest payout minus its premiums within its app's available backing plus that cap (section 8.7). The caps don't limit a market's losses. Once other markets have used the app's backing, one market's losses can reach LPs beyond its own cap. For example, take an app with 10,000 of backing and two Tier 1 markets with 15,000 of reserves each, 10,000 of each being LP allocation, and leave out the fee reserve. If market A's traders win 15,000 first, backing pays 10,000 and LPs 5,000. If market B's traders then win 15,000, LPs pay all of it, above B's 10,000. For an app with only positions, LPs' losses stay within the LP allocation its positions use across the app, here 20,000. For claims in a book that isn't fully locked, they can reach the whole shared reserve.
- **Premiums are held** until each market settles, except that a sold share's premium pays its own sale (below). So a void market's refunds can always be paid from them (section 9.8), and refunds never reach the app's backing or LPs.
- **Claim sales are paid first from the sold shares' own premiums.** When a claim is sold back (sections 8.10 and 9.9), what was paid for the sold shares leaves the market's held premiums and pays the proceeds first, as step 1 does for a loss. A sale of part of a claim releases its cost pro rata to the shares sold. If the proceeds are larger, the app ledger books the difference as a trading loss at once and pays it from steps 2 to 4: the app's backing, then its fee reserve, then LPs through the shared reserve. If they are smaller, the difference is a trading gain at once (section 12.3). A sale never draws on the premiums of shares still held, so the premiums held always equal the cost of the shares still held. For example, Alice buys 1,000 `yes` at 6¢ and Bob 1,000 at 51¢, so 570 of premiums are held. Alice sells at 49¢: her own 60 pays part of her 490, the app's backing (or the next layers) pays the other 430, and Bob's 510 stays held. If the venue then voids the market, Bob's 510 is refunded from it. A round trip pays its sale from its own premium too, so churn on a long-dated market doesn't use up the app's backing while premiums wait for settlement.

**Why one ledger per app.** With one ledger per market, a one-shot claim market left its backers with almost none of the edge, or with a negative expected result. Backers paid each loss in full and kept only their cut of each gain. On one-sided flow (every buyer on one outcome), their expected result per share was:

```
backers' expected result per share = cut × (1 − p) × (p + m) − p × (1 − p − m)

event market at 5%, cut 83.3%, m = 1¢     ≈ +0.05¢ of a 1¢ edge
event market at 50%, cut 83.3%, m = 1¢    ≈ −3.25¢
Tier 1 binary at 50%, cut 41.7%, m = 1¢   ≈ −13.9¢
```

p is the fair odds and m the markup. With one ledger, gains anywhere in the app repay LPs, the fee reserve and then backers for losses anywhere in the app before any split (section 12.3). Across many markets, backers then earn their cut of the app's net trading result.

### 12.5 Price gaps: each app's backing covers its own traders' wins

When a price gaps past a position's liquidation price, the trader can't cover the full loss. Their app's ledger simply collects less: for example 497.50 instead of 625 (section 21.1, path E). The shortfall is income that never arrived, not a payout, so it isn't charged to their app's backing.

The winners on the other side are paid in full, by their own app's ledger, through its loss order. Each app's backing covers its own traders' wins.

### 12.6 Why pro rata

When winners must be cut (step 5), every winner in the claim book is cut by the same fraction. Chitra (2025) shows that pro-rata loss sharing is the unique rule that is monotone, scale-invariant and Sybil-resistant. Hyperliquid's queue-based auto-deleveraging over-cut winners by $45M to $52M on 10 October 2025. The cut can run only for claims in a book that isn't fully locked: positions and fully locked claims have their payouts set aside at bind, and the tail-risk bound keeps the chance of a cut at or below 1% (section 8.7).

### 12.7 Vault value and marks

- Keepers mark every market every minute: the current value of its open covers, its share of borrow fees owed, from the borrow index and counted without moving funds (section 7.5), how its open trading result falls through its app's loss order and, for claim markets, its share of the lock (section 8.7). Perps and binaries are marked from Pyth, and event markets from a signed relayer update carried in the mark, as for trades (section 9.4).
- At each mark, keepers also refresh the claim book's pᵢ and risk sums and each market's share of the lock, and apply the drift rule: if the book fails its bound, new claims are refused with `TailRiskLimit` and a keeper tops up the shared reserve from free LP capital until it passes (section 8.7).
- **Thin venue books.** A trade can't use a relayer update thinner than the set depth (section 9.4), but a mark can, so a market whose venue book thins out after its claims were bought is still marked. The mark counts the missing depth at the worst price, 1 USDC per share on the ask and 0 on the bid, where D is the set depth:

  ```
  ask used = (ask × askDepth + 1 × (D − askDepth)) ÷ D
  bid used = (bid × bidDepth) ÷ D
  ```

  A relayer signs a side with no orders as a bid of 0 or an ask of 1 USDC with a depth of 0 (section 9.4), so the formula gives the worst price for it. The depth-adjusted prices are the newest update's in the market's bound bid and ask (section 9.4), so the market's pᵢ can only overstate what the book owes, and the drift rule still sees its odds move. A side thinner than the set depth leaves that side of the market's reference unchanged, and a thin update can't price a trade (section 9.4), so one small order on a thin side can't set Calder's prices or drag its reference. For the share price the mark counts as stale (below), because prices that overstate what the vault owes would let deposits buy shares cheaply. Markouts don't count missing depth at the worst price: they take a thin side at its signed price (section 11.6).
- **Relayer move limit.** An event mark's update must be at least as new as the newest update seen on the market (section 9.4). A valid newer update outside the relayer move limit gives a stale mark: its prices don't value the market for the share price, but it moves the market's reference toward it by at most the reference step, and it raises the market's odds in the bound wherever they are higher than the reference's (section 9.4). After a real jump on the venue, the market counts as stale (below) until the reference has followed the venue to within the band, about 17.4 minutes for a move from 5¢ to 95¢, while the bound counts the new odds from the first mark after the jump.
- The vault's share price uses every market's latest mark. A mark is stale when it is older than 2 minutes, when it is an event mark from a book thinner than the set depth, or when it is an event mark whose update was outside the relayer move limit. A stale mark counts at its worst case for whoever is entering or leaving the vault, so deposits and withdrawals never have to wait for a mark, and neither can take value from the LPs who stay:
  - **Withdrawals** count a stale market at its largest possible loss: every open position owed its full reserve, or a claim market's larger side paid in full less its premiums, passed through its app's loss order. A missing mark can't overstate what a leaving LP receives. Because anyone can process the queue (section 16), a request can carry a minimum amount: a request that would be paid less is skipped and stays queued until it would be paid at least that, so a leaving LP doesn't have to take the worst case at a moment someone else picks. An LP can also cancel a queued request, so a market that stays stale, such as one whose venue book stays thin, can't keep its shares locked (section 14.1).
  - **Deposits** count a stale market at its largest possible gain (proposed): every open position losing its whole collateral, or a claim market keeping its premiums with nothing owed, passed through its app's ledger (section 12.3). A deposit made during a relayer or Pyth outage can't buy shares cheaply and then gain when the marks return.

  While every mark is fresh, deposits and withdrawals use the same share price. Backing deposits and withdrawals for each app use the same rule.
- Markets outside trading hours are valued at their last price minus a tier gap buffer, 3% for Tier 1, 7% for Tier 2 and 15% for Tier 3 (proposed), so LP deposits and withdrawals continue over weekends.
- Event claims are marked at the buy-side price, the relayed ask for `yes` and 1 − bid for `no` (section 9.4), with the missing depth counted as above when the book is thin, so the vault never understates what it owes.

---

## 13. Fees

| Fee | Amount | Paid by | Goes to |
| - | - | - | - |
| Calder trading fee | Tier 1: 0.06%, Tier 2: 0.08%, Tier 3: 0.12% of size, on opening and on closing | Traders | Split as in section 12.2 |
| Borrow fee | 0.002% to 0.02% per hour on the position's reserve, by utilization, built up in the borrow index and taken whenever the position is touched (section 7.5) | Positions, from collateral | Split as in section 12.2 |
| App fee | Set by each app, on top of Calder's fee | Traders | The app |
| Renewal fee | The opening fees on the new size: Calder's trading fee and the app fee. No closing fee. | The renewed position, from the profit paid out | As for opening fees |
| Liquidation fee | 0.5% of size, capped at remaining collateral | Liquidated positions | The liquidator |
| Cap close reward | A small fixed amount (proposed 0.25 USDC) | The position's payout | Whoever triggers the close |
| Auto-renewal reward | A small fixed amount (proposed 0.25 USDC) | The profit paid out at renewal | The keeper that renews the position |
| Claim pricing | Calder's margin is in the claim price, for binaries and event markets: the markup and the exposure spread, plus the lag spread for price binaries (section 8.4). The spreads are also subtracted on sells. | Claim buyers and sellers | The app's trading result (section 12) |
| Binary trading fee | The tier's trading fee on the cost when buying and on the proceeds when selling | Claim buyers and sellers | Split as in section 12.2 |
| Event trading fee | 0.5% of the cost when buying and of the proceeds when selling. Not refunded if the market is void. | Claim buyers and sellers | Split as in section 12.2 |

Redeeming a claim has no fee. The app fee is charged on top of Calder's fee for every market type.

Traders who see a price move before the oracle updates win about σ × √lag × √(2/π) of size per fill, where σ is volatility per second (derived in [`research/paper-notes.md`](research/paper-notes.md), from Milionis et al. 2022). Perp trading fees cover this edge. Binaries are covered by the lag spread instead (section 8.4), because a claim's sensitivity to the price grows as expiry nears.

SOL's typical daily move of 5% (section 7.2) is an average absolute daily return, so its daily volatility is about 5% × √(π/2) ≈ 6.3%. That gives an edge of about 0.017% at a 1-second lag and 0.038% at the 5-second max price age, below the Tier 1 fee of 0.06%. A thinner asset with 15% daily volatility and a 5-second lag gives about 0.091%, below the Tier 3 fee of 0.12%. At a 5-second lag the tier fees cover daily volatility up to about 9.9% (Tier 1), 13.2% (Tier 2) and 19.8% (Tier 3). The research notes use 4% daily volatility for SOL, which gives about 0.011% at a 1-second lag.

The event trading fee is a proposed value (section 24.2).

---

## 14. Withdrawals and tokens

### 14.1 Vault shares

- LPs receive vault shares, a standard transferable SPL token.
- Withdrawals wait 24 hours from the request.
- Shares in a withdrawal request are locked until it is paid or cancelled.
- Requests are paid in order from free capital. A request is paid only if the vault's reserves, every feed's net worst case plus the shared reserve counted at no less than the lock (section 11.5), stay at or below 50% of the vault after it is paid. Otherwise it stays queued. While the shared reserve holds less than the lock, claim book top-ups come before queued withdrawals (section 8.7).
- A request is paid at the share price when it is paid, not when it was made, so a withdrawal can't dodge a loss that happens during the wait.
- **Minimum amount.** A request can carry `minAmount`, the least USDC the LP accepts. While any mark is stale (older than 2 minutes, or an event mark from a venue book thinner than the set depth or with an update outside the relayer move limit), stale markets count at their largest possible loss (section 12.7), so without a minimum a request could be paid at that worst case at a moment someone else picks. When the queue is processed and a request would be paid less than its minimum, it is skipped and stays queued in its place, and the requests behind it are still paid in order. It is tried again each time the queue is processed, and is paid the first time it would get at least its minimum, unless its owner cancels it first. Nothing is stored for this beyond the request and its minimum. So whoever processes the queue (section 16) can't make an LP take less than its minimum. Waiting doesn't dodge a loss, because the request is paid at the share price when it is paid and its shares stay in the vault until then.
- **Cancelling.** An LP can cancel its own request at any time before it is paid, and its shares are unlocked. A new request waits 24 hours again. So a minimum can't keep shares locked against the owner's wishes, for example while an event market's venue book stays thin (section 12.7) or after a real loss leaves the request below its minimum. Cancelling doesn't dodge a loss, because the shares stay in the vault and bear it.

### 14.2 Backing positions

- Backers receive a transferable SPL token per app.
- Selling a backing token doesn't remove capital from the app's backing. It only changes who bears first loss.
- Taking capital out of a backing pool waits 7 days, and only backing not used by open covers can leave: the app's backing minus the backing used by its positions' reserves and its claim markets' shares of the lock (section 11.1).
- A backing withdrawal request can carry a minimum amount and can be cancelled before it is paid, with the same rules as vault shares (section 14.1).

---

## 15. Authorization

Each app registers one of two authorities:

- **A program id.** The app's own program calls Calder on-chain and signs each call with its app address: the program-derived address of the app's program id and the seed `"calder-app"`. Only that program can sign for that address. Apps that run their own Solana program use this.
- **A backend signer key.** The app's server signs authorizations off-chain.

**Anyone can register an app.** App registration is permissionless: there is no vote and no approval, by Calder or anyone else. What keeps that safe is how little a new app can do until people back it:

- **A new app is small.** An app that has never posted backing can carry at most 2,000 USDC of starting capacity, only on Tier 1 perps and binaries, and all such apps together at most 0.5% of the vault (section 11.2).
- **Growing takes backing.** Capacity beyond that comes only from backing, at the tier's ratio (section 11.1), and the backing takes the app's losses before LPs do (section 12.4). Backing works as the vote: an app nobody backs stays small.
- **Markets are limited.** Perps and binaries can use only registry feeds, within the tier's and the feed's limits, and event markets only registry venues and categories, each with a listing that passes the listing check (sections 6.5 and 9.1).

**How an app registers.** The wallet that registers an app pays for its account and becomes the app's authority, which can change its settings (section 18.2).

- A backend-signer app is registered by its admin wallet, which names the signer's public key.
- A program-id app is registered by its own program. The registration transaction has to include a call from the app's program to `calder::register_app` (section 19), signed with its app address, and the admin wallet signs it too, as payer and authority. A registration with `program` that the app address hasn't signed is refused with `Unauthorized`. Only the program can sign for its app address, so nobody can register another team's program id first and squat it.
- Each program id can be registered by only one app. A second registration of the same program id is refused with `ProgramAlreadyRegistered`.
- The app's program should make the `register_app` call only when its own admin asks, for example by checking that the admin wallet is the program's upgrade authority. Otherwise anyone could call the app's program and register it under their own wallet.

With a backend signer, `app.authorize(quote, { owner })` produces an authorization. What it binds depends on the cover:

- **Perps:** the quote's market, side, size, collateral and price, and whether auto-renewal is approved.
- **Claims:** the market, outcome, shares and max cost. A claim quote is only a preview and is never signed. The program prices the claim on-chain at bind (section 8.7) and refuses the bind with `SlippageExceeded` if the cost is above the max cost.

Every authorization is also bound to:

- one owner (the trader's wallet);
- one use, through a nonce;
- an expiry, proposed 30 seconds after the quote, or after the app signs it when there is no quote.

Calder verifies the Ed25519 signature on-chain at bind. The new cover's address is derived from the nonce, so a second use of the same authorization fails.

Renewal adds risk, so it needs the app's approval in one of three ways:

- **Auto-renewal, approved at bind.** The app passes `autoRenew: true` to `app.authorize`, and the trader binds with `autoRenew: true`. That one approval covers every later renewal a keeper makes. A bind that asks for auto-renewal with an authorization that doesn't approve it fails with `Unauthorized`.
- **Auto-renewal, turned on later.** The app authorizes the position with `app.authorize(position, { owner, autoRenew: true })`, and the owner passes that authorization to `position.update({ autoRenew: true, authorization })`. From then on it covers every later renewal, as at bind.
- **Manual renewal.** The app authorizes the position instead of a quote: `app.authorize(position, { owner })`. That authorization is bound to the position, its owner, one use and an expiry, and the owner passes it to `position.renew`.

**App closes.** The app that bound a position can close or reduce it without the owner's signature, for its take-profit and stop-loss orders. A backend-signer app signs the close with its signer key, and the signed close carries a nonce and an expiry, so it can be used once and only until it expires. A program-id app's program calls `close`. The payout always goes to the owner, and the app can't do anything else to the position. The owner can turn app closes off, and back on, with `position.update({ appCanClose })` (section 7.8).

Exits, reductions and changes that lower risk never need app approval: close, sell, redeem, add collateral, remove collateral, turning auto-renewal off, and turning app closes off or on. Only opening a cover, renewing a position and turning auto-renewal on do.

---

## 16. Keepers

All keeper jobs are permissionless except publishing volatility at launch, relaying event prices (approved, bonded relayers) and relaying event results (approved, bonded resolvers).

| Job | What it does | Incentive |
| - | - | - |
| Liquidate | Closes positions at or below maintenance margin | 0.5% of size, capped at remaining collateral |
| Close at cap | Closes positions whose closing price reached their cap price | Small fixed reward from the payout (proposed 0.25 USDC) |
| Auto-renew | Renews positions with auto-renewal on once the closing price is 80% of the way from entry to the cap price, if capacity, leverage and profit allow | Small fixed reward from the profit paid out (proposed 0.25 USDC) |
| Mark markets | Marks every market every minute for vault value: claim prices from Pyth or a signed relayer update, the claim book's risk sums and each market's share of the lock. A market whose mark is stale, older than 2 minutes, taken from a venue book thinner than the set depth or from an update outside the relayer move limit, counts at its worst case in the share price (section 12.7). On a new event market, Calder's first mark carries two relayer updates from different keys to set the market's first price (section 9.4). | Run by Calder at launch |
| Record markouts | Records the 1-second, 10-second and 60-second markouts of every fill on-chain, from day one, for the flow score. For 10 minutes after each horizon, a markout with an update closer to it replaces the recorded one (section 11.6). | Run by Calder at launch |
| Top up the claim book | When a mark shows the claim book failing its bound, moves free LP capital into the shared reserve until it passes (section 8.7) | Run by Calder at launch |
| Process withdrawals | Pays queued vault and backing withdrawals when ready, skipping any request that would be paid less than its minimum amount, which stays queued in its place and is tried again each time the queue is processed (section 14.1) | Run by Calder at launch |
| Settle | Posts the 60-second Pyth TWAP and settles expired binaries, after the challenge period when no window ending at expiry passes the checks (section 8.9). Settles event markets once their dispute window has passed. | Run by Calder at launch |
| Check results | Compares each posted event result with the primary venue's published result during the dispute window, and disputes a wrong one by posting the dispute bond | The resolver's cut bond, when a dispute succeeds |
| Publish volatility | Publishes each feed's σ every 5 minutes, within the feed's on-chain bounds, at most 20% from the previous value and 50% from the value 24 hours earlier (section 8.3), and each feed's typical daily move once a week, at most 25% from the previous value (section 7.2) | Permissioned at launch, run by Calder |
| Relay prices | Signs each event market's primary venue bid and ask, each averaged over the set depth, on request. Traders carry the signed update in their transactions, and the program verifies it (pull model, section 9.4). | Approved, bonded relayers. Calder runs the first ones. |
| Relay results | Posts each event market's final result once the primary venue's result is final, including split results, and any change the venue makes to the market's rules or close time. If no result is posted within 7 days of the venue's close, the resolution council posts it (section 9.7). | Approved, bonded resolvers. Calder runs the first ones. |

Calder runs keepers for every job at launch, including liquidations that pay nothing (positions that gapped through their collateral). Marks, markouts, claim book top-ups, withdrawals and settlement pay no reward at launch, because Calder runs them (proposed).

Relayers and resolvers post a bond to be approved: the larger of 25,000 USDC or 0.5% of the vault each, and 500 USDC for a dispute (proposed, section 24.2). A wrong result cuts the resolver's bond. A relayer's bond is cut only on the checkable trigger in section 9.7: a signed bid more than 2¢ above the highest venue trade price, or a signed ask more than 2¢ below the lowest, within 5 minutes either side of the update's `readAt` (proposed). Relayers and resolvers get no reward at launch, because Calder runs them (proposed).

---

## 17. Admin and security

### 17.1 Controls

- **USDC-only collateral.** There is no path to register another collateral token.
- **Approved feeds and venues only.** Perps and binaries can use only feeds in the registry. Event markets can mirror only approved venues and categories, and only approved relayers and resolvers can sign their prices and post their results.
- **Timelock.** Program upgrades, parameter changes and registry changes (feeds, tiers, venues, event categories, relayers and resolvers) go through the admin multisig with a 3-day timelock. Queued changes are public for the full 3 days, and the guardian can cancel any of them before it runs, with two limits: it can't block its own replacement, and it can't cancel a queued removal of a relayer key (Ending a suspension, below). A change to the guardian seat (its members or threshold) that the guardian has cancelled can be queued once more with a 7-day delay (proposed), and the guardian can't cancel that second queue. The 7 days match the wait on backing withdrawals, so LPs and backers can leave before a new guardian takes over. These are mainnet durations. Test networks use 10 minutes for the timelock and 30 minutes for the re-queue, fixed when the program is deployed there (section 17.4).
- **Admin multisig** (proposed). At launch the Calder team holds it: 3 of 5 signers, each key on a hardware wallet. Its signing policy is that no signer pre-signs a transaction, including a durable-nonce transaction, which doesn't expire and can be sent at any later time. Pre-signed durable-nonce transactions are how attackers took admin control of Drift in April 2026, before taking about $295M (section 3.4). Every change the multisig makes still waits in the public timelock, where the guardian can cancel it (above).
- **No token voting in v1.** Governance is the admin multisig with its timelock, the guardian and the resolution council. LPs and backers don't vote, and vault shares and backing tokens carry no votes. What protects them instead:
  - every change waits in the public timelock queue, 3 days on mainnet, before it runs;
  - they can withdraw: an LP's 24-hour wait on mainnet is shorter than the timelock, so LPs can leave before a queued change runs, while backing waits 7 days, so backers can't always leave in time (sections 14 and 23);
  - the hard limits, which no parameter change can raise (below);
  - the guardian's cancel of queued changes, within the limits above.

  A veto by LPs and backers on queued changes is a possible later addition (section 23).
- **Hard limits.** The per-app cap (10% of the vault) and the tier caps are constants in the program, so no parameter change can raise them. They change only through a timelocked program upgrade, until the program is made immutable.
- **Guardian.** A separate small multisig (proposed), apart from the admin multisig and the resolution council. It can only cancel queued timelocked changes, turn the emergency pause on and off, and suspend a relayer key (proposed). It can't queue changes, change parameters or move funds, and it can't block its own replacement (above).
- **Emergency pause.** Held by the guardian. It can only stop new risk: while it is on, binds and renewals are refused with `Paused`. It can never move funds. Covers can still be closed, sold and redeemed while it is on, and liquidations, settlement and withdrawals continue. So it doesn't stop sales or marks priced by a compromised relayer key. Suspending the key does (below).
- **Relayer suspension** (proposed). The guardian can suspend an approved relayer key at once, without the timelock, because removing a key from the registry takes 3 days and sales and marks priced by a compromised key continue until then (section 9.4). A suspended key is never valid again. An update signed by it isn't valid: a trade that carries one is refused with `SourceStale`, and marks and markouts don't accept it, so it no longer moves any market's reference. Suspending can only remove a price source and can never move funds, and the other relayer keys keep working. If every relayer is suspended, event trades are refused with `SourceStale` and event marks go stale, which section 12.7 values at the worst case for whoever enters or leaves. Event claims can't be sold meanwhile, though markets past their trading close still settle through resolvers.
- **Response target** (proposed). The relayer move limit slows a compromised key but doesn't stop it: it can move a market's prices by about 3¢ + 5¢ per minute, on every event market at once (section 9.4). So the launch trust model assumes monitoring that alerts when a market's reference moves away from the venue's own book, and a guardian that suspends the key within 15 minutes of an alert. In those 15 minutes alone, a key can move a market's prices by up to 78¢, so the target bounds the damage only together with the caps, the per-market check and each app's backing.
- **Ending a suspension.** A suspension ends only when the key's removal from the registry runs. The admin multisig queues the removal through the 3-day timelock, and the guardian can't cancel a queued removal of a relayer key. The guardian can't lift a suspension, and a suspended key is never reinstated: to keep relaying, the relayer registers a new key through the normal timelocked approval. The program keeps a record of every suspended key after its removal, so the same key can't be approved again. So a wrongful suspension costs that relayer a key rotation of at least 3 days, while the other relayer keys keep working. A guardian acting wrongly could suspend every relayer key and cancel the approval of new ones. That halts event trading, but can't move funds, for up to about 13 days on mainnet (about 50 minutes on a test network, section 17.4) from when the admin multisig first queues the guardian's replacement: the guardian can cancel that queue just before it runs at 3 days, the re-queue takes 7 more (Timelock, above), and new relayer keys then need their own 3-day approval, which the old guardian could cancel until it was replaced. For that whole time every event mark is stale, so withdrawals paid meanwhile count every open event market at its largest possible loss (section 12.7), a request with a `minAmount` above that amount waits or is cancelled (section 14.1), and event claims can't be sold.
- **Resolution council.** A separate multisig from the admin multisig decides disputes on event results. It has 5 seats, Calder holds a minority of them (proposed 2 of 5), and decisions need a majority. It can only:
  - settle a disputed market on the primary venue's published result;
  - post a result when no resolver has posted one within 7 days of the venue's close, once the venue's result is final;
  - cut a resolver's bond, or a relayer's on the checkable trigger (section 9.7);
  - void an event market after a material rule change on the venue (section 9.5), or when the venue hasn't resolved it within 60 days of its close (section 9.7).

  It can't change parameters, the registry or the program.
- **Listing is the most dangerous path.** Market and feed registration is where Drift lost about $295M in 2026. Apps can create markets without the timelock, but only on registry feeds and venues, within tier and feed limits, and, for event markets, only with a listing signed by Calder's listing service. The listing service signs no prices. Changes to the registry itself, including tier assignments, go through the timelock.
- **Every dependency in the bind path is attack surface.** FlashTrade lost $98K in July 2026 through a validation bug in MagicBlock's SDK. The bind, close and liquidation paths should depend on as little outside code as possible: Pyth's receiver, the Ed25519 precompile and the SPL token program.

### 17.2 Threats and controls

| Threat | Example | Controls |
| - | - | - |
| Compromised admin keys | Drift 2026 | 3 of 5 signers with keys on hardware wallets, who never pre-sign a transaction, including a durable-nonce one (proposed, section 17.1), 3-day public timelock, the guardian's cancel of queued changes, hard limits that change only through a timelocked program upgrade, USDC-only collateral, an emergency pause that can't move funds. The guardian can't cancel the removal of a relayer key (section 17.1), so a hostile admin can halt event trading with 3 days' notice by removing every relayer key. Users see the removals in the public timelock queue for those 3 days. |
| Feed manipulation | Mango 2022, GMX V1 2022 | Tiers set by cost to move and feed quality, confidence limits, per-market caps, per-feed max move limits |
| App and trader collusion | Rocket Perp 2026 | The app's backing pays its own traders' wins first, the per-app cap, per-feed max move limits, the flow score |
| Two-sided gap attack (long and short on a thin feed, waiting for a gap) | Rocket Perp 2026 | Tier leverage and maintenance limits, per-feed max move limits, each winner paid from its own app's backing |
| Stale prices | Levana 2023 | 5 s max price age on every tier, fully verified Pyth updates only, each update at least as new as the last one used for its feed, and every action that needs a price refused with `StaleOracle` until a valid one arrives (section 10.1) |
| Oracle-lag pick-off | Milionis et al. 2022 | Perp trading fees above the oracle-lag edge (section 13), the lag spread on binaries (section 8.4), the 5-minute pre-expiry cutoff, the confidence band, the flow score |
| Settlement manipulation | Polymarket 5-minute BTC (Dai, Jia and Yu 2026) | 60-second TWAP settlement with `end_time` equal to the expiry and a cap on `down_slots_ratio`, 15-minute minimum duration, binds and sells stop at the 5-minute pre-expiry cutoff (section 8.9) |
| Listing service key compromise | | Affects listings only, because the listing service signs no prices and every claim is priced on-chain (section 8.7). A bad listing is limited by the timelocked venue and category lists, the per-market and per-tag caps, the per-market check and the emergency pause. |
| Volatility publisher compromise | | Per-feed on-chain bounds, at most 20% change per update and 50% per 24 hours, the per-feed cap on binaries (section 11.3), and at most 25% change per weekly update of the typical daily move (section 7.2) |
| Insider trading on event markets | Mention markets, private decisions | Insider-prone markets and unapproved categories refused at listing, per-market cap, the app's backing loses first |
| Wrong event result posted | | Bonded resolvers, 24-hour dispute window, council check against the primary venue's published result |
| Council conflict of interest, since Calder also runs the first resolvers | | Calder holds a minority of council seats, decisions need a majority, and the council can only settle on the venue's published result, which anyone can check |
| Wrong or stale relayed bid and ask | | Approved, bonded relayers, bid and ask each averaged over the set depth, 5 s age limit, on-chain Ed25519 verification of the relayer's signature, signed fields that name the venue market (section 9.4), `DepthTooThin` when either side is thinner than the set depth, bond cut on the checkable trigger (section 9.7). These come from the relayer itself, so they don't stop a compromised relayer key from signing a wrong price. What limits a wrong price is the relayer move limit, which prices an update only within 3¢ + 5¢ × min(minutes, 2) of the market's reference, at most 13¢, and moves the reference at most 5¢ per minute, together with the two keys a new market's first price needs (section 9.4), the per-market check, the per-market, per-tag and per-app caps on LP allocation, each app's backing paying first, and the guardian's suspension of the key, which takes effect at once (section 17.1). The emergency pause doesn't help, because it stops only binds and renewals, while sales and marks priced by the key continue until it is suspended. Between the first wrong update and the suspension, losses up to those limits remain possible, and the key can move a market's prices by about 3¢ + 5¢ per minute, 78¢ in 15 minutes, on every event market at once. |
| Mis-tagging, the main model risk | | Unclear markets in a shared group, tags can be added but never removed, per-market cap, the per-market check, the app's backing loses first. Mis-tagging changes only the lock and the tag cap and exposure spread a market counts toward, never the odds or markup (section 9.3). |
| Primary venue voids a market, changes it after listing or stops publishing | | Void markets refund claims at cost from held premiums. Any change to rules or close time makes the market reduce-only, an earlier close applies at once, and the council can void after a material rule change. If the venue stops publishing, trades are refused with `SourceStale`, and a market the venue hasn't resolved within 60 days of its close is void. |
| Bad apps, since anyone can register one | | Registration is permissionless, with no vote and no approval (section 15), so what a new app can do is limited instead: at most 2,000 USDC of starting capacity, on Tier 1 perps and binaries only, under the 0.5% overall ceiling (section 11.2), growth only through backing, which takes the app's losses first (sections 11.1 and 12.4), and markets only on registry feeds and venues within the tier's and feed's limits, with event markets that pass the listing check (sections 6.5 and 9.1) |
| Squatting another app's program id | | A program-id app is registered only through a call from its own program, signed with its app address, and each program id can belong to one app only (section 15) |
| Many new apps claiming starting capacity (sybil) | | Starting capacity only for apps that have never posted backing, at most 2,000 per app, Tier 1 feeds only, and at most 0.5% of the vault across all apps on starting capacity (section 11.2) |
| App signer key compromise | | Damage limited to that app's capacity and backing. The app rotates its key. |
| LP run | | 24-hour wait, and a request is paid only while the net worst case stays at or below 50% of the vault (section 14.1) |
| Dependency bug | FlashTrade 2026 | Minimal dependencies in the bind path, pinned versions, security review |

### 17.3 Launch trust model

At launch Calder runs several roles that others can take over later. The third column lists what limits each role on-chain. For most roles it limits what a wrong or compromised Calder key can do. For relayers it limits only the damage: the program can't check a signed bid and ask against the venue, so a compromised relayer key can sign any price within the relayer move limit, and the move limit, the caps, the backing and the guardian's suspension of the key bound what that price can cost (section 17.2). How long that lasts depends on how fast the guardian acts, so the trust model assumes a response target: monitoring that alerts when a market's reference moves away from the venue's own book, and a suspension within 15 minutes of an alert (proposed, section 17.1). The last column is proposed.

| What Calder runs at launch | What it can do | What bounds it on-chain | What changes later |
| - | - | - | - |
| Listing service | Signs event listings, with their trading close and correlation tags (section 9.1) | Signs no prices. Only registry venues and categories. Per-market and per-tag caps, the per-market check. Tags can be added but never removed. | Other listing signers approved through the timelock |
| Relayers | Sign each event market's depth-averaged bid and ask on request (section 9.4) | Approved and bonded. Signatures verified on-chain, signed fields that name the venue market, updates at most 30 s old and never older than the newest one seen on the market, `DepthTooThin`, bond cut on the checkable trigger (section 9.7). The relayer move limit prices an update only within at most 13¢ of the market's reference, which moves at most 5¢ per minute, and a new market's first price needs two keys, so a wrong price can't appear all at once but can walk by about 3¢ + 5¢ per minute (section 9.4). A wrong price is also limited by the per-market check, the per-market, per-tag and per-app caps, each app's backing paying first, and the guardian's suspension of the key, which takes effect at once, with a response target of 15 minutes from a monitoring alert (proposed, section 17.1). The emergency pause doesn't stop sales or marks. | Other approved, bonded relayers join through the registry |
| Resolvers | Post event results and venue changes to rules or close time (section 9.7) | Approved and bonded. 24-hour dispute window, council check against the venue's published result | Other approved, bonded resolvers join through the registry |
| Volatility publisher | Publishes each feed's σ every 5 minutes (section 8.3) and its typical daily move once a week (section 7.2) | Per-feed bounds, at most 20% per update and 50% per 24 hours, the per-feed cap on binaries, and at most 25% per weekly update of the typical daily move | More than one publisher, or a permissionless job |
| Keepers | Run every keeper job, including marks, markouts and book top-ups (section 16) | The program checks each job's conditions. Every job except publishing volatility and relaying event prices and results is permissionless. | Other keepers run the jobs. Calder keeps running the ones that pay nothing. |
| 2 of 5 resolution council seats | Vote on council decisions: disputes, a result after 7 days without one, voids after a material rule change or 60 days without a result, and bond cuts (section 17.1) | Decisions need a majority, so Calder can't decide alone. The council can only settle on the venue's published result and can't change parameters, the registry or the program. | Calder's seats move to independent members |
| Admin multisig | Queues program upgrades, parameter changes and registry changes. Held by the Calder team: 3 of 5 signers, keys on hardware wallets, and no pre-signed transactions (proposed, section 17.1). | 3-day public timelock, the guardian's cancel, program constants, USDC-only collateral. The guardian can't cancel the removal of a relayer key, so a hostile admin can halt event trading with 3 days' notice by removing every relayer key, which users see in the public timelock queue. | Program upgrades end when the program is made immutable |
| Guardian, if Calder holds it | Cancels queued changes, turns the emergency pause on and off, and suspends relayer keys | Can't queue changes or move funds. The pause only stops new risk, and a suspension only removes a price source. A suspended key is never valid again, and its suspension ends only when its removal runs through the timelock, which the guardian can't cancel. So a wrongful suspension costs that relayer a key rotation, while other relayer keys keep working (proposed). The guardian can't lift a suspension. Acting wrongly, it could suspend every relayer key and cancel the approval of new ones, halting event trading for up to about 13 days on mainnet, until it is replaced and new keys are approved. For that time every event mark is stale, so withdrawals count every open event market at its largest possible loss (section 17.1). It can't cancel a re-queued change to its own seat, so it can't block its own replacement (section 17.1). | Held by signers independent of the admin multisig |

### 17.4 Durations on test networks

Governance and waiting durations are set for each network when the program is deployed there, and are fixed on that network: no parameter change can alter them. On mainnet they are program constants, so changing one takes a timelocked program upgrade, like the hard limits (section 17.1). Mainnet uses the values given throughout this spec. Devnet and testnet use short ones, so an integration can take a queued change, a withdrawal or a dispute from start to end in a day (proposed):

| Duration | Mainnet | Devnet and testnet |
| - | - | - |
| Admin timelock (section 17.1) | 3 days | 10 minutes |
| Re-queue delay for a guardian-seat change the guardian cancelled (section 17.1) | 7 days | 30 minutes |
| LP withdrawal wait (section 14.1) | 24 hours | 5 minutes |
| Backing withdrawal wait (section 14.2) | 7 days | 30 minutes |
| Dispute window (section 9.7) | 24 hours | 30 minutes |
| Time limit for the council to decide a dispute (section 9.7) | 72 hours | 1 hour |
| Council posts a result if no resolver has, counted from the venue's close (section 9.7) | 7 days | 1 hour |
| Market void if the venue hasn't resolved it, counted from the venue's close (section 9.7) | 60 days | 1 day |
| Challenge period for a fallback TWAP window (section 8.9) | 1 hour | 5 minutes |

The test values keep the mainnet order: the LP withdrawal wait is shorter than the timelock, and the backing withdrawal wait is longer than it and equal to the re-queue delay, so the reasons given for those durations hold on every network (sections 17.1 and 23).

Pricing and safety durations are the same on every network, so tests behave as mainnet does:

- the price ages: 5 seconds for Pyth prices and 30 seconds for relayer updates, and at most 1 second ahead of the clock for relayer updates (sections 9.4 and 10.1);
- the 15-minute minimum binary duration, the 5-minute pre-expiry cutoff and the 60-second settlement TWAP (section 8.9);
- the 2-minute mark freshness (section 12.7);
- the relayer move limit's timings: 5¢ per minute, the 2-minute cap on the time term and at most 60 seconds between a first price's two updates (section 9.4);
- the markout horizons of 1, 10 and 60 seconds, their 1-second tolerance and their 10-minute posting window (section 11.6);
- the other durations that set prices, capacity or fees: the 30-second authorization expiry (section 15), σ every 5 minutes with its 24-hour limit (section 8.3), the weekly update of each feed's typical daily move (section 7.2) and the flow score's 30 days of history (section 11.6);
- the 5 minutes either side of `readAt` in which the relayer bond trigger looks at the venue's trades (section 9.7), because it measures the venue, not Calder.

Figures in this spec that follow from governance and waiting durations are mainnet figures. For example, a hostile guardian can halt event trading for up to about 13 days on mainnet (section 17.1), and for about 50 minutes on a test network: 10 minutes for the first queue of its replacement, 30 for the re-queue and 10 for new relayer keys. A hostile admin's removal of every relayer key gives 3 days' notice on mainnet and 10 minutes on a test network (section 17.2).

The program build for each network carries its own set of these durations (section 25).

---

## 18. SDK

Package: `@calder/sdk`.

### 18.1 Conventions

- Amounts and prices are plain strings (or numbers) in normal units: `size: "2500"`, `collateral: "500"`, `above: "150"`. Outputs are strings in the same units, for example `pnl: "244.50"`.
- Percentages are strings in percent: `maxMove: "50"` means 50%.
- Fields ending in `Bps` are numbers in basis points: 1 bps = 0.01%. `feeBps` (the app fee) and `slippageBps` (how far a fill may move from the quote's price) are inputs and must be whole numbers: `feeBps: 5` is 0.05%. `borrowRateBpsPerHour` (a perp's borrow rate) and `yieldBps7d` (a pool's yield over the last 7 days) are outputs and can have decimals: the borrow rate at 0% utilization, 0.002% per hour, is `0.2`.
- USDC amounts have at most 6 decimals (1 USDC = 1,000,000 base units). Claim prices and the relayed bid and ask are in USDC per share, so they use the same 6 decimals.
- Asset prices (a perp's price, entry, cap and liquidation prices, and a binary's strike) use the feed's precision, set by its Pyth exponent: a feed with exponent −8 has 8 decimals. An amount or price with more decimals than its precision is rejected.
- Awaiting a write prepares, signs, sends and waits for confirmation. There is no separate confirm step. The commitment level is set once in `createCalder`.
- Quotes are the preview for trades. A claim quote is only a preview: nothing in it is signed, and the program prices the claim again on-chain at bind (section 8.7). Pool writes also have `.preview()`.
- Whoever's wallet is passed to `createCalder` signs.

### 18.2 App server

```ts
import { createCalder } from "@calder/sdk";

const calder = await createCalder({ network: "devnet", wallet: appAuthority });

const app = await calder.apps.create({ name: "SolPerps", feeBps: 5, signer: serverKey.publicKey });

await app.update({ feeBps: 8 });
await app.update({ paused: true });

const solPerp = await app.markets.create({
  type: "perp",
  feed: "SOL-USD",
  maxLeverage: 10,
  maxMove: "50",
});

const solAbove150 = await app.markets.create({
  type: "binary",
  feed: "SOL-USD",
  above: "150",
  expiresAt: 1798675200,
});

const election = await app.markets.create({
  type: "event",
  source: { venue: "polymarket", market: "<venue market id>" },
});

const markets = await app.markets.list();
const authorization = await app.authorize(quote, { owner: trader, autoRenew: true });
const claimAuthorization = await app.authorize(claimQuote, { owner: trader });
const renewal = await app.authorize(position, { owner: trader });
const autoRenewal = await app.authorize(position, { owner: trader, autoRenew: true });
const stats = await app.stats();
```

`signer` is the public key of the backend key that signs authorizations and the app's closes. The private key stays on the app's server. Calder stores only the public key and checks the app's Ed25519 signatures against it on-chain (section 15). Pausing an app makes its markets reduce-only.

Apps that call Calder from their own Solana program register their program id instead of a signer key, and use the on-chain interface (section 19). The program has to take part in its own registration (section 15):

```ts
const onChainApp = await calder.apps.create({ name: "ChainPerps", feeBps: 5, program: programId, register: registerIx });
```

`registerIx` is an instruction of the app's own program that calls `calder::register_app` (section 19), signed with the app address: the program-derived address of `programId` and the seed `"calder-app"`. The SDK sends it in one transaction, followed by Calder's instruction that sets the app's name and fee, and the wallet passed to `createCalder` signs both, pays for the app's account and becomes the app's authority. Registration fails with `Unauthorized` if the program's call isn't signed with the app address, and with `ProgramAlreadyRegistered` if another app already has the program id (section 15). Only that program can sign for its app address, so nobody else can register its program id first. The app's program signs each later call to Calder with the same address, so only that program can approve binds, renewals and app closes for the app. An app registers either `signer` or `program`, not both. A backend-signer app needs no call from a program: its admin wallet registers the signer's public key.

What an authorization binds depends on the quote (section 15). For a perp quote it binds the market, side, size, collateral and price, and whether auto-renewal is approved. For a claim quote it binds the market, outcome, shares and the quote's `maxCost`, and nothing else: a claim quote is a preview, so neither the app nor Calder signs it. The program prices the claim on-chain at bind (section 8.7) and refuses the bind with `SlippageExceeded` if the cost is above `maxCost`. Every authorization also binds one owner, a nonce and an expiry.

`maxMove` must be at or below the feed's max move limit. An authorization with `autoRenew: true` also approves the position's later automatic renewals. A manual renewal needs its own authorization for the position, and so does turning on auto-renewal after bind (`autoRenewal` above).

An event market needs only its source: an approved venue and the venue's market id. Calder takes the question, resolution rules and close time from the venue, and the listing service assigns the correlation tags and signs the listing (section 9.1).

Market creation fails with one of these refusals (section 6.5):

- `MaxMoveTooHigh` if a perp's `maxMove` is above the feed's max move limit;
- `FeedNotApproved` if the feed isn't in the registry;
- `ExpiryTooSoon` if a binary's expiry is less than 15 minutes after creation, and `ExpiryOutsideHours` if it falls outside the feed's trading hours (section 8.9);
- `EventNotApproved` if the venue or the market's category isn't approved, or if the market is insider-prone, vaguely worded or live in-play (section 9.2).

Take-profit and stop-loss orders run on the app's server. When one triggers, the server closes the position with its signer key:

```ts
const server = await createCalder({ network: "devnet", wallet: serverKey });

const position = await server.covers.get(positionId);
await position.close({ size: "1000" });
await position.close();
```

Each signed close carries a nonce and an expiry, so it can be used once and only until it expires (section 15). The payout goes to the position's owner. The close fails with `NotOwner` if the app didn't bind the position or the owner has turned app closes off.

### 18.3 App frontend

Perps:

```ts
const calder = await createCalder({ network: "devnet", wallet: trader });

const market = await calder.markets.get(marketId);
const stop = market.watch(render);

const quote = await market.quote({ side: "long", size: "2500", collateral: "500" });
const position = await quote.bind({ authorization, autoRenew: true });

position.watch(render);
await position.addCollateral("100");
await position.removeCollateral("50");
await position.renew({ authorization: renewal });
await position.close({ size: "1000" });
await position.close();
```

Calder has no take-profit or stop-loss orders. An app that offers them runs them in its own engine and closes the position from its server when one triggers (section 18.2). Calder closes a position on its own only at liquidation and at the cap price.

Settings after bind:

```ts
await position.update({ appCanClose: false });
await position.update({ autoRenew: false });
await position.update({ autoRenew: true, authorization });
```

Turning off app closes or auto-renewal needs no approval. Turning auto-renewal on needs an authorization for the position with `autoRenew: true` from the app server.

Binaries and event markets:

```ts
const quote = await market.quote({ outcome: "yes", shares: "1000" });
const claim = await quote.bind({ authorization });

claim.watch(render);
await claim.sell({ shares: "400" });
await claim.redeem();
```

A claim quote is a preview, computed by the SDK from the same inputs the program uses: Pyth and the published σ for a binary (sections 8.2 to 8.4), and a relayer's signed bid and ask update for an event market (section 9.4). Nothing in it is signed, and the program doesn't verify it. At bind the program prices the claim again on-chain (section 8.7) and checks the cost against the `maxCost` that the authorization binds.

For an event market, `quote.bind` and `claim.sell` fetch a fresh signed bid and ask update from an approved relayer and put it in the transaction, together with the Ed25519 verification instruction the program checks. The update must be at most 30 seconds old when the transaction lands, at least as new as the newest one seen on the market and within the relayer move limit, and the market's first price must be set, or the trade is refused with `SourceStale` (section 9.4). Perp and binary writes that need a price carry a fresh, fully verified Pyth price update in the same way (section 10.1). `claim.redeem` needs no price.

Covers:

```ts
const cover = await calder.covers.get(coverId);
const open = await calder.covers.list({ owner: trader, status: "open" });
```

The frontend sends the quote to the app server, which returns the authorization (section 18.2). For a manual renewal or for turning on auto-renewal, it sends the position instead. Quotes and positions can be sent as JSON.

### 18.4 LPs and backers

```ts
await calder.vault.deposit("10000");
await calder.backing(appId).deposit("5000");

await calder.vault.withdraw("2000");
await calder.vault.withdraw("2000", { minAmount: "1950" });
const position = await calder.vault.position();
await calder.vault.cancelWithdrawal(position.withdrawals[0].id);
const stats = await calder.vault.stats();
const review = await calder.vault.deposit.preview("10000");
```

`calder.vault` and `calder.backing(appId)` have the same shape. A withdrawal is paid at the share price when it becomes ready, so the amount paid can differ from the amount requested. `minAmount` is optional: a request that would be paid less than it is skipped and stays queued in its place, and it is tried again each time the queue is processed, until it would get at least `minAmount` or its owner cancels it (section 14.1). `cancelWithdrawal` cancels the owner's queued request and unlocks its shares (section 14.1).

### 18.5 Types

```ts
type AmountInput = string | number;

type Authorization = string;

type Market = PerpMarket | BinaryMarket | EventMarket;

type CreateMarket =
  | { type: "perp"; feed: string; maxLeverage: number; maxMove: string }
  | { type: "binary"; feed: string; above: AmountInput; expiresAt: number }
  | { type: "binary"; feed: string; below: AmountInput; expiresAt: number }
  | { type: "event"; source: { venue: string; market: string } };

type MarketStatus = "open" | "closed" | "reduceOnly" | "expired" | "disputed" | "settled" | "void";

interface PerpMarket {
  id: string;
  type: "perp";
  feed: string;
  maxLeverage: number;
  maxMove: string;
  status: MarketStatus;
  price: string;
  borrowRateBpsPerHour: number;
  available: string;
  nextOpen?: number;
  quote(order: { side: "long" | "short"; size: AmountInput; collateral: AmountInput }): Promise<PerpQuote | Refused>;
  watch(callback: (market: PerpMarket) => void): () => void;
}

interface BinaryMarket {
  id: string;
  type: "binary";
  feed: string;
  strike: string;
  direction: "above" | "below";
  expiresAt: number;
  status: MarketStatus;
  probability: string;
  available: string;
  quote(order: { outcome: "yes" | "no"; shares: AmountInput; slippageBps?: number }): Promise<ClaimQuote | Refused>;
  watch(callback: (market: BinaryMarket) => void): () => void;
}

interface EventMarket {
  id: string;
  type: "event";
  source: { venue: string; market: string };
  question: string;
  closesAt: number;
  tags: string[];
  status: MarketStatus;
  bid: string;
  ask: string;
  probability: string;
  available: string;
  quote(order: { outcome: "yes" | "no"; shares: AmountInput; slippageBps?: number }): Promise<ClaimQuote | Refused>;
  watch(callback: (market: EventMarket) => void): () => void;
}

interface PerpQuote {
  accepted: true;
  price: string;
  collateral: string;
  reserve: string;
  capPrice: string;
  liquidationPrice: string;
  borrowRateBpsPerHour: number;
  fee: { calder: string; app: string };
  expiresAt: number;
  bind(options: { authorization: Authorization; slippageBps?: number; autoRenew?: boolean }): Promise<Position>;
}

interface ClaimQuote {
  accepted: true;
  price: string;
  cost: string;
  maxCost: string;
  payout: string;
  probability: string;
  shortfallChance: string;
  fee: { calder: string; app: string };
  expiresAt: number;
  bind(options: { authorization: Authorization }): Promise<Claim>;
}

interface Refused {
  accepted: false;
  reason: Refusal;
}

interface Position {
  id: string;
  market: string;
  owner: string;
  side: "long" | "short";
  size: string;
  entryPrice: string;
  collateral: string;
  liquidationPrice: string;
  reserve: string;
  capPrice: string;
  autoRenew: boolean;
  appCanClose: boolean;
  fees: { open: string; borrow: string; close: string };
  pnl: string;
  status: "open" | "closed" | "liquidated" | "capped";
  addCollateral(amount: AmountInput): Promise<void>;
  removeCollateral(amount: AmountInput): Promise<void>;
  renew(options: { authorization: Authorization }): Promise<void>;
  update(settings: { appCanClose?: boolean; autoRenew?: boolean; authorization?: Authorization }): Promise<void>;
  close(options?: { size?: AmountInput; slippageBps?: number }): Promise<void>;
  watch(callback: (position: Position) => void): () => void;
}

interface Claim {
  id: string;
  market: string;
  owner: string;
  outcome: "yes" | "no";
  shares: string;
  cost: string;
  value: string;
  payout: string;
  status: "open" | "won" | "lost" | "split" | "void" | "redeemed" | "sold";
  resolvedFraction?: string;
  haircut?: string;
  sell(options?: { shares?: AmountInput; slippageBps?: number }): Promise<void>;
  redeem(): Promise<void>;
  watch(callback: (claim: Claim) => void): () => void;
}

type Cover = Position | Claim;

interface AppStats {
  volume: string;
  feesEarned: string;
  openInterest: string;
  capacity: { backing: string; allocation: string; used: string; available: string };
  backers: { earned: string; lossesTaken: string };
}

interface Pool {
  deposit: ((amount: AmountInput) => Promise<void>) & {
    preview(amount: AmountInput): Promise<{ shares: string; sharePrice: string }>;
  };
  withdraw: ((amount: AmountInput, options?: { minAmount?: AmountInput }) => Promise<void>) & {
    preview(amount: AmountInput): Promise<{ shares: string; readyAt: number }>;
  };
  cancelWithdrawal(id: string): Promise<void>;
  position(owner?: string): Promise<{
    value: string;
    earned: string;
    lossesTaken: string;
    withdrawals: { id: string; amount: string; minAmount?: string; readyAt: number; status: "waiting" | "ready" }[];
  }>;
  stats(): Promise<{
    value: string;
    yieldBps7d: number;
    used: string;
    available: string;
    worstCaseLoss: string;
  }>;
}

type Refusal =
  | "CapacityExceeded"
  | "ReduceOnly"
  | "MarketClosed"
  | "TradingCutoff"
  | "Paused"
  | "StaleOracle"
  | "SourceStale"
  | "DepthTooThin"
  | "LeverageTooHigh"
  | "BelowMinCollateral"
  | "TailRiskLimit"
  | "ExpiryTooSoon"
  | "ExpiryOutsideHours"
  | "MaxMoveTooHigh"
  | "FeedNotApproved"
  | "EventNotApproved";

type CalderErrorCode =
  | "SlippageExceeded"
  | "QuoteExpired"
  | "NotOwner"
  | "NotProfitable"
  | "WithdrawalNotReady"
  | "InsufficientFunds"
  | "Unauthorized"
  | "ProgramAlreadyRegistered";
```

Field notes:

- `Authorization` is an encoded string that `app.authorize` returns and the app server passes to the frontend.
- `calder.markets.get` returns a `Market`. Check `type` to tell perps, binaries and event markets apart.
- `available` is how much more the market can take now: reserve on a perp market, and claim payout on a binary or event market. For a claim market it is the most a new bind could add while still passing the per-market check (section 8.7) and fitting the app's capacity and the caps, including the per-feed cap on binaries and the tag cap (section 11.3).
- `maxLeverage` is the market's max leverage. `maxMove` is the market's max move in percent.
- `reserve` is the amount set aside for a position, and the most it can win. `capPrice` is the price at which the position closes automatically with its full reserve as profit. Status `capped` means it closed there.
- With `autoRenew`, a keeper renews the position when the price is 80% of the way from `entryPrice` to `capPrice`. If the market can't take the larger position at that moment, the position stays as it is and closes at `capPrice` as usual. After a renewal, `size`, `entryPrice`, `collateral`, `reserve`, `capPrice` and `liquidationPrice` describe the restarted position. Leverage stays what it was just before the renewal: for a long, part of the profit is added to `collateral`.
- `appCanClose` shows whether the app that bound the position can close or reduce it. It is `true` at bind.
- `payout` is what a claim pays if it wins: 1 USDC per share.
- `probability` is the `yes` outcome's odds, for display. For a binary it is the fair odds from the formula (section 8.2). For an event market it is the midpoint of the relayed `bid` and `ask`, for display only: event claims are never priced from it.
- `bid` and `ask` are the primary venue's bid and ask for `yes`, each averaged over the set depth, from the latest relayed update (section 9.4). A `yes` buy is priced from `ask` and a `no` buy from 1 − `bid`, the buy-side price. A `yes` sale is priced from `bid` and a `no` sale from 1 − `ask`.
- A `ClaimQuote` is a preview (section 18.3). `price` is the claim price per share (section 8.4) and `cost` is shares × price, before fees. `maxCost` is `cost` plus `slippageBps` of it. Without `slippageBps` the SDK's default applies, proposed 50 (0.5%, section 24.4). The authorization binds `maxCost`, and the program refuses the bind with `SlippageExceeded` if the cost it computes on-chain is above it.
- `expiresAt` on a quote is the expiry that `app.authorize` binds into the quote's authorization, proposed 30 seconds after the quote. After it, the bind fails with `QuoteExpired`.
- `shortfallChance` is the chance that the claim book's winners are paid less than in full, at most 1% while the book passes its bound (section 8.5). It is zero while the claim book is fully locked, and can be above 1% only while the book is short of its lock and waiting for a top-up (section 8.7).
- For an event market, `source` names the primary venue and its market id, `question` is the venue's question, `closesAt` is when Calder stops trading (it can be before the venue's close, and moves earlier if the venue moves its close earlier), and `tags` are its correlation tags.
- `pnl` is after all fees. `value` is what a claim would sell for now.
- `resolvedFraction` appears on a claim after settlement: what each share pays, as a fraction of 1 USDC. It is `"1"` for a winning claim and `"0"` for a losing one. For a split result it is the venue's fraction, for example `"0.5"`, and the status is `split`. A claim redeems for `shares` × `resolvedFraction`, less any cut.
- `haircut` appears on a claim after settlement: the fraction cut from what each share pays, if any. It can be non-zero only if the claim book wasn't fully locked (section 12.6).
- A claim in a void event market has status `void` and redeems for its `cost`.
- `worstCaseLoss` is the most the pool can lose on open covers under the caps. For the vault it is every feed's net worst case plus the shared reserve, counted at no less than the lock (section 11.5).

### 18.6 Refusals and errors

Quotes that Calder won't fill return `{ accepted: false, reason }` instead of throwing:

| Refusal | When |
| - | - |
| `CapacityExceeded` | The trade or renewal would break an app, market, feed, tag or vault cap, including the per-feed cap on binaries, the app's backing invariant or the starting-capacity limits (sections 11.1 to 11.3) |
| `ReduceOnly` | The market only accepts closes and sales |
| `MarketClosed` | The feed is outside its trading hours, or the event market's trading has closed |
| `TradingCutoff` | A bind or sell on a binary inside the 5-minute pre-expiry cutoff (section 8.9) |
| `Paused` | The emergency pause is on and the trade adds risk: a bind or a renewal (section 17.1) |
| `StaleOracle` | No valid, fully verified Pyth price at least as new as the last one used for the feed (section 10.1) |
| `SourceStale` | The event trade carries no valid relayer update for the market at most 30 seconds old, its update is older than the newest one seen on the market or outside the relayer move limit, or the market's first price isn't set yet (section 9.4) |
| `DepthTooThin` | Either side of the primary venue's book is thinner than the set depth (section 9.4) |
| `LeverageTooHigh` | Size ÷ collateral is above the market's max leverage, or a collateral removal fails the leverage check in section 7.3 |
| `BelowMinCollateral` | Collateral is below the minimum |
| `TailRiskLimit` | The claim book would fail its tail-risk bound, the market fails the per-market check, or the drift rule has stopped new claims (section 8.7) |
| `ExpiryTooSoon` | A binary's expiry is less than 15 minutes after creation (on market creation) |
| `ExpiryOutsideHours` | A binary's expiry falls outside the feed's trading hours (on market creation) |
| `MaxMoveTooHigh` | A perp's `maxMove` is above the feed's max move limit (on market creation) |
| `FeedNotApproved` | The feed isn't in the registry (on market creation) |
| `EventNotApproved` | The venue or the market's category isn't approved, or the market is insider-prone, vaguely worded or live in-play (on market creation) |

Writes throw a `CalderError` with a `code`:

| Code | When |
| - | - |
| `SlippageExceeded` | The fill price moved past `slippageBps` from the quote, or a claim's cost computed on-chain at bind is above the `maxCost` its authorization binds (section 15) |
| `QuoteExpired` | The authorization, or an app's signed close, expired before it was used |
| `NotOwner` | The wallet doesn't own the cover, or the withdrawal request it tries to cancel. The one exception is a close or partial close by the app that bound the position, while `appCanClose` is on. |
| `NotProfitable` | The position's profit doesn't cover its collateral top-up, borrow fees, the renewal fee and any keeper reward, so it can't renew |
| `WithdrawalNotReady` | The withdrawal's wait isn't over or the queue hasn't reached it |
| `InsufficientFunds` | The wallet lacks the USDC for collateral and fees |
| `Unauthorized` | The authorization or the app's signed close is missing, invalid or already used, the authorization doesn't approve auto-renewal when it is asked for, or a registration with `program` isn't signed by the program's app address (section 15) |
| `ProgramAlreadyRegistered` | A registration with `program` names a program id that another app already has (section 15) |

When a bind, a write on an existing cover or a market creation hits one of the refusal conditions (for example a bind while the emergency pause is on, a close while the market is closed, or a renewal without free capacity), it throws a `CalderError` whose `code` is the refusal reason.

---

## 19. On-chain interface for app programs

Apps that run their own Solana program call Calder through a Rust crate (`calder-cpi`). The app's program registers its own program id by calling `register_app` (section 15), and its app address, the program-derived address of its program id and the seed `"calder-app"`, signs that call and every later one. The trader still signs binds, renewals and collateral changes, because they move the trader's funds or change the trader's position. A close by the app program, on a position the app bound, doesn't need the trader's signature (section 7.7).

```rust
use calder_cpi as calder;
use calder::{Adjust, Bind, Sell, Update};

calder::register_app(ctx.accounts.calder.register_app())?;

calder::bind(ctx.accounts.calder.bind(), Bind::perp(side, size, collateral, limit_price))?;
calder::bind(ctx.accounts.calder.bind(), Bind::perp(side, size, collateral, limit_price).auto_renew())?;
calder::renew(ctx.accounts.calder.renew())?;
calder::update(ctx.accounts.calder.update(), Update::AutoRenew(true))?;
calder::close(ctx.accounts.calder.close(), size)?;
calder::adjust(ctx.accounts.calder.adjust(), Adjust::Add(amount))?;
calder::adjust(ctx.accounts.calder.adjust(), Adjust::Remove(amount))?;

calder::bind(ctx.accounts.calder.bind(), Bind::binary(outcome, shares, max_cost))?;
calder::bind(ctx.accounts.calder.bind(), Bind::event(outcome, shares, max_cost, signed_update))?;
calder::sell(ctx.accounts.calder.sell(), Sell::binary(shares, min_proceeds))?;
calder::sell(ctx.accounts.calder.sell(), Sell::event(shares, min_proceeds, signed_update))?;
calder::redeem(ctx.accounts.calder.redeem())?;
```

- `register_app` registers the calling program as a program-id app (section 15). The program's own instruction that makes this call is the one `apps.create` sends as `register` (section 18.2). `ctx.accounts.calder.register_app()` signs with the app address, which only the calling program can sign for, and includes the admin wallet, which signs, pays for the app's account and becomes the app's authority. Calder refuses the call with `Unauthorized` if the app address hasn't signed it, and with `ProgramAlreadyRegistered` if another app already has the program id. It takes no other arguments: the admin wallet sets the app's name and fee in the same transaction. The program should make this call only when its own admin asks, for example by checking that the admin wallet is its upgrade authority, or anyone could call the program and register it under their own wallet.
- Amounts are `u64` in USDC base units (1 USDC = 1,000,000), including `max_cost` and `min_proceeds`.
- Asset prices, such as `limit_price`, are integers in the feed's Pyth precision, not a fixed number of decimals: a `u64` mantissa read with the feed's Pyth exponent. On a feed with exponent −8, $150 is 15,000,000,000.
- `limit_price` is the worst price the app accepts for the fill.
- `auto_renew` approves later automatic renewals, as `autoRenew: true` does for backend-signer apps. `renew` is a manual renewal, approved by the app program's call.
- `update` with `Update::AutoRenew(true)` is the app program's approval to turn on auto-renewal after bind. Turning auto-renewal off, and turning app closes off or on, are the owner's calls and need no app program.
- `close` from the app program works on any position the app bound while `appCanClose` is on. The payout goes to the owner.
- Claim binds and sales take no quote. The program prices the claim on-chain (section 8.7): from Pyth and the published σ for a binary, and from the relayer's signed update for an event market. It refuses a bind whose cost is above `max_cost` with `SlippageExceeded`, and a sale whose proceeds are below `min_proceeds` the same way.
- `signed_update` is the relayer's signed bid and ask update for the event market, at most 30 seconds old, with the fields in section 9.4: `domain`, `venue`, `venue_market`, `bid`, `ask`, `bid_depth`, `ask_depth` and `read_at`. Its bid and ask are USDC per share in base units, so 6¢ is 60,000, its depths are USDC base units, so $500 is 500,000,000 (section 18.1), and `read_at` is a Unix time in seconds. The Ed25519 verification instruction for its signature must be in the same transaction. Calder reads that instruction through the instructions sysvar and checks that the signed message is exactly these fields, that the signer is an approved relayer whose key isn't suspended (section 17.1) and that the venue market is the market's source. It also checks that `read_at` is at least as new as the newest update seen on the market, that the bid and ask are within the relayer move limit of the market's reference and that the market's first price is set, refusing the call with `SourceStale` otherwise (section 9.4). An event sale needs the update too, because the program prices the sale from the bid and ask (section 9.9).
- `ctx.accounts.calder` is a set of Calder accounts the app embeds in its own instruction's accounts.
- Calder emits an event for every bind, change, close, liquidation, cap close, renewal, posted result, dispute and settlement, so app programs and indexers can follow their covers.

The perp `bind` and `close` calls are as agreed. The two changes to the claim binds are agreed too: `Bind::binary` takes no quote, and `Bind::event` takes the relayer's signed update. The `auto_renew` option, the other arguments of `Bind::binary` and `Bind::event`, the `register_app`, `renew`, `update`, `adjust` and `redeem` signatures, and the `Sell::binary` and `Sell::event` calls, including the update an event sale carries, are proposals (section 24.3).

---

## 20. Keeper package

Package: `@calder/keeper` (`packages/keeper`, section 25). It runs the permissionless jobs in section 16. A proposed shape:

```ts
import { createKeeper } from "@calder/keeper";

const keeper = await createKeeper({ network: "devnet", wallet: keeperWallet });

await keeper.run({
  jobs: ["liquidate", "cap", "autoRenew", "mark", "markouts", "topUpBook", "withdrawals", "settle", "checkResults"],
});

await keeper.dispute({ market: marketId });
```

`autoRenew` renews positions with auto-renewal on once they reach 80% of the way to their cap price, and collects the auto-renewal reward. `markouts` records the 1-second, 10-second and 60-second markouts of every fill on-chain, from day one, for the flow score, and replaces a recorded markout when it holds an update closer to the horizon (section 11.6). `topUpBook` moves free LP capital into the shared reserve when a mark shows the claim book failing its tail-risk bound, until the book passes again (section 8.7). For event markets, `mark` and `markouts` fetch a signed bid and ask update from an approved relayer and carry it in the transaction, as trades do (sections 11.6 and 12.7). On an event market whose first price isn't set yet, `mark` fetches updates from two relayers with different keys and carries both (section 9.4). `settle` settles binaries at expiry and event markets after their dispute window. When no window ending at expiry passes the checks, it posts the smallest valid fallback window it can find and settles once the challenge period ends (section 8.9). `checkResults` compares each posted event result with the primary venue's published result during the dispute window and disputes a wrong one, posting the dispute bond from the keeper's wallet. `keeper.dispute` disputes one market's posted result directly.

Relaying, posting results and volatility publishing are permissioned and aren't part of `@calder/keeper`. They run in Calder's server package (section 25). Its relayer process signs each event market's depth-averaged bid and ask on request, with an approved, bonded relayer's key, and serves the signed updates to the SDK and keepers (section 9.4). It posts results and venue changes to rules or close time with the wallet that holds the resolver's bond (section 9.7). Its keeper process runs Calder's hosted keepers, including the volatility publisher at launch. The listing service runs separately in the same package: it checks and signs event listings and never signs prices (section 9.1). Other approved relayers and resolvers can run the same relayer process.

---

## 21. Worked examples

All figures are illustrative. Unless stated, the examples ignore the confidence band, the skew, exposure and lag spreads and borrow fees, to keep the numbers round.

### 21.1 SOL perp

**Setup.**

- Vault: 1,000,000 USDC.
- SolPerps: 10,000 of backing on a Tier 1 SOL-USD market with max leverage 10 and max move 50% (SOL's limit, section 7.2).
- LP allocation: 10,000 × 2 = 20,000, which equals the Tier 1 per-market cap (2% of the vault).
- Capacity: 30,000 of reserves.
- SolPerps' app fee: 5 bps (0.05%).

**The trade.** A trader posts 500 USDC at 5× long SOL at $100.

| | |
| - | - |
| Size | 2,500 (25 SOL) |
| Reserve | 2,500 × 50% = 1,250 |
| Capacity used | 1,250 of 30,000 |
| Fees at open | Calder 1.50 (0.06%), SolPerps 1.25 (0.05%) |
| Liquidation price | $82.50: equity 500 − 25 × 17.50 = 62.50 = 2.5% of 2,500 |
| Cap price | $150: $100 × 1.5, where the profit is 25 × 50 = 1,250 |

**Path A: SOL rises to $110, the trader closes.**

- Profit: 25 × 10 = 250.
- Closing fees: Calder 1.50, SolPerps 1.25. The trader receives 500 + 250 − 2.75 = 747.25.
- `pnl` after all fees: 250 − 5.50 = 244.50.
- SolPerps' app ledger books a trading result of −250. No losing trader on the ledger offsets it, so SolPerps' backing pays the 250. Backing falls to 9,750, so LP allocation for new positions falls to 19,500.

**Path B: SOL falls to $92, the trader closes.**

- Loss: 25 × 8 = 200. The trader receives 500 − 200 − 2.75 = 297.25.
- SolPerps' app ledger books a trading result of +200. With no earlier losses to repay, it is split by the blended cut (section 12.2). The position counts as it stood just before it closed, and SolPerps has one market, so the blended cut equals the Tier 1 cut: backers receive 42% (84) and LPs 58% (116).

**Path C: SOL falls to $82.50, a keeper liquidates.**

- Loss: 25 × 17.50 = 437.50. Equity left: 62.50.
- The liquidator receives 0.5% × 2,500 = 12.50. The trader receives the remaining 50.
- SolPerps' app ledger books a trading result of +437.50: backers 183.75, LPs 253.75.
- The 1,250 reserve is released.

**Path D: SOL rises to $150, the cap price.**

- The profit is 25 × 50 = 1,250, the full reserve. A keeper closes the position at the cap. If SOL had jumped past $150 before the close ran, the profit would still be 1,250.
- With an illustrative keeper reward of 1, the trader receives 500 + 1,250 − 2.75 − 1 = 1,746.25.
- SolPerps' backing pays the 1,250. The vault never owed more than the reserve.

**Path E: two apps and a price gap to $75.**

- A second app, Orbit, has its own backing and its own SOL-USD market with max move 50%. One of its traders is short 25 SOL at $100 with 500 of collateral: reserve 1,250, cap price $50.
- The vault counts SOL-USD at its net worst case (section 11.5). The feed now has Q_L = Q_S = 25 SOL, a = b = $100 and R_L = R_S = 1,250. At the four prices the sum is 0 at $100 (a and b), 1,250 at $150 (a + R_L ÷ Q_L, the long's cap price) and 1,250 at $50 (b − R_S ÷ Q_S, the short's), so the net worst case is 1,250, not 2,500. Both entries are equal (a ≥ b), so the long and the short are never owed at the same price, and the bound reduces to the larger side's reserves. Each app's capacity still counts its own 1,250 (gross).
- Over 100 hours, the borrow index rises from 0.40%, where it stood when the SolPerps position opened, to 0.60%, about 0.002% per hour near 0% utilization (section 7.5). The SolPerps trader owes 1,250 × (0.60% − 0.40%) = 2.50 of borrow fees, about 0.025 per hour. Nothing has touched the position, so the fees are owed but not yet taken. Equity counts them, so its liquidation price is now $82.60: equity 500 − 2.50 − 25 × 17.40 = 62.50.
- SOL drops from $90 to $75 between two valid prices.
- A keeper liquidates the SolPerps long. The liquidation first takes the 2.50 of borrow fees owed from the collateral, leaving 497.50 against a loss of 625. The liquidator's reward is capped at the remaining collateral, which is zero.
- SolPerps' app ledger collects 497.50 instead of 625. The 127.50 shortfall is not charged to SolPerps' backing. SolPerps' app ledger books a trading gain of 497.50: backers 208.95, LPs 288.55.
- Orbit's short closes at $75 and wins 625. Orbit's app ledger books a trading loss of 625, which Orbit's backing pays.

**Path F: SOL rises to $140, and the position renews.**

The trader bound the position with `autoRenew: true` and hasn't changed its collateral since, so its leverage just before renewal is still 5×. $140 is 80% of the way from the $100 entry to the $150 cap price, so a keeper renews it.

| | Before renewal | After renewal |
| - | - | - |
| Entry price | $100 | $140 |
| Quantity | 25 SOL | 25 SOL |
| Size | 2,500 | 25 × 140 = 3,500 |
| Reserve | 1,250 | 3,500 × 50% = 1,750 |
| Cap price | $150 | $140 × 1.5 = $210 |
| Collateral | 500 | 3,500 ÷ 5 = 700 |
| Leverage | 5× | 5×, the same as just before renewal |
| Liquidation price | $82.50 | $115.50: equity 700 − 25 × 24.50 = 87.50 = 2.5% of 3,500 |
| Next auto-renewal | $140 | $196 |

- Profit: 25 × 40 = 1,000.
- Collateral top-up: 1,000 ÷ 5 = 200, which takes collateral from 500 to 700. That leaves 800 to pay out before fees.
- Renewal fee, charged as opening fees on the new size: Calder 0.06% × 3,500 = 2.10, SolPerps 0.05% × 3,500 = 1.75. No closing fee.
- With an illustrative keeper reward of 1, the trader receives 1,000 − 200 − 2.10 − 1.75 − 1 = 795.15.
- The liquidation price stays 17.5% below entry, as at bind. Without the top-up, leverage would be 7× and the liquidation price $123.50.
- SolPerps' backing pays the whole 1,000 profit, as on a close: the 200 top-up is the trader's money, kept in the position. Backing falls to 9,000, so capacity falls to 9,000 + 18,000 = 27,000. The renewal releases the 1,250 reserve and sets aside 1,750, which fits.

### 21.2 Event markets: independent long shots

**Setup.**

- Vault: 1,000,000 USDC.
- Tally, a prediction app, has 10,000 of backing. At the event ratio of 0.5 (section 11.1), that supports 5,000 of LP allocation, so Tally's capacity is 15,000.
- Tally lists ten event markets mirrored from Polymarket and Kalshi: different elections, matches and data releases, so each market has its own correlation tag.
- In each market the relayed ask for `yes` is 5¢, so the buy-side price, which takes the place of fair odds, is 5% (section 9.4). The bid is below the ask, so the variance in the bound uses 5% as well (section 8.7).
- Caps: LP allocation of at most 2,500 per market (0.25% of the vault) and 10,000 per tag (1%).
- A trader buys 1,000 `yes` shares in each market.
- These ten markets are the whole claim book. Fees and the exposure spread are left out.

**What Calder's rules give for this book.**

- **Claim price.** The ask of 5¢ plus the markup of 1¢ (greater than 2% of 5¢, and below half of 95¢) is 6¢ per share (section 8.4). Premiums are 60 per market and 600 in total, held until each market settles (section 8.5).
- **Full lock.** Each claim's payout minus its premium is 1,000 − 60 = 940, so the book's full lock is 9,400.
- **Tail-risk bound** (section 8.7): μ = 10 × 1,000 × 5% = 500, and sd = √(10 × 1,000² × 0.05 × 0.95) ≈ 689.2. The bound is 500 + 9.95 × 689.2 ≈ 7,357, below the 10,000 total payout.
- **Lock.** The book locks 7,357 − 600 = 6,757 of shared reserve instead of the 9,400 full lock: about $1.48 of claims per reserve dollar (10,000 ÷ 6,757). On their own, premiums plus the shared reserve, 7,357 in total, pay up to 7 of the 10 winners in full, and the bound puts the chance of more winners at or below 1%. Tally's backing pays before the shared reserve (section 12.4), so in this book even ten winners would be paid in full, but the bound doesn't count on that.
- **Per-market check** (section 8.7). Each market's largest payout minus its premiums is 1,000 − 60 = 940, which must fit within Tally's available backing plus the market's 2,500 LP cap. Tally's available backing is its 10,000 less the backing used by its other markets. That is smallest after the tenth bind, when the other nine use about 450.5 each (below): 10,000 − 9 × 450.5 ≈ 5,946. Since 940 ≤ 5,946 + 2,500 ≈ 8,446, the check passes at every bind.

**Why the tags matter.** Each market has its own tag, so the ten count as independent. If all ten shared one tag (for example ten markets on one election), the bound would treat them as one risk: sd would be 10 × 1,000 × √(0.05 × 0.95) ≈ 2,179 and the bound about 22,185, above the 10,000 the claims can ever pay. The book would be fully locked at 9,400, of which about 6,267 would be Tally's backing used and 3,133 LP allocation, while the price stays 6¢: tags change the lock, never the odds or markup a claim is priced from (section 9.3). As price binaries, the same ten claims couldn't count as independent either, because there are only four asset classes, claims in one class count as perfectly correlated, and the 0.5 floor ties the classes together (section 8.6).

**Capacity and backing.** The markets are alike, so each market's share of the lock is 6,757 ÷ 10 ≈ 675.7 (section 8.7). At the event ratio of 0.5, two thirds of each share is Tally's backing used and one third is LP allocation:

| | Per market | Ten markets |
| - | -: | -: |
| Share of the lock | ≈ 675.7 | ≈ 6,757 |
| Tally's backing used (× 2/3) | ≈ 450.5 | ≈ 4,505 |
| LP allocation used (× 1/3) | ≈ 225.2 | ≈ 2,252 |

That fits Tally's 10,000 of backing and 15,000 of capacity, the 2,500 per-market cap and the 10,000 per-tag cap. The backing used is capacity accounting (section 11.1). The shared reserve holds the whole 6,757 in LP money, because app backing is left out of the bound (section 8.5). Tally's backing still pays its markets' losses after the premiums and before LPs (section 12.4).

Paths A to E use the claim price of 6¢: 60 of premiums per market.

**Path A: two markets resolve `yes`.**

- Each primary venue's result becomes final, and a resolver posts it. Nobody disputes within 24 hours, so a keeper settles all ten markets.
- The two winning claims redeem for 1,000 each. Each of those markets collected 60 of premiums, so each books a trading loss of 940 on Tally's app ledger, 1,880 in total.
- The eight other markets each book a gain of 60 on the same ledger, 480 in total.
- Tally's app ledger nets them: losses 1,880, gains 480, net −1,400 (section 12.3). Tally's backing pays the 1,400 (section 12.4), so it falls from 10,000 to 8,600. LPs pay nothing and receive nothing, because no gain is left to split. The book is empty again, so its lock is released.
- At the venue's prices the book expects half a hit: an expected payout of 500 against premiums of 600, an expected trading gain of 100, which is the markup.

**Path B: a wrong result is posted.**

- A resolver posts `yes` for a market that its primary venue resolved `no`.
- A keeper running `checkResults` sees the mismatch and disputes within the 24 hours, posting the dispute bond. The market becomes `disputed`.
- The council checks the venue's published result. The resolver's bond is cut and paid to the disputer, the dispute bond is returned, and the market settles `no`.

**Path C: the primary venue voids a market.** The Tally market becomes `void`, and the trader's claim redeems for its cost, 60, paid from the market's held premiums (section 9.8). The trading fee isn't refunded.

**Path D: the primary venue splits a market 50-50.** A resolver posts the split, and the market settles after the dispute window. Each `yes` share pays 50¢, so the trader's claim has status `split` and redeems for 500. Tally's app ledger books a trading loss of 440 (500 − 60), which Tally's backing pays.

**Path E: the primary venue moves a market's close time earlier.** A resolver posts the change. The Tally market becomes reduce-only at once, and its trading close moves to the new time. The trader can sell the claim back until then, but nobody can buy more.

**Larger books.** At 100 independent markets at 2%, one share each, every claim costs 3¢ (2¢ plus the 1¢ markup), so the premiums are 3. The bound is 2 + 9.95 × 1.4 = 15.93, so the book locks 12.93 instead of the full lock of 97: about $7.7 of claims per reserve dollar (section 8.8). As price binaries spread evenly over the four asset classes, the same claims aren't independent. Under the 0.5 floor their bound is about 112.1, capped at the 100 total payout, so the book is fully locked at 97 (section 8.8).

### 21.3 One month of economics (Tier 1)

Same SolPerps setup: 10,000 of backing, 20,000 of LP allocation.

| | |
| - | - |
| Positions opened and closed | 2,000,000 of size |
| Calder trading fees | 0.06% × 2 sides × 2,000,000 = 2,400 |
| Borrow fees | 600 |
| Fees in total | 3,000 |
| Protocol (10%) | 300 |
| SolPerps' fee reserve (10%) | 300 (below the app's limit of 5% × 10,000 of backing × its ratio of 2 = 1,000, section 12.2) |
| Remainder | 2,400 |
| Backers (42%) | 1,008 |
| LPs (58%) | 1,392 |
| SolPerps' app fee (0.05% per side) | 2,000, to SolPerps |

**Good month: traders lose 2,000 net.** SolPerps' app ledger splits the gain by the blended cut, which equals the Tier 1 cut because SolPerps has one market: 840 to backers and 1,160 to LPs. Backers make 1,008 + 840 = 1,848 in total, 18.5% on 10,000. LPs make 1,392 + 1,160 = 2,552.

**Bad month: traders win 8,000 net.** SolPerps' backing pays the 8,000. Backers end at 1,008 − 8,000 = −6,992. LPs still make 1,392 and take none of the loss. SolPerps' backing is now 2,000, so new positions get 4,000 of LP allocation (capacity 6,000), while existing positions keep their reserves. Later trading gains on SolPerps' app ledger go to backers first until the 8,000 they covered is repaid, because LPs and the fee reserve covered none of it (section 12.3).

---

## 22. Research basis

| Source | What Calder takes from it | File |
| - | - | - |
| Chaliasos and Xu (2026), portfolio underwriting AMM | Only its solvency idea: premiums plus one shared reserve that covers the claim book's payouts in all but the worst 1% of outcomes, pro-rata cuts beyond that, and correlation groups such as "same election" (sections 8.5 and 8.6). Calder doesn't use the paper's premium rule or its exact check, and sizes the lock with its own on-chain bound (section 8.7). Evidence that Polymarket long shots are thin (section 3.2), that resolved long shots don't cluster (section 8.5), and that understating dependence is the costly mistake (section 9.3). Its $55.34 per reserve dollar result is research context only; Calder's own bound gives about $7.7 on the same book (section 8.8). | [`research/papers/chaliasos-xu-2026-portfolio-underwriting-amm.md`](research/papers/chaliasos-xu-2026-portfolio-underwriting-amm.md) |
| Duffie and Zhu (2011) | One counterparty across classes nets better than separate ones | [`research/papers/duffie-zhu-2011-central-clearing.md`](research/papers/duffie-zhu-2011-central-clearing.md) |
| Cont and Kokholm (2013) | The netting gain depends on correlation and risk per class; one central counterparty concentrates operational risk, which is why every market's draw is capped | [`research/papers/cont-kokholm-2013-central-clearing-netting.md`](research/papers/cont-kokholm-2013-central-clearing-netting.md) |
| Chitra (2025), auto-deleveraging impossibilities | Pro rata is the fair rule for cutting winners; Hyperliquid's $45M to $52M over-cut | [`research/papers/chitra-2025-autodeleveraging-impossibilities.md`](research/papers/chitra-2025-autodeleveraging-impossibilities.md) |
| Cartea and Sánchez-Betancourt (2025), toxic flow | Pricing each app's capacity by the information in its flow (the flow score) | [`research/papers/cartea-sanchez-betancourt-2025-toxic-flow.md`](research/papers/cartea-sanchez-betancourt-2025-toxic-flow.md) |
| Dai, Jia and Yu (2026), settlement manipulation | 60-second average settlement and the 15-minute minimum; Kalshi and Polymarket volume growth (section 3.2) | [`research/papers/dai-jia-yu-2026-settlement-manipulation-prediction-markets.md`](research/papers/dai-jia-yu-2026-settlement-manipulation-prediction-markets.md) |
| Milionis, Moallemi, Roughgarden and Zhang (2022), LVR | The oracle-lag minimum for trading fees, and the same edge behind the lag spread on price binaries (sections 8.4 and 13) | [`research/papers/milionis-moallemi-roughgarden-zhang-2022-lvr.md`](research/papers/milionis-moallemi-roughgarden-zhang-2022-lvr.md) |
| Solana venues, incidents and depth | Section 3, including the Jupiter Prediction sample of Polymarket and Kalshi markets. The basis for pricing event markets from the venue's depth-averaged bid and ask (section 9.4): 27.5% of the Polymarket-sourced and 23.1% of the Kalshi-sourced markets in the sample had no two-sided quote, median `yes` spreads in the bottom volume quartile were 2¢ and 4.8¢, and Papertrade lost $1.28M pricing from the instantaneous order-book mid. | [`research/solana-evidence.md`](research/solana-evidence.md) |
| Per-paper notes and design directions | Loss order, netting, flow scoring, fee floor derivation | [`research/paper-notes.md`](research/paper-notes.md) |
| Colosseum World's Fair projects | Percolator Trade, Fade, Daejin, and Longtail, which refuses insider-prone or vaguely worded Polymarket markets with Claude before quoting them (section 9.2) | [`research/worldsfair-related-projects.md`](research/worldsfair-related-projects.md) |
| Pyth Solana receiver | Fully verified TWAP updates for settlement. Its `get_twap_no_older_than` checks only an update's age and window length, so Calder checks `end_time` and `down_slots_ratio` itself (section 8.9). | [pyth_solana_receiver_sdk `price_update.rs`](https://github.com/pyth-network/pyth-crosschain/blob/main/target_chains/solana/pyth_solana_receiver_sdk/src/price_update.rs) |

The other papers in [`research/papers/`](research/papers/) were background for the design discussion. This spec doesn't depend on them.

---

## 23. Open items outside the design

- **Security review.** An external audit of the program, the listing service, the relayers and the keepers before mainnet.
- **Integration docs.** Guides for backend-signer apps and program-id apps (`docs/app-integration.md` and `docs/program-integration.md`), and reference integrations: `apps/demo-perps` for the program path and `apps/demo-predictions` for the backend-signer path (section 25).
- **Legal check.** Synthetic stock and FX exposure, and event contracts, offered to retail traders need legal review per jurisdiction. Event contracts are regulated in some jurisdictions, notably the US (section 9.10).
- **Primary venue terms.** Whether Polymarket's and Kalshi's terms and data licenses allow relaying their prices and results and mirroring their markets.
- **Hedging.** This design doesn't hedge the vault's net exposure on another venue.
- **Upgrade policy.** The hard limits and the other program constants change only through a timelocked program upgrade, until the program is made immutable (section 17.1). Still to decide: whether and when to make it immutable, which also ends fixes by upgrade.
- **Backer exit during a timelock.** Backing withdrawals wait 7 days, longer than the 3-day timelock, so backers can't fully exit before a queued change takes effect.
- **LP and backer veto (later).** v1 has no token voting: LPs and backers don't vote (section 17.1). A possible later addition is a veto on queued changes, for example when enough vault shares, or enough of an app's backing for changes that touch it, object during the timelock.
- **Staggered claim settlements.** Binary and event markets settle at different times. A market that settles after a large loss elsewhere in the claim book can face a shared reserve below its new lock, until the drift rule's top-up refills it from free LP capital (section 8.7). The tail-risk bound covers this in probability, but while the book isn't fully locked, the order of settlement still matters to which winners are cut.
- **Refreshing a and b (v2).** On a busy feed where one side never empties, the lowest long entry a and the highest short entry b keep their most extreme values, so netting fades and the net worst case tends to the gross sum (section 11.5). The bound stays safe and only loses netting efficiency on the busiest feeds, so v1 doesn't refresh them. v2 can add a permissionless crank that recomputes a and b from the open positions, or entry buckets per price band.

---

## 24. Points to confirm

### 24.1 Open points in the agreed design

1. **Resolved: the pooled book may never start.** The first draft priced each claim in full collateral mode and in pooled mode and took the lower price, so an empty pooled book priced its first 5% claim at 50¢ against 6¢, and the pooled book might never grow. Resolved by one claim price and one claim book (sections 8.4 and 8.5): every claim joins the same book at the same price, and the tail-risk bound sets only the lock. The book starts with the first claim, is fully locked while it is small, and locks less once it holds enough independent markets.
2. **Resolved: pooled prices beat full collateral only on large books.** Under the fixed markup, pooled prices fell below full-collateral prices only at about 1,530 independent markets at 5% and 660 at 2%, so the $8.9 figure described capacity traders wouldn't get. Resolved by the same change: the price no longer depends on the book, and the bound saves capital from about 6 markets at 5% and about 3 at 2% (section 8.8). The pitch now quotes about $1.48 of claims per reserve dollar on 10 markets at 5% and $7.7 on 100 independent markets at 2% (sections 1.2 and 8.8).
3. **Decided: backing is left out of the tail-risk bound (proposed default).** The first draft added every app's backing into the check's one sum, although each app's backing pays only its own app's markets (section 12.4). Decided: app backing is left out of the bound, so premiums plus the shared reserve must cover the claim book on their own (section 8.5). Backing still takes first loss on its app's claims (section 12.4) and counts in capacity accounting (sections 8.7 and 11.1), and the per-market check keeps each market's largest payout minus its premiums within its app's available backing plus its LP cap (section 8.7). The alternatives were to count each app's backing only up to what its own markets could lose in the worst 1% of outcomes, or to run the 1% check per app against its own backing plus the shared reserve.
4. **Resolved: near-certain outcomes couldn't be bought.** Fair odds plus the markup reached 1 USDC per share once fair odds passed about 98%, so a trader couldn't buy `no` on a long shot priced under about 2%. Resolved by capping the markup at half of (1 − fair odds) (section 8.4). The cap binds above about 96.15% (1 ÷ 1.04): a 98% claim costs 99¢ instead of 99.96¢, and a 99.5% claim 99.75¢.
5. **Decided: correlation between asset classes for price binaries.** Price binaries keep a correlation floor of 0.5 between asset-class groups (section 8.6), so 100 price binaries at 2% spread evenly over the four classes stay fully locked at 97 (section 8.8). Moved to section 24.5.
6. **Decided: choice among relayer updates.** Relayer updates only move forward per market: an update must be at least as new as the newest valid update seen on its market, whether that one priced a trade, was outside the move limit or was thin (section 9.4). Moved to section 24.5, together with point 7.
7. **Decided: on-chain limit on relayed prices.** An update can price a trade or a mark only if its bid and ask are within the relayer move limit of the market's reference, 3¢ + 5¢ × min(minutes since the stored `readAt`, 2), at most 13¢ (proposed, section 9.4). Every newer update moves the reference toward it by at most 5¢ × the same minutes, and a new market's first reference needs two agreeing updates from different keys. An update outside the limit is refused, never clamped, and a mark that can't get an update inside the limit counts as stale (section 12.7). The per-relayer-key exposure cap isn't adopted, because it limits only binds. Moved to section 24.5.
8. **Decided: refreshing a and b on busy feeds, deferred to v2.** The bound stays safe and only loses netting efficiency on the busiest feeds (sections 11.5 and 23). Moved to section 24.5.
9. **Decided: fee reserve limit for apps across tiers.** The 5% limit uses the app's backing × the capacity-weighted average effective ratio of the capacity its markets use (section 12.2). Moved to section 24.5.
10. **First-loss bonus size.** The first-loss bonus stays at the proposed 1.25 (section 12.2). Before launch, `sim/` (section 25) must report backers' and LPs' returns for first-loss bonus values from 1.25 to 2, with backers' cut capped at 90%, across good and bad trader-PnL paths and across flow multipliers from 0.5× to 1.5×, and the value is confirmed from those results. With the cap, LPs keep at least 10% of every split: at 2, backers' cut is 66.7% in Tier 1 and 90% in Tier 2, Tier 3 and event markets, where an LP then earns 0.2× to 0.3× of the market's average fee per dollar.
11. **Claim markouts against the flow score's line.** A claim markout is a fraction of the fill's cost, the base its trading fee is charged on (section 11.6). On a 6¢ claim, a move of 0.03¢ per share already reaches the 0.5% event fee, so quote noise on cheap claims could put event apps at either end of the line. Before the score activates, `sim/` must report where binary and event apps' average 60-second markouts fall on the 0-to-fee line, and the line's ends are confirmed from those results.

### 24.2 Proposed values for claims and event markets

These values are proposals and need confirming:

| Value | Proposed | Used in |
| - | - | - |
| Markup, for binaries and event markets | The greater of 1¢ per share or 2% of fair odds, at most half of (1 − fair odds). The cap binds above about 96.15% fair odds (1 ÷ 1.04), so a 98% claim costs 99¢. Event markets use the buy-side price in place of fair odds. | Sections 8.4 and 9.4 |
| Primary venues at launch | Polymarket and Kalshi | Section 6.4 |
| Event categories at launch | Approved: national elections, central bank rate decisions and scheduled official economic data releases, major professional sports results (before the game starts only), and official weather and climate records. Refused: mention markets, individuals' private decisions, company announcements, anything settled by one person's statement, and live in-play markets. | Sections 9.2 and 9.5 |
| Event trading fee | 0.5% of the cost when buying and of the proceeds when selling, app fee on top | Sections 9.9 and 13 |
| LP allocation per event market | 0.25% of the vault | Sections 9.6 and 11.3 |
| LP allocation per correlation tag | 1% of the vault, across every app | Sections 9.6 and 11.3 |
| LP allocation per dollar of backing on event markets | 0.5, the Tier 3 ratio, which gives backers 83.3% of shared fees and gains | Sections 11.1 and 12.2 |
| Dispute window | 24 hours | Section 9.7 |
| Resolution council seats | 5 seats, 2 held by Calder, decisions by majority | Sections 9.7, 17.1 and 17.3 |
| Relayer, resolver and dispute bonds | Resolver and relayer bonds each the larger of 25,000 USDC or 0.5% of the vault, so a bond grows with what a wrong result or price can cost. The dispute bond is 500 USDC, low enough that anyone can check a result. | Sections 9.7 and 16 |

### 24.3 Details this spec fills in

These weren't settled in the design discussion. The spec picks one answer for each. Bullets marked decided have since been confirmed (section 24.5):

- The liquidation fee replaces the closing fees (Calder's and the app's), and leftover collateral after a liquidation returns to the trader. A cap close charges the normal closing fees plus the keeper reward.
- Size is fixed in USDC at entry and between renewals. A renewal recomputes it as quantity × the renewal price. Closing fees are charged on the current size.
- The reserve and cap price are fixed at bind and change only at renewal. Adding collateral doesn't change them, and partial closes release the reserve pro rata.
- The cap and the auto-renewal trigger use the closing price (section 7.1), so the profit at the cap price equals the reserve exactly.
- A feed qualifies for a tier when it meets all six of that tier's thresholds. Volatility and trading hours set the feed's max move limit and trading schedule, not its tier (section 6.3).
- When a feed's max move limit falls, new positions on a market set above it use the new limit.
- A renewal measures profit at the closing price, which becomes the new entry price. New collateral is new size ÷ the leverage just before renewal: for a long the top-up comes out of the profit, and for a short the released collateral is paid out with it. The top-up, the renewal fee, borrow fees owed and any auto-renewal reward come out of the profit paid out. The app ledger books the whole profit as a trading loss through the loss order, like a close.
- A position can renew only if its PnL covers the collateral top-up, its borrow fees owed, the renewal fee and any keeper reward (`NotProfitable` otherwise). Renewal also needs free capacity and the leverage just before renewal to be within the market's max leverage, and isn't allowed on reduce-only markets.
- The app approves auto-renewal inside the bind authorization (`autoRenew: true` in `app.authorize`), or later with an authorization for the position: `app.authorize(position, { owner, autoRenew: true })`. A manual renewal uses `app.authorize(position, { owner })`.
- `appCanClose` is on at bind. A backend-signer app signs its closes with its signer key, each with a nonce and an expiry, and a program-id app's program calls `close` (section 15).
- A claim's `payout` is what it pays if it wins. The first draft's post-settlement `payout` field is dropped: a winning claim redeems for `payout` less any `haircut`, and any settled claim for `shares` × `resolvedFraction` less any cut.
- Opening fees are paid on top of collateral at bind.
- A settlement price exactly at the strike pays `no`.
- If no TWAP passes the settlement checks for the window ending at expiry, the binary settles on the first full window after prices resume: the window ending at expiry + k × 60 seconds, for the smallest whole number k ≥ 1 for which a fully verified `TwapUpdate` exists with `end_time` equal to that time, a 60-second window and `down_slots_ratio` within the cap (section 8.9). The first valid fallback window posted starts a challenge period (proposed 1 hour), during which anyone can post a valid window with a smaller k, including the one ending at expiry. The program keeps the smallest k posted and settles on it when the period ends, or at once on a valid window ending at expiry.
- A Pyth update that isn't fully verified, or is older than the last one used for its feed, is refused with `StaleOracle`. Calder stores the last publish time per feed (sections 7.1 and 10.1).
- Leverage for removing collateral is size ÷ (collateral after the removal + min(0, PnL at the closing price) − borrow fees owed), so unrealized profit doesn't count and unrealized loss does. A removal that leaves the denominator at or below zero, or leverage above the market's max, is refused with `LeverageTooHigh` (section 7.3).
- Borrow fees build up in a borrow index that the vault keeps: the borrow fee per dollar of reserve since launch. Every transaction that changes utilization first rolls the index forward by the rate × the hours since its last update, at the utilization before the change: binds, closes, renewals, liquidations and marks, and also claim sales and settlements, deposits and paid withdrawals, which change vault reserves or vault value. Each position stores the index at bind and at each charge, and owes its reserve × (index now − stored index). The fees owed are taken whenever the position is touched (a close, a collateral change, a renewal, a liquidation, a cap close or an app close), from its collateral before its PnL is paid or collected, or at a renewal from the profit paid out, and the stored index is reset then. Taking them before PnL keeps a gap's shortfall in the trading result: in section 21.1, path E, the index goes from 0.40% to 0.60%, the ledger collects the 2.50 as a fee and 497.50 as a trading gain, and the 127.50 shortfall is income that never arrived. Nobody signs a transaction for the fee itself: it is settled inside whichever transaction touches the position, signed by whoever sends it. Marks count fees owed in vault value without moving funds. Each market keeps the sum of its positions' reserves and the sum of each reserve × its stored index, so a mark gets the market's fees owed as index × Σ reserve − Σ (reserve × stored index) without reading every position (sections 7.5, 12.5, 12.7 and 21.1).
- Claim prices are computed on-chain, so no claim quote is signed or verified. A buy is never priced below fair odds (for event markets, the buy-side price), and an event sale never above the bid for `yes` or 1 − ask for `no` (sections 8.4 and 9.4).
- Each bind sets aside any increase in the claim book's lock from free LP capital into the shared reserve. A bind is refused with `TailRiskLimit` if the book would still fail its bound (possible only while it is drifting) or the per-market check fails, and with `CapacityExceeded` if the market's share of the lock doesn't fit its app's capacity or a cap (section 8.7).
- The per-market check compares the larger of a market's `yes` and `no` payouts, minus its premiums, with the app's available backing (its backing not used by its other covers) plus the market's LP cap, after the bind (section 8.7).
- The lock is split across markets by each market's contribution to the bound (section 8.7). Markets with a negative contribution get no share, and the other shares are scaled up to the lock. When the bound is capped at the total payout, the shares keep the same proportions.
- The 0.5 floor adds a covariance term of 0.5 × sd_g × sd_h for each ordered pair of asset-class groups g ≠ h. Event tags are independent of each other and of the asset-class groups. The program keeps the risk sums per group, so a bind doesn't read every open claim (sections 8.6 and 8.7).
- Event claims use the buy-side price as pᵢ, the relayed ask for `yes` and 1 − bid for `no`, in the tail-risk bound and in marks (sections 8.7 and 12.7).
- `yes` and `no` in one event market combine into one payout, q_no + (q_yes − q_no) × X. Its mean is q_yes × ask + q_no × (1 − bid), and its variance (q_yes − q_no)² × p × (1 − p), with p the value between bid and ask closest to 50%. Both are at least what any probability between bid and ask gives (section 8.7).
- The backing used by a claim market's share can't exceed its app's backing not used by its other covers, and the rest of the share is LP allocation. Where a mark leaves an app's backing short of the backing part of its shares, the app takes no new risk until it has free capacity. The shared reserve holds the whole lock either way (sections 8.7 and 11.4).
- For claims, step 4 of the loss order draws on the shared reserve as a whole, not just the market's own share. Per-market caps on LP allocation apply when covers bind, not when losses are paid, so positions and fully locked claims are never cut (section 12.4). So the caps don't limit a market's losses: once an app's backing and fee reserve are used up, LPs pay the rest, up to its positions' reserves and, for claims, from the whole shared reserve (sections 2, 5 and 12.4).
- A claim sale is paid first from what was paid for the sold shares, which leaves the market's held premiums. A sale of part of a claim releases its cost pro rata to the shares sold. Proceeds above the released premium are a trading loss, paid from the app's backing, then its fee reserve, then LPs through the shared reserve, and proceeds below it leave a trading gain, both booked at the sale. A sale never draws on the premiums of shares still held, so the premiums held always equal the cost of the shares still held and void refunds stay covered. The released premium leaves the book, so the lock is recomputed and any increase is set aside from free LP capital, as at a bind, without refusing the sale (sections 8.7, 8.10, 9.9 and 12.4). The alternative was to pay every sale from the app's backing and keep the sold shares' premiums held until settlement. That keeps refunds covered too, but churn on a long-dated market can use up a profitable app's backing and push it into reduce-only, with LPs funding the float until settlement. This rule is now decided (section 24.5).
- The vault adds the claim book's shared reserve, counted at no less than the lock, to every feed's net worst case for positions, without netting one against the other (section 11.5). The 50% cap, utilization and withdrawals all use this count. While the shared reserve holds less than the lock, drift top-ups come before queued withdrawals, and a top-up is never refused by the 50% cap. A book that can't be fully topped up stays closed to new claims, with `shortfallChance` above 1% (sections 8.7 and 14.1).
- The net worst case's sums Q_L, Q_S, R_L and R_S change at every bind, renewal, close (including partial and cap closes) and liquidation. The lowest long entry a only moves down and the highest short entry b only up while their side is open, and each resets when its side empties (section 11.5).
- Claim sales are priced on-chain, with nothing signed by Calder and no app approval, and are allowed while the book fails its bound: fair odds minus the exposure and lag spreads for a binary, and the bid for `yes` or 1 − ask for `no`, minus the exposure spread, for an event market. An event sale carries a relayer update at most 30 seconds old (sections 8.10 and 9.9).
- The binary trading fee applies to the cost when buying and the proceeds when selling. Redeeming has no fee.
- Calder's listing service checks and signs event listings, including the trading close and the tags, and never signs prices. Apps can't choose tags.
- Tags can be added to a listed market but never removed. A market with more than one tag joins those tags into one group. An event market about the price of an asset Calder lists joins that asset class's group.
- An event market's exposure spread grows with the vault's exposure on its tag.
- After a successful dispute, the market settles on the venue's published result and the dispute bond is returned. A lost dispute bond goes to the resolver.
- The council can cut a relayer's bond only on the checkable trigger (proposed): a signed bid more than 2¢ above the highest venue trade price, or a signed ask more than 2¢ below the lowest, within 5 minutes either side of the update's `readAt`. With no venue trades in that window, there is no cut. An honest depth-averaged bid sits at or below the best bid and an honest ask at or above the best ask, while trades happen between the two, so the trigger can be checked from public trade data (section 9.7).
- Resolvers post split results as the fraction each `yes` share pays, and `no` shares pay the rest. Split results go through the same dispute window.
- Resolvers post changes the primary venue makes to a listed market's rules or close time. The market stays reduce-only until it settles, and a later close time doesn't extend Calder's trading close.
- A void market refunds the cost of the shares still held, from the market's premiums, which hold what was paid for the shares still held until the market settles (sections 9.8 and 12.4). Trading fees aren't refunded. This applies whether the venue voids the market or the council does, including after the 60-day timeout.
- Final means Polymarket's resolved status, after UMA's resolution process has finished, and Kalshi's settled status. The council posts the 7-day fallback result once the venue's result is final, and the 60-day void timeout runs from the venue's close. The council performs the void (sections 9.7 and 17.1).
- At the proposed $500 depth, the relayed bid is the average price of the best $500 of bids, and the ask of the best $500 of offers. The program checks that the Ed25519 signer is an approved relayer whose key isn't suspended (section 17.1). `SourceStale` (no valid update for the market at most 30 seconds old, one older than the newest update seen on the market or outside the relayer move limit, or a market whose first price isn't set) and `DepthTooThin` (either side thinner than the set depth) apply to quotes, binds and sells (section 9.4).
- A relayer's signed update holds `domain` (a fixed prefix naming Calder and the network), `venue` and `venueMarket` (the market's source), `bid` and `ask` (USDC per share at 6 decimals), `bidDepth` and `askDepth` (the USDC of orders found on each side, up to the set depth) and `readAt` (when the relayer read the venue's book). The program checks each field, so an update can't be replayed on a market with another source or used outside Calder (sections 9.4 and 19). `readAt` must be at most 30 seconds before the on-chain clock time and at most 1 second after it (decided, section 24.5). The 1-second allowance keeps honest updates valid when the cluster clock runs slightly behind, and stops an update dated ahead of the clock from staying valid for more than 6 seconds. A side with less than the set depth is averaged over the orders found, and a side with no orders is signed as a bid of 0 or an ask of 1 USDC, with a depth of 0 (section 9.4).
- The forward rule: relayer updates only move forward per market. Calder stores the `readAt` of the newest valid relayer update seen on each event market, whether it priced a trade, was outside the move limit or was thin, and refuses an older update with `SourceStale` (decided, section 24.5). A refused bind or sale fails as a whole and changes nothing, so updates reach the reference through marks, which record a thin or out-of-band update as a stale mark instead of failing. Markouts are exempt, and their updates never move the reference or the stored `readAt`, so a markout, which is checked against its fill instead of the clock, can't date the stored `readAt` ahead of the clock. Before, a newer markout update set it, and a compromised key could date one about 62 seconds ahead (1 second past the clock at the fill, plus the 60-second horizon and the 1-second tolerance), making every honest bind, sale and mark on the market fail the forward rule until the clock caught up (section 9.4).
- The relayer move limit (proposed): with the time term min(minutes since the stored `readAt`, 2), by `readAt`, an update can price a bind, sale or mark only if its bid and ask are each within 3¢ + 5¢ × the time term of the market's reference bid and ask, so within at most 13¢. An update outside the band is refused with `SourceStale`, never clamped. Every valid update newer than the stored `readAt` other than a markout's, whether it priced anything or was outside the band, moves the reference toward its bid and ask by at most 5¢ × the time term, at most 10¢, except on a side thinner than the set depth (below). So chaining updates can't add up the 3¢ allowance, and no gap in updates can make one step larger than 10¢. Without the cap on the time term, a market with no used update for 19.4 minutes would accept any price. After a real jump, trading resumes once the reference has followed the venue to within the band: 17.4 minutes for a move from 5¢ to 95¢, as long as the market gets an update at least every 2 minutes, which Calder's marks every minute provide. The per-relayer-key exposure cap isn't adopted, because it limits only binds (sections 9.4 and 12.7).
- A new event market's first reference is set by two valid updates at the set depth from two different approved relayer keys, within 1¢ of each other on bid and on ask and with `readAt`s at most 60 seconds apart (decided, section 24.5). The reference takes the second one's bid and ask. Until then the program keeps the newest update as a candidate, and binds and sales are refused with `SourceStale`. A mark can carry both updates, so Calder's first mark after listing sets the reference. The second update only has to be at least as new as the candidate, because `readAt` is in whole seconds and that mark usually fetches both updates in the same second, and a mark applies its two updates in `readAt` order, so the forward rule doesn't refuse the second. Each Calder market needs its own two updates. The cost is that a compromised key can delay a new market's opening by replacing the candidate, until it is suspended (section 9.4).
- The tail-risk bound uses each event market's bound bid and ask (decided, section 24.5): bound ask = max(reference ask, newest update's ask) and bound bid = min(reference bid, newest update's bid), with the newest update's thin sides counted at the worst price. So an update that is thin or outside the band raises the market's odds in the bound at once and never lowers them below the reference's. It prices nothing. The cost is that a forged update can raise the bound on many markets and trigger top-ups, which come before queued withdrawals, until the next honest mark about a minute later (sections 8.7 and 9.4).
- The program can't check a relayer's prices against the venue. A wrong price is limited by the relayer move limit, the two-key first price, the per-market check, the per-market, per-tag and per-app caps and each app's backing, and lasts until the guardian suspends the key. In T minutes from the market's last honest update, a compromised key can move the prices it gets used by up to 3¢ + 5¢ × T: 28¢ in 5 minutes, 53¢ in 10 and 78¢ in 15, on every event market at once. The emergency pause doesn't stop sales or marks priced by it (sections 9.4, 17.2 and 17.3).
- The guardian response target (proposed): monitoring that alerts when a market's reference moves away from the venue's own book, and a guardian that suspends the key within 15 minutes of an alert. In those 15 minutes alone, a key can move a market's prices by up to 78¢ (sections 17.1 and 17.3).
- The guardian can suspend a relayer key at once, without the timelock (proposed). A suspended key's updates aren't valid for trades (`SourceStale`), marks or markouts, so they don't move any market's reference. Suspending can't move funds, and other relayer keys keep working. With every relayer suspended, event trades are refused and event marks go stale, valued as in section 12.7 (section 17.1). The alternative is to rely on the 3-day registry change alone, which leaves sales and marks priced by a compromised key running for 3 days.
- A suspended key is never valid again (decided, section 24.5). Its suspension ends only when the admin multisig's removal of the key runs through the 3-day timelock, which the guardian can't cancel. The guardian can't lift a suspension, and the program keeps a record of suspended keys, so the same key can't be approved again. To keep relaying, the relayer registers a new key through the normal timelocked approval, so a wrongful suspension costs that relayer a key rotation while other relayer keys keep working. The cost is that a guardian acting wrongly could suspend every key and cancel new approvals, halting event trading for up to about 13 days on mainnet (about 50 minutes on a test network, section 17.4): 3 days for the first queue of its replacement, which it can cancel just before it runs, 7 days for the re-queue, and 3 days for new relayer keys, whose approval it could cancel until it is replaced. For that time every event mark is stale, so withdrawals count every open event market at its largest possible loss, and event claims can't be sold (section 17.1). The alternatives were a suspension that ends on its own after a fixed time, which leaves a reinstated key out of the guardian's reach, or a further suspension after a cooldown.
- A hostile admin can halt event trading with 3 days' notice by queuing the removal of every relayer key, because the guardian can't cancel relayer key removals. Users see the removals in the public timelock queue (sections 17.2 and 17.3).
- `EventMarket.probability` is the midpoint of the relayed bid and ask, for display only. Prices use `bid` and `ask` (section 18.5).
- Event markets are marked from a signed relayer update carried in the mark, as for trades, and event markouts use one too (sections 11.6 and 12.7).
- A mark can use a relayer update thinner than the set depth, which trades can't (decided, section 24.5). It counts the missing depth at the worst price, 1 USDC per share on the ask and 0 on the bid, weighted by depth, so the market's pᵢ can only overstate what the book owes and the drift rule still sees its odds move. A side thinner than the set depth leaves that side of the reference unchanged, and a thin update can't price a trade. The reason is that a thin side's signed price is the average of a few orders, or 0 or 1 USDC for an empty side, not the venue's price at depth. Before, a thin side moved the reference toward its signed price, so an empty side dragged it toward 0 or 1 at 5¢ per minute: on a 6¢ ask empty for 10 minutes, the reference ask reached 56¢, and once the side refilled, honest updates stayed out of band, trades refused and marks stale for about 9.4 more minutes, while the bound counted `yes` at up to 56%. Leaving the reference unchanged is safe for the bound: while the side is thin, the bound still counts the newest update's thin side at the worst price, because it takes the more conservative of the reference and the newest update, and once the side refills it returns to the venue's odds at once. The update still sets the stored `readAt` and moves the other side if that side is at the set depth (section 9.4). For the share price such a mark counts as stale, at the worst case for whoever enters or leaves (section 12.7). The alternative is to refuse thin updates for marks too, which leaves a market whose venue book stays thin with a stale mark and its last pᵢ in the bound for as long as the book is thin.
- A markout carries a fully verified Pyth update, or a valid relayer update exempt from the on-chain freshness limits and the forward rule. Its publish time or `readAt` must be at or after the fill's price time plus the horizon and at most 1 second later (proposed). The program checks it against the fill's recorded price time, not the clock, and doesn't change the feed's last publish time. An event markout's update has to be read within that second, because relayers sign only live reads, but it can be posted later. A relayer update that is thin or outside the band around the fill's own update isn't refused: the markout takes each side at its signed price, and a side with no orders at its value at the fill, and then holds the bid and ask to the band's edge, so the fills followed by the largest moves still count. A markout never counts missing depth at the worst price. That rule keeps marks from understating what the vault owes, but in a markout it showed a move the venue's price didn't make: when the ask side behind a 6¢ `yes` thinned to $250 within the minute, the depth-adjusted ask of 53¢, held to the band at 14¢, put the markout at +57% of the 7¢ cost, and anyone could cause that by sweeping one side of the venue's book. The cost is that a side swept down to a few orders still counts at their prices, held to the band. Markouts never move the reference or the stored `readAt` (section 9.4). For 10 minutes after the fill's price time plus the horizon, anyone can replace a recorded markout with one whose update is closer to that time, and then the closest is final. Updates with the same publish time or `readAt` tie, and the first recorded stays. A fill with no markout for a horizon by then is left out of the score for that horizon (sections 9.4, 10.1 and 11.6). The 10-minute window and the exemption from the freshness limits are decided (section 24.5). The alternative to the window was a tolerance that shrinks with the horizon, which still lets the first poster choose inside it. The alternative to holding markouts to the band was refusing them, which left out of the score the fills followed by the largest moves.
- A claim markout is the change in the claim's fair value per share between the fill and the fill plus the horizon, in the trader's favor, × shares ÷ the fill's cost (its proceeds for a sale), so for claims the base is the cost, as for the claim trading fee (decided, section 24.5). A binary's fair value is its fair odds from the Pyth price and time to expiry at each time, with the σ the fill used. An event `yes` claim's fair value is the midpoint of the bid and ask of the fill's own update, the one that priced it, and, at the fill plus the horizon, the midpoint of the markout's bid and ask held to the band around the fill's update, and `no` is 1 minus it. So an event fill is measured from the price it used, as a perp or binary fill is measured from the Pyth price it used. Measuring from the market's reference instead, which trails the venue by up to the size of each tick and closes the gap at 5¢ per minute, scored a buy made 2 seconds after a 1¢ tick, with no move after it, at 3.1× the 0.5% fee line on a 50¢ claim and 11.9× on a 6¢ claim, and centring the band on the reference clamped real moves at short horizons. A perp markout is the price move in the trader's favor × quantity ÷ size (section 11.6).
- The flow score compares the app's average 60-second markout with the market's fee rate on the markout's base: the tier's trading fee for perps and binaries, and the 0.5% event trading fee for event markets. An app with markets in more than one tier or market type divides each fill's markout by its own market's fee rate before averaging (section 11.6).
- A mark older than 2 minutes, an event mark from a venue book thinner than the set depth, or an event mark whose update was outside the relayer move limit, counts at the worst case for whoever enters or leaves. Withdrawals count the market's largest possible loss: every open position owed its full reserve, or a claim market's larger side paid in full less its premiums, passed through its app's loss order. Deposits count its largest possible gain: every open position losing its whole collateral, or a claim market keeping its premiums with nothing owed. So deposits and withdrawals never have to wait, and a deposit during a relayer or Pyth outage can't buy shares cheaply from the LPs who stay. Backing deposits and withdrawals use the same rule. The alternative is to make deposits wait while any mark is stale (section 12.7).
- A vault or backing withdrawal request can carry a minimum amount (`minAmount`, decided, section 24.5). When the queue is processed, a request that would be paid less than its minimum is skipped and stays queued in its place, and the requests behind it are still paid in order. It is tried again each time the queue is processed, until it would get at least its minimum or its owner cancels it. Nothing is stored for this beyond the request and its minimum. So whoever processes the queue can't make a leaving LP take less than its minimum, for example by paying it while stale marks count markets at their largest possible loss. The cost is that a request whose minimum is above what its shares are worth after a real loss stays queued until its owner cancels it, and a new request waits the full time again. The alternatives were to hold the request while any mark in the vault was stale, which waits longer and longer as the event book grows, or only until the markets stale when it first fell short had fresh marks, after which the minimum no longer applied and the request could be paid with other markets at their largest loss (sections 12.7, 14.1, 14.2 and 18.4).
- An LP or backer can cancel its own withdrawal request before it is paid (`cancelWithdrawal`, decided, section 24.5), which unlocks its shares, and a new request waits the full time again. So a minimum can't keep shares locked against its owner's wishes, while a market stays stale, such as one whose venue book stays thin, or after a real loss. A cancel by anyone but the request's owner fails with `NotOwner` (sections 14.1, 14.2, 18.4 and 18.6).
- Starting capacity applies only to apps that have never posted backing, and only to perps and binaries on Tier 1 feeds, so event markets need backing. A bind past an app's 2,000 or the overall ceiling is refused with `CapacityExceeded`. Apps on starting capacity are exempt from reduce-only (section 11.2). They have no backers, so their backers' cut and blended cut are 0, and their fee reserve limit is zero: after the protocol's 10%, their whole remainder of fees and their trading results go to LPs (sections 11.2 and 12.2).
- An app pausing itself makes its markets reduce-only.
- Withdrawals are priced at payout, not at request.
- Per-market, per-feed, per-tag and per-app caps limit LP allocation, not the total capacity a market uses.
- The blended cut is measured when a result is split. It counts the app's covers open at that moment plus the covers that produced the result, each as it stood just before it closed, settled or was sold, so a result never splits by 0 ÷ 0 when no covers are left open. If the covers counted use no capacity, the result splits by the tier cut of the market where it arose. LP allocation used = capacity used − backing used (section 12.2).
- Backers' cut, of fees and of trading results, is at most 90%, so LPs always keep at least 10% of what is split, whatever the first-loss bonus and the flow multiplier (decided, section 24.5). Every ratio in the fee split, the blended cut and the fee reserve limit is the market's effective ratio, its tier ratio times the app's flow multiplier once the flow score is active. At 1.25 the tier cuts are unchanged at a flow multiplier of 1, and the cap binds only on Tier 3 and event markets of an app whose multiplier is below about 0.78: at 0.5×, an event app's cut is 90% instead of 100% (sections 11.1 and 12.2). The alternative was to use the base tier ratio for the cuts, which keeps a toxic app's backers at the tier cut but doesn't stop a larger bonus from taking LPs' whole cut.
- The fee reserve's 5% limit uses the app's backing × the capacity-weighted average effective ratio of the capacity its markets use, Σ (capacity used × ratio) ÷ Σ capacity used, whether or not the app's whole allocation is in use (decided, section 24.5). It is measured when fees are split, over the app's open covers plus the cover that earned the fee, as for the blended cut. If those covers use no capacity, it uses the ratio of the market where the fee was earned. When the limit falls below what the reserve holds, nothing is taken out, and the reserve stops filling until it is below the limit again. An app 90% in Tier 3 and 10% in Tier 1 by capacity has a ratio of 0.65, so 10,000 of backing gives a limit of 325. SolPerps has one tier, so its cap is 5% of 10,000 × 2 = 1,000 (sections 12.2 and 21.3).
- Withdrawable backing is the app's backing minus the backing used by its positions' reserves and its claim markets' shares of the lock (section 14.2).
- The guardian can only cancel queued timelocked changes, turn the emergency pause on and off, and suspend a relayer key, which is then never valid again. It can't queue changes, change parameters or move funds. While the pause is on, binds and renewals are refused with `Paused`, and closes, sales, redemptions, liquidations, settlement and withdrawals continue (section 17.1).
- The guardian can't block its own replacement. A change to the guardian seat (its members or threshold) that the guardian has cancelled can be queued once more with a 7-day delay (proposed), and the guardian can't cancel that second queue. The 7 days match the wait on backing withdrawals. The alternative is to exempt guardian-seat changes from the cancel altogether (section 17.1).
- Governance and waiting durations are fixed per network when the program is deployed (decided, section 24.5), with the short test-network values proposed in section 17.4. Besides the durations the decision named, the spec puts the council's 72-hour time limit for deciding a dispute in that table, at 1 hour on test networks. It keeps on every network, with the price ages, binary timings, mark freshness, move-limit timings and markout timings the decision named, the other durations that set prices, capacity or fees (the authorization expiry, the σ and typical daily move updates and the flow score's 30 days) and the relayer bond trigger's 5-minute window, which measures the venue (section 17.4).
- The "What changes later" column of the launch trust model is a proposal: other listing signers approved through the timelock, other approved, bonded relayers and resolvers through the registry, more than one volatility publisher or a permissionless job, other keepers running the jobs while Calder keeps running the unpaid ones, Calder's council seats moving to independent members, upgrades ending when the program is made immutable, and the guardian held by signers independent of the admin multisig (section 17.3).
- Refusal names: `TradingCutoff` for a bind or sale inside the pre-expiry cutoff, `DepthTooThin` when either venue side is thinner than the set depth, `Paused` when the emergency pause is on and the trade adds risk, and, at market creation, `ExpiryTooSoon` (binary expiry less than 15 minutes after creation), `MaxMoveTooHigh` (perp `maxMove` above the feed's max move limit) and `FeedNotApproved` (feed not in the registry) (sections 6.5, 18.5 and 18.6).
- A claim whose on-chain cost is above the authorization's max cost, or whose sale proceeds are below `min_proceeds`, fails with `SlippageExceeded`. `QuoteExpired` covers an authorization or an app's signed close used after its expiry. A missing or stale relayer update is `SourceStale`, and so is one older than the newest update seen on the market or outside the relayer move limit, and any event trade before the market's first price is set (sections 9.4, 15, 18.6 and 19).
- Writes that hit a refusal condition throw a `CalderError` with the refusal reason as its code.
- Adding collateral needs no app approval, like the other exits and reductions.
- `apps.create` takes exactly one of `signer` (the public key of the app's backend key; Calder stores only the public key) or `program` (the app's program id). A program-id app is registered by its own program (decided, section 24.5): the registration transaction carries the app program's instruction, `register`, which calls `calder::register_app` signed with the app address, the program-derived address of the program id and the seed `"calder-app"`, followed by Calder's instruction that sets the name and fee. The admin wallet signs, pays and becomes the app's authority. Each program id can be registered by only one app: a second registration is refused with `ProgramAlreadyRegistered`, and one the app address hasn't signed with `Unauthorized`. The app program should make the call only for its own admin, for example its upgrade authority. The program signs each later call with the same address. A backend-signer app is registered by its admin wallet with the signer's public key, as before (sections 15, 18.2 and 19).
- App registration is permissionless: anyone can register an app, with no vote and no approval. What keeps that safe is the starting capacity of at most 2,000 USDC, on Tier 1 perps and binaries only, under the 0.5% overall ceiling (section 11.2), growth only through backing (section 11.1), markets only on registry feeds and venues within their limits (section 6.5), and event markets that pass the listing check (section 9.1). The spec implied this before but didn't say it (sections 5, 15 and 17.2).
- Claim slippage is set at quote time: `market.quote({ outcome, shares, slippageBps })` returns `maxCost`, the cost plus `slippageBps` of it, before fees, with the SDK default when `slippageBps` is left out. `app.authorize(claimQuote, { owner })` binds the market, outcome, shares and `maxCost`, with the owner, a nonce and the quote's `expiresAt` as its expiry, and `ClaimQuote.bind` takes only `{ authorization }` (sections 15, 18.2 and 18.5).
- Precision: USDC amounts have at most 6 decimals, and claim prices and the relayed bid and ask are USDC per share at 6 decimals (6¢ is 60,000 base units). Asset prices use the feed's Pyth exponent, as a `u64` mantissa in Rust. Inputs with more decimals than their precision are rejected. `feeBps` and `slippageBps` are whole numbers, while `borrowRateBpsPerHour` and `yieldBps7d` are outputs that can have decimals (sections 18.1 and 19).
- For event markets, the SDK's `quote.bind` and `claim.sell` fetch a fresh signed update from an approved relayer and add it with its Ed25519 verification instruction. Perp and binary writes carry a fresh, fully verified Pyth update, and `claim.redeem` needs no price (section 18.3). In Rust, Calder reads the Ed25519 instruction through the instructions sysvar (section 19).
- The keeper package's new job ids are `markouts` and `topUpBook`. For event markets, `mark` and `markouts` fetch a signed relayer update and carry it in the transaction, and a market's first mark carries two, from different relayer keys, to set its first price (sections 9.4 and 20).
- The server package's relayer process signs depth-averaged bid and ask updates on request with an approved, bonded relayer key and serves them to the SDK and keepers, and posts results and venue changes with the resolver's bonded wallet. The listing service is a separate process in the same package (section 20).
- The shapes of `Authorization`, the renewal authorization, `position.update`, the event market type (including `bid` and `ask`) and the claim quote type (including `maxCost`), the claim's `split` status and `resolvedFraction`, the pool preview results, the `minAmount` withdrawal option and `cancelWithdrawal`, the signer-or-program registration in `apps.create`, with the app program's `register` instruction, the Rust `register_app` and `auto_renew` option and the `renew`, `update`, `adjust`, `Bind::binary`, `Bind::event`, `Sell::binary`, `Sell::event` and `redeem` calls, and the keeper package, including its dispute, `markouts` and `topUpBook` jobs. Relaying runs in the server package, not the keeper package.

### 24.4 Parameters still to set

Every parameter below has a proposed starting value to confirm before launch, except who holds the council seats outside Calder and who holds the guardian, which need people.

| Parameter | Used in |
| - | - |
| Minimum collateral (proposed 10 USDC) | `BelowMinCollateral` (section 7.2) |
| Cap close reward (proposed 0.25 USDC) | Sections 7.2 and 13 |
| Auto-renewal keeper reward (proposed 0.25 USDC) | Sections 7.6 and 13 |
| Rounding rule for the max move limit (proposed: round down to a whole percent, so the limit is never above 10 × the typical daily move) | Section 7.2 |
| Typical daily move (proposed: published on-chain weekly by the volatility publisher, and each weekly update can move it by at most 25%) | Sections 7.2 and 16 |
| Other tier thresholds (proposed, for Tiers 1, 2 and 3: a cost to move the price 2% on major exchanges of at least $5M, $500K and $50K, Pyth updates at least every 1 s, 2 s and 5 s, and no gap longer than 10 s, 30 s and 60 s in the last 30 days). Volatility and trading hours set the max move limit and the schedule, not the tier. | Section 6.3 |
| Feed net cap (proposed: net size at most 10% of the vault on a Tier 1 feed, 5% on Tier 2 and 1% on Tier 3) | Skew spread and per-feed limit (section 7.1) |
| Claim exposure spread (proposed: rises linearly from 0 to 1¢ per share as exposure approaches its cap, the per-feed binary cap for binaries and the tag cap for event markets) | Sections 8.4, 8.10 and 9.4 |
| Minimum backing to leave reduce-only (proposed 1,000 USDC) | Section 11.4 |
| Flow score (proposed: activates after 30 days and 1,000 fills. The capacity multiplier runs linearly from 1.5× when the average 60-second markout is at or below 0 to 0.5× when it is at or above the market's fee rate on the markout's base, the tier's trading fee or the 0.5% event trading fee, and the fee adjustment from −25% to +50% of Calder's trading fee on the same line. The line's ends are confirmed from `sim/` results, section 24.1, point 11) | Section 11.6 |
| Tier gap buffers for closed markets (proposed 3% for Tier 1, 7% for Tier 2 and 15% for Tier 3) | Section 12.7 |
| Authorization expiry (proposed 30 seconds) and default `slippageBps` (proposed 50, 0.5%) | Sections 15 and 18 |
| Rewards for marks, markouts, claim book top-ups, withdrawals and settlement (proposed: none at launch, because Calder runs them) | Section 16 |
| Per-feed volatility bounds (proposed: set per feed at listing, through the timelock, for example SOL 50% to 200% annualized) | Section 8.3 |
| Relayer and resolver rewards (proposed: none at launch, because Calder runs them) | Sections 5 and 16 |
| Time limit for the council to decide a dispute (proposed 72 hours) | Section 9.7 |
| Who holds the council seats outside Calder, and how they are chosen and replaced (needs people) | Sections 9.7 and 17.1 |
| Material rule change, for the council to void a market (proposed: a change to the resolution source, the outcome definition or the conditions for `yes`, or a change of more than 24 hours to the close time) | Section 9.5 |
| Venue depth for the relayed bid and ask (proposed $500 per side) | Sections 2, 9.4 and 9.9 |
| Daily σ limit (proposed: at most 50% from its value 24 hours earlier, on top of the 20% per-update cap) | Sections 8.3 and 16 |
| Per-feed binary cap (proposed: LP allocation of all binaries on one feed, across every app, at most the tier's per-market cap) | Sections 6.3, 8.3 and 11.3 |
| Starting-capacity ceiling (proposed 0.5% of the vault across all apps on starting capacity) | Sections 11.2, 11.3 and 17.2 |
| Who holds the guardian and the emergency pause (needs people; proposed: a separate small multisig, apart from the admin multisig and the resolution council), and the delay for re-queuing a guardian-seat change the guardian cancelled (proposed 7 days, not cancellable a second time) | Sections 2, 17.1 and 17.3 |
| Admin multisig at launch (proposed: held by the Calder team, 3 of 5 signers, each key on a hardware wallet, with a signing policy that no signer pre-signs a transaction, including a durable-nonce transaction. Every change still waits in the public timelock, where the guardian can cancel it) | Sections 17.1, 17.2 and 17.3 |
| Durations on test networks (proposed, for devnet and testnet: admin timelock 10 minutes, guardian-seat re-queue delay 30 minutes, LP withdrawal wait 5 minutes, backing withdrawal wait 30 minutes, dispute window 30 minutes, council decision time limit 1 hour, council result after 1 hour and void after 1 day from the venue's close, fallback TWAP challenge period 5 minutes. Mainnet keeps the values in this spec, and each network's values are fixed when the program is deployed there) | Section 17.4 |
| Guardian response target (proposed: monitoring that alerts when a market's reference moves away from the venue's own book, and a guardian that suspends the relayer key within 15 minutes of an alert, by when a compromised key can have moved a market's prices by up to 78¢) | Sections 9.4, 17.1 and 17.3 |
| Resolution timeouts (proposed: the council posts a result if none is posted within 7 days of the venue's close, and the market is void if the venue hasn't resolved within 60 days) | Sections 6.6, 9.7 and 9.8 |
| Relayer bond trigger (proposed: a signed bid more than 2¢ above the highest venue trade price, or a signed ask more than 2¢ below the lowest, within 5 minutes either side of the update's `readAt`, with no cut if the venue has no trades in that window). An honest depth-averaged bid sits at or below the best bid, and an honest ask at or above the best ask, while trades happen between the two, so the trigger can be checked from public trade data. | Sections 5, 9.7 and 16 |
| Relayer move limit (proposed: an update prices only within 3¢ + 5¢ × min(minutes since the stored `readAt`, 2) of the market's reference, at most 13¢, and every newer update moves the reference toward it by at most 5¢ × the same minutes, at most 10¢, except on a side thinner than the set depth. A new market's first price needs two updates from different keys within 1¢ of each other on bid and on ask and at most 60 seconds apart) | Sections 2, 9.4, 12.7 and 17.2 |
| Max `down_slots_ratio` for a settlement TWAP (proposed 10%, 100,000 of 1,000,000) | Section 8.9 |
| Challenge period for a fallback settlement window (proposed 1 hour) | Sections 8.9 and 16 |
| Markout timing tolerance (proposed: the update's publish time or `readAt` at most 1 second after the fill's price time plus the horizon). The 10-minute posting window, keeping the closest update posted, is decided (section 24.5). | Section 11.6 |
| Blended cut for trading results (proposed: the first-loss bonus of 1.25 × backing used ÷ capacity used across the app, at most 90%, with the bonus confirmed from `sim/` results, section 24.1, point 10) | Section 12.2 |

### 24.5 Decided since the first draft

- **Tier 1 leverage and maintenance margin.** The first draft paired Tier 1's 20× max leverage with a 5% maintenance margin, so a 20× position opened at its liquidation price. Decided: Tier 1 keeps 20× and its maintenance margin is 2.5% of size. That leaves 2.5% of size between opening and liquidation at max leverage, the same buffer as Tier 2 at 10× with 7.5%. The alternative was to cap Tier 1 at 15× and keep 5% maintenance, which leaves a buffer of about 1.7% (collateral of 6.7% of size).
- **Event markets (option B).** Decided: add event markets that mirror markets on approved prediction venues (section 9), rather than stay oracle-only (option A). Oracle-only kept the data Calder trusts to Pyth, but left the shared reserve's main gain unused, because price binaries fall into at most four asset-class groups. Event markets bring relayers, resolvers, a dispute window and insider-trading risk.
- **The pitch figure.** The $8.9 per reserve dollar figure assumed 100 independent groups priced in pooled mode, which a book of price binaries can't reach and traders wouldn't get at that size. Decided: the pitch quotes about $1.48 of claims per reserve dollar on 10 event markets at 5% and $7.7 on 100 independent event markets at 2%, and says 100 price binaries spread over the four asset classes get no saving under the 0.5 correlation floor (bound about 112.1 against a total payout of 100, sections 1.2 and 8.8). Before, it quoted $8.9 for event markets, next to 71.65 instead of 15.93 of premiums plus reserve for grouped price binaries.
- **Renewal keeps leverage.** Renewal used to keep collateral, so leverage rose with the price: a Tier 2 position at 10× renewed after a 40% rise would have been at 14×, below its maintenance margin. Decided: part of the profit tops up collateral so the position keeps the leverage it has just before renewal, its size ÷ its current collateral (section 7.6). An earlier version used the leverage at bind, which undid collateral the owner had added or removed since.
- **Max move limit capped at 100%.** The limit is min(10 × typical daily move, 100%), so a short's cap price can't fall below zero (section 7.2).
- **App closes for take-profit and stop-loss.** The app that bound a position can close or reduce it while the trader is offline, with the payout always going to the owner. The owner can turn this off (section 7.7).
- **Settings after bind.** `position.update` turns app closes off or on and auto-renewal off without approval, and turns auto-renewal on with the app's approval (section 7.8).
- **`maxLeverage` on `PerpMarket`.** The market type now shows its max leverage (section 18.5).
- **One claim price and one claim book.** Decided: every claim has one price, fair odds plus the markup plus the exposure spread, plus the lag spread for price binaries, with the markup capped at half of (1 − fair odds) (section 8.4). All claims sit in one claim book, and its tail-risk bound sets only the lock, min(bound, Σ qᵢ) − premiums held, never more than the full lock (sections 8.5 and 8.7). App backing is left out of the bound (proposed default, section 24.1, point 3): it still takes first loss and counts in capacity accounting. The program prices every claim on-chain, so claims need no signed quote, and the listing service signs only event listings. Small books are fully locked, and the 10-market event book locks 6,757 instead of 9,400 (section 21.2). Before, every claim quote was priced in full collateral mode and in pooled mode and used the lower price, the pooled check counted app backing and priced premiums by the worst 10% of outcomes with an off-chain exact check, and the quote service signed each claim quote. Pooled prices beat full collateral only from about 1,530 independent markets at 5% and 660 at 2%.
- **Event prices from the bid and ask.** Decided: event markets are priced from the primary venue's bid and ask for `yes`, each averaged over the set depth (proposed $500 per side), signed by approved, bonded relayers on request and carried in the trader's transaction (pull model, section 9.4). Buys pay the ask for `yes` or 1 − bid for `no`, sells receive the bid or 1 − ask, and trades are refused with `SourceStale` without an update at most 30 seconds old and with `DepthTooThin` when either side is too thin. There is no pause. Before, relayers pushed the venue's mid on-chain as a relayed probability, buys and sells needed it no older than 5 seconds, an event market paused after 60 seconds without an update, and the quote service read the venue itself as a second check.
- **Split results.** An event market follows the venue's fractional result: each share pays its outcome's fraction, for example 50¢ on `yes` and 50¢ on `no` (section 9.7). Claims show it as `resolvedFraction` with status `split` (section 18.5).
- **Venue changes after listing.** Any change to rules or close time makes the event market reduce-only, an earlier close time applies at once, and the council can void the market after a material rule change, with refunds at cost (section 9.5).
- **Council independence.** The resolution council is separate from the admin multisig, and Calder holds a minority of its seats (proposed 2 of 5, section 24.2). Disputes are judged only against the venue's published result (sections 9.7 and 17.1).
- **Netting bound.** Decided: the vault counts each feed's positions at their net worst case, computed from Q_L, Q_S, a, b, R_L and R_S and evaluated at four prices (section 11.5). The vault-wide 50% cap, utilization for the borrow rate and withdrawals use it, and app capacity stays gross. Before, the vault counted the larger of all longs' and all shorts' reserves, which understates what it owes when entries differ: 737.50 against 525 in the section 11.5 example.
- **One ledger per app.** Decided: each app keeps one ledger across all its markets, with a per-app fee reserve capped at 5% of its backing × its capacity-weighted effective ratio (section 12.2). Gains anywhere in the app repay LPs, the fee reserve and then backers for losses anywhere in the app before any split, and trading results are split by the blended cut (proposed, section 12.2). Before, each market had its own ledger, which left backers of one-shot claim markets almost none of the edge or a negative expected result: +0.05¢ per share for a 5% event, −3.25¢ for a 50% event and −13.9¢ for a Tier 1 binary at 50% (section 12.4).
- **Lag spread and the 5-minute cutoff.** Decided: price binaries add a lag spread, φ(d2) × √(2/π) × √(max price age ÷ time to expiry) per share, on buys and subtract it on sells, about 1.2¢ at 1 hour and 4.1¢ at 5 minutes at the strike (section 8.4). Binds and sells stop at the pre-expiry cutoff, 5 minutes before expiry, with `TradingCutoff` (section 8.9). Before, binaries had no charge for the oracle's delay, and binds and sells stopped when the 60-second settlement window opened.
- **TWAP checks.** Decided: the settlement TWAP must be fully verified, with `end_time` exactly at the expiry, a 60-second window and `down_slots_ratio` at most 10% (proposed). The program checks `end_time` and `down_slots_ratio` itself, because Pyth's `get_twap_no_older_than` checks only age and window length, and the first full window after prices resume is defined exactly, with a challenge period (proposed 1 hour) that keeps the smallest valid window posted (section 8.9). Before, the spec required only a verified TWAP update with a 60-second window, and didn't define the first full window after prices resume.
- **Oracle rules.** Decided: every Pyth price update must be fully verified and at least as new as the last one used for its feed. Tier 3's max price age is 5 seconds instead of 10. There is no 60-second pause, because the per-trade age check covers stale prices. Prices use each feed's Pyth exponent instead of a fixed 6 decimals (sections 7.1, 10.1, 18.1 and 19). Before, a market with no valid price for 60 seconds paused, and nothing could open, close, change or be liquidated until a fresh price arrived.
- **Event resolution.** Decided: final means Polymarket's resolved status after UMA and Kalshi's settled status. If no result is posted within 7 days of the venue's close the council posts it, and if the venue hasn't resolved within 60 days the market is void and refunded at cost (both proposed). Calder's settlement is final even if the venue later changes its result, and a relayer's bond is cut only on a checkable trigger (section 9.7). Before, "final" wasn't defined, no timeout applied, and a relayer's bond could be cut for odds that didn't match the venue's mid.
- **Starting-capacity limits.** Decided: starting capacity stays at 2,000 per app for apps that have never posted backing, on Tier 1 perps and binaries only, with an overall ceiling of 0.5% of the vault (proposed), and these apps are exempt from reduce-only (section 11.2). Before, it had no overall ceiling and no limit on market type, so many new apps could each claim it (the sybil row in section 17.2).
- **Withdrawals on the net worst case.** Decided: a vault withdrawal is paid only if every feed's net worst case plus the shared reserve stays at or below 50% of the vault after it is paid (section 14.1). The shared reserve counts at no less than the lock, and drift top-ups come before queued withdrawals (proposed, section 24.3). Before, requests stayed queued while utilization was above 50%.
- **Stale marks at worst case.** Decided: a mark older than 2 minutes counts at its worst case, so deposits and withdrawals never have to wait for a mark (section 12.7). For withdrawals that is the market's largest possible loss, passed through its app's loss order. For deposits it is the market's largest possible gain (proposed, section 24.3), so a deposit made while marks are stale can't buy shares cheaply at the expense of the LPs already in the vault. Before, deposits and withdrawals waited until every mark was less than 2 minutes old.
- **Guardian and launch trust model.** Decided: the hard limits and other constants change only through a timelocked program upgrade, until the program is made immutable. A guardian (proposed: a separate small multisig) can only cancel queued changes and suspend a relayer key at once, after which the key is never valid again (section 24.3), and it holds the emergency pause, which can only stop new risk (section 17.1). It can't block its own replacement: a guardian-seat change it cancelled can be queued once more with a 7-day delay that it can't cancel (proposed). Section 17.3 lists what Calder runs at launch and how each role is bounded. Before, the spec said no key could raise the hard limits, didn't say who held the pause, and had no way to cancel a queued change.
- **Relayer suspension until removal.** Decided: a suspended relayer key is never valid again. Its suspension ends only when the admin multisig's removal of the key runs through the 3-day timelock, which the guardian can't cancel, and the guardian can't lift a suspension. To keep relaying, the relayer registers a new key through the normal timelocked approval, so a wrongful suspension costs that relayer a key rotation while other relayer keys keep working (section 17.1). Suspension still takes effect at once, can't move funds and makes the key's updates invalid (`SourceStale`), and the re-queue rule for the guardian's own replacement stays. A guardian acting wrongly could suspend every key and cancel new approvals, halting event trading for up to about 13 days, until it is replaced and new keys are approved (section 17.1). Before, a suspension lasted at most 7 days, after which the key was valid again at once and the guardian couldn't suspend it a second time, so a key reinstated after a false alarm stayed out of the guardian's reach for the whole 3-day removal if it was compromised later. Before that, the guardian could cancel a key's reinstatement, and a change to the guardian seat lifted every relayer suspension.
- **Guardian response target.** Decided: the launch trust model states a guardian response target (proposed: monitoring that alerts when a market's reference moves away from the venue's own book, and a guardian that suspends the key within 15 minutes of an alert, sections 9.4, 17.1 and 17.3). The move limit only slows a compromised key, to about 3¢ + 5¢ per minute on every event market at once, 78¢ in 15 minutes, so ending the damage depends on the suspension. Before, the spec said the guardian had time to suspend a key but stated no response time.
- **Correlation floor between asset classes.** Decided: price binaries keep the 0.5 correlation floor between asset-class groups (section 8.6). 100 price binaries at 2% spread evenly over the four classes have a bound of about 112.1, above their total payout of 100, so the book stays fully locked at 97 and price binaries save capital mainly through offsetting claims on one feed (section 8.8). The alternatives were to treat asset classes as independent, which gives that book a bound of about 71.65 but understates a broad sell-off, or to use measured correlations between pairs of classes.
- **Relayer updates move forward, within a move limit.** Decided: relayer updates only move forward per market. An update must be at least as new as the newest valid update seen on its market, whether that one priced a trade, was outside the move limit or was thin, so a trader can't choose an older update that suits them (section 9.4). With it comes the relayer move limit (proposed): an update can price a bind, sale or mark only if its bid and ask are within 3¢ + 5¢ × min(minutes since the stored `readAt`, 2) of the market's reference, at most 13¢, and is refused with `SourceStale`, never clamped, otherwise. Every newer valid update, used or not, moves the reference toward it by at most 5¢ × the same minutes, at most 10¢, except on a side thinner than the set depth, and a new market's first reference needs two updates from different keys within 1¢ of each other and at most 60 seconds apart, the second at least as new as the first. So no single step can move a market's price by more than 13¢, even after an outage or on a new market, and chaining updates can't walk it faster than 5¢ per minute. A compromised key can still walk a market by about 3¢ + 5¢ per minute until the guardian suspends it. After a real jump, trading resumes once the reference has followed the venue to within the band, 17.4 minutes for a move from 5¢ to 95¢. A mark that can't get an update inside the band counts as stale (section 12.7), and markouts are held to the band around their fill's own update and never move the reference or the stored `readAt` (section 11.6). The per-relayer-key exposure cap wasn't adopted, because it limits only binds. Before, a trader could carry any valid update up to 5 seconds old, and nothing on-chain limited a relayer's prices. The first version of the move limit grew the band by 5¢ per minute since the last update used, with no ceiling, didn't move the reference on an out-of-band mark, and let a market's first update through with only the other checks. So on a new market, or on any market after 19.4 minutes without a used update, a compromised key could set any price.
- **Event odds in the bound.** Decided: the tail-risk bound counts each event market at the more conservative of its reference's odds and its newest update's, used or not, with thin sides at the worst price: bound ask = max(reference ask, newest update's ask) and bound bid = min(reference bid, newest update's bid) (sections 8.7 and 9.4). A newer update can raise the odds but never lower them below the reference's, and it prices nothing. Before, a mark outside the move limit left the market's last pᵢ in the bound, so after a real jump from 5¢ to 95¢ the bound counted 5% for about 17 minutes.
- **Thin venue sides.** Decided: a relayer signs a side with no orders as a bid of 0 or an ask of 1 USDC, with a depth of 0, and a side below the set depth at the average of the orders found. A thin update can't price binds or sales (`DepthTooThin`), and a side thinner than the set depth leaves that side of the reference unchanged, while the update still sets the stored `readAt`. A mark counts its missing depth at the worst price, the mark counts as stale for the share price, and the update can raise the market's odds in the bound. A markout takes a thin side at its signed price and an empty side at its value at the fill (sections 9.4, 11.6 and 12.7). Before, the spec didn't say what a relayer signs for a thin side or whether a thin mark moved the reference. A later draft moved the reference toward a thin side's signed price, so an empty side dragged it toward 0 or 1 at 5¢ per minute, and counted a markout's missing depth at the worst price.
- **Claim markouts.** Decided: a claim markout is the change in the claim's fair value per share between the fill and the fill plus the horizon, in the trader's favor, × shares ÷ the fill's cost. A binary's fair value comes from its fair odds with Pyth and σ, and an event claim's from the midpoint of the bid and ask of the fill's own update. The flow score divides by the market's fee rate on that base: the tier's trading fee for binaries, and 0.5% for event markets. A markout whose update is outside the band around the fill's update, or thin, is held to the band's edge instead of refused, with a thin side at its signed price and an empty side at its value at the fill, so the fills followed by the largest moves still count (section 11.6). Before, the spec didn't define the price moved or the size for claims, and left out of the score the fills whose venue price moved beyond the move limit or whose book thinned. A later draft measured event fills from the market's reference, which trails the venue after every tick, and counted a thin markout side's missing depth at the worst price, so a fill with no information after a tick, or one whose venue side thinned within the horizon, scored as toxic.
- **Withdrawal minimums.** Decided: a request that would be paid less than its `minAmount` is skipped and stays queued in its place, the requests behind it are still paid in order, and it is tried again each time the queue is processed until it clears or its owner cancels it with `cancelWithdrawal` (section 14.1). It needs no state beyond the request and its minimum. Before, it waited until every mark in the vault was fresh, which gets rarer as stale event marks become routine. A later draft held it only by the markets whose stale marks lowered its amount when it first fell short and then paid it at any price, so it could still be paid with other markets at their largest loss, and it needed a per-request set of markets.
- **Refreshing a and b deferred to v2.** Decided: v1 keeps the lowest long entry a and the highest short entry b as they are until their side empties (section 11.5). The bound stays safe and only loses netting efficiency on the busiest feeds, so a refresh crank or entry buckets wait for v2 (section 23).
- **Fee reserve limit across tiers.** Decided: the fee reserve's 5% limit uses the app's backing × the capacity-weighted average effective ratio of the capacity its markets use, Σ (capacity used × ratio) ÷ Σ capacity used (section 12.2). 90% of capacity in Tier 3 and 10% in Tier 1 gives a ratio of 0.65, so 10,000 of backing gives a limit of 325. A single-tier app such as SolPerps keeps its tier's ratio (section 21.3). Before, the spec proposed the highest tier ratio among the app's markets, which for that app would give a limit of 1,000.
- **First-loss bonus.** Decided: the 1.25 multiplier on backers' share of fees and trading results is named the first-loss bonus (sections 2 and 12.2). Its value stays proposed until `sim/` reports backers' and LPs' returns for values from 1.25 to 2 (section 24.1, point 10). Before, the spec called it the premium for losing first, while premium also means what traders pay for claims.
- **Backers' cut capped at 90%.** Decided: backers' cut = min(90%, first-loss bonus × backing share), and the same cap applies to the blended cut, so LPs always keep at least 10% of what is split (section 12.2). The backing share uses the market's effective ratio, after the flow multiplier. At 1.25 the tier cuts (41.7%, 62.5% and 83.3%) are unchanged, and `sim/` tests bonus values from 1.25 to 2 with the cap applied (section 24.1, point 10). An app on starting capacity has no backers, so its backers' cut is 0 and its remainder goes to LPs (sections 11.2 and 12.2). Before, the cut was capped at 100%, so from a bonus of 1.5, and for an event app at the 0.5× end of the flow multiplier at 1.25, LPs could get none of a market's fees or gains while still taking its losses after backing and the fee reserve. The spec also gave a starting-capacity app's fee share to backers it didn't have.
- **Rules added in review.** Decided, as written in section 24.3: a claim sale is paid first from the sold shares' own premiums, then through the app's loss order (section 12.4); withdrawal requests can carry an optional `minAmount` and can be cancelled with `cancelWithdrawal` (sections 14.1, 14.2 and 18.4 to 18.6); markouts have a 10-minute replacement window and are exempt from the on-chain freshness limits (section 11.6); a relayer update's `readAt` can be at most 1 second ahead of the on-chain clock (section 9.4); and a mark from a thin venue book prices the missing depth at the worst price and counts as stale for the share price (section 12.7).
- **SDK names and calls.** Decided: `createCalder` and `createKeeper`. `apps.create` takes the signer's public key or the app's program id. Claim authorizations bind market, outcome, shares and max cost, `EventMarket` has `bid` and `ask`, `Bind::binary` takes no quote and `Bind::event` takes the relayer's signed update. The refusals add `TradingCutoff`, `Paused`, `DepthTooThin`, `ExpiryTooSoon`, `MaxMoveTooHigh` and `FeedNotApproved`, and the keeper package adds `markouts` and `topUpBook` (sections 18 to 20). Before, the factories were `create_calder` and `create_keeper`, and claim binds carried a signed quote from the quote service.
- **Program-id apps registered by their own program.** Decided: a program-id app is registered by a call from its own program to `calder::register_app`, signed with its app address, the program-derived address of its program id and the seed `"calder-app"`, so only the program itself can register its program id. The admin wallet signs too, pays and becomes the app's authority, and `apps.create` sends the program's instruction as `register`, in the same transaction as the instruction that sets the app's name and fee. Each program id can be registered by only one app, and a second registration is refused with `ProgramAlreadyRegistered` (sections 15, 18.2 and 19). Signer apps are unchanged: the admin wallet registers the signer's public key. Before, nothing in registration proved control of the program, so anyone could register another app's program id under their own app first and squat it.
- **Durations per network.** Decided: governance and waiting durations are set for each network when the program is deployed and are fixed there, so no parameter change can alter them, and on mainnet changing one takes a timelocked program upgrade. Mainnet keeps the values in this spec, and devnet and testnet use short ones (proposed, section 17.4), for example a 10-minute timelock instead of 3 days, 5 minutes instead of 24 hours for LP withdrawals and 30 minutes instead of 7 days for backing. Pricing and safety durations are the same on every network, so tests behave as mainnet does. Figures that follow from governance and waiting durations, such as the 13-day hostile-guardian halt, are mainnet figures. Before, the spec had one set of durations, so an integration on a test network waited 3 days for every queued change and 7 days for every backing withdrawal.
- **No token voting in v1.** Decided: governance is the admin multisig with its timelock, the guardian and the resolution council, and LPs and backers don't vote. Their protections are the public queue, withdrawal (a 24-hour wait for LPs and 7 days for backing on mainnet), the hard limits and the guardian's cancel (section 17.1). A veto by LPs and backers on queued changes is a possible later addition (section 23). Before, the spec didn't say whether LPs or backers had any say in queued changes.

---

## 25. Agreed repository layout

This is the agreed layout for the implementation:

```
calder/
├── README.md
├── package.json
├── pnpm-workspace.yaml
├── tsconfig.base.json
├── .env.example
├── .gitignore
├── .github/
│   └── workflows/
│       ├── contracts.yaml
│       └── packages.yaml
├── contracts/
│   ├── Anchor.toml
│   ├── Cargo.toml
│   ├── programs/
│   │   ├── calder/
│   │   │   ├── Cargo.toml
│   │   │   ├── src/
│   │   │   │   ├── lib.rs
│   │   │   │   ├── constants.rs
│   │   │   │   ├── errors.rs
│   │   │   │   ├── events.rs
│   │   │   │   ├── state/
│   │   │   │   │   ├── mod.rs
│   │   │   │   │   ├── protocol.rs
│   │   │   │   │   ├── vault.rs
│   │   │   │   │   ├── backing.rs
│   │   │   │   │   ├── app.rs
│   │   │   │   │   ├── market.rs
│   │   │   │   │   ├── feed.rs
│   │   │   │   │   ├── venue.rs
│   │   │   │   │   ├── cover.rs
│   │   │   │   │   ├── reserve.rs
│   │   │   │   │   ├── risk.rs
│   │   │   │   │   ├── markout.rs
│   │   │   │   │   ├── bond.rs
│   │   │   │   │   ├── relayer.rs
│   │   │   │   │   ├── dispute.rs
│   │   │   │   │   ├── timelock.rs
│   │   │   │   │   └── withdrawal.rs
│   │   │   │   ├── instructions/
│   │   │   │   │   ├── mod.rs
│   │   │   │   │   ├── admin/
│   │   │   │   │   │   ├── mod.rs
│   │   │   │   │   │   ├── protocol.rs
│   │   │   │   │   │   ├── feeds.rs
│   │   │   │   │   │   ├── venues.rs
│   │   │   │   │   │   ├── timelock.rs
│   │   │   │   │   │   └── pause.rs
│   │   │   │   │   ├── apps/
│   │   │   │   │   │   ├── mod.rs
│   │   │   │   │   │   ├── register.rs
│   │   │   │   │   │   ├── update.rs
│   │   │   │   │   │   ├── markets.rs
│   │   │   │   │   │   └── tags.rs
│   │   │   │   │   ├── perps/
│   │   │   │   │   │   ├── mod.rs
│   │   │   │   │   │   ├── bind.rs
│   │   │   │   │   │   ├── adjust.rs
│   │   │   │   │   │   ├── close.rs
│   │   │   │   │   │   ├── renew.rs
│   │   │   │   │   │   └── update.rs
│   │   │   │   │   ├── claims/
│   │   │   │   │   │   ├── mod.rs
│   │   │   │   │   │   ├── bind.rs
│   │   │   │   │   │   ├── sell.rs
│   │   │   │   │   │   └── redeem.rs
│   │   │   │   │   ├── pools/
│   │   │   │   │   │   ├── mod.rs
│   │   │   │   │   │   ├── deposit.rs
│   │   │   │   │   │   ├── withdraw.rs
│   │   │   │   │   │   └── complete.rs
│   │   │   │   │   ├── relayers/
│   │   │   │   │   │   ├── mod.rs
│   │   │   │   │   │   ├── register.rs
│   │   │   │   │   │   └── bond.rs
│   │   │   │   │   ├── council/
│   │   │   │   │   │   ├── mod.rs
│   │   │   │   │   │   ├── decide.rs
│   │   │   │   │   │   ├── post.rs
│   │   │   │   │   │   ├── void.rs
│   │   │   │   │   │   └── cut.rs
│   │   │   │   │   └── keeper/
│   │   │   │   │       ├── mod.rs
│   │   │   │   │       ├── liquidate.rs
│   │   │   │   │       ├── cap.rs
│   │   │   │   │       ├── renew.rs
│   │   │   │   │       ├── mark.rs
│   │   │   │   │       ├── markout.rs
│   │   │   │   │       ├── topup.rs
│   │   │   │   │       ├── settle.rs
│   │   │   │   │       ├── volatility.rs
│   │   │   │   │       ├── resolve.rs
│   │   │   │   │       └── dispute.rs
│   │   │   │   └── math/
│   │   │   │       ├── mod.rs
│   │   │   │       ├── spread.rs
│   │   │   │       ├── odds.rs
│   │   │   │       ├── risk.rs
│   │   │   │       ├── fees.rs
│   │   │   │       ├── capacity.rs
│   │   │   │       ├── netting.rs
│   │   │   │       ├── relay.rs
│   │   │   │       └── waterfall.rs
│   │   │   └── tests/
│   │   │       └── vectors.rs
│   │   └── demo-perps/
│   │       ├── Cargo.toml
│   │       └── src/
│   │           ├── lib.rs
│   │           ├── state.rs
│   │           └── instructions.rs
│   ├── crates/
│   │   └── calder-cpi/
│   │       ├── Cargo.toml
│   │       └── src/
│   │           ├── lib.rs
│   │           ├── accounts.rs
│   │           ├── perps.rs
│   │           └── claims.rs
│   └── tests/
│       ├── vault.test.ts
│       ├── backing.test.ts
│       ├── perps.test.ts
│       ├── renewal.test.ts
│       ├── netting.test.ts
│       ├── loss-order.test.ts
│       ├── claims.test.ts
│       ├── events.test.ts
│       ├── authorization.test.ts
│       └── admin.test.ts
├── packages/
│   ├── core/
│   │   ├── package.json
│   │   ├── tsconfig.json
│   │   ├── src/
│   │   │   ├── index.ts
│   │   │   ├── types.ts
│   │   │   ├── units.ts
│   │   │   ├── tiers.ts
│   │   │   ├── fees.ts
│   │   │   ├── borrow.ts
│   │   │   ├── spread.ts
│   │   │   ├── reserve.ts
│   │   │   ├── capacity.ts
│   │   │   ├── netting.ts
│   │   │   ├── loss-order.ts
│   │   │   ├── renewal.ts
│   │   │   ├── digital-odds.ts
│   │   │   ├── tail-risk.ts
│   │   │   ├── claim-pricing.ts
│   │   │   └── relay-limits.ts
│   │   └── test/
│   │       ├── vectors.test.ts
│   │       ├── renewal.test.ts
│   │       └── claim-pricing.test.ts
│   ├── bindings/
│   │   ├── package.json
│   │   ├── tsconfig.json
│   │   └── src/
│   │       ├── index.ts
│   │       ├── idl.ts
│   │       ├── accounts.ts
│   │       ├── instructions.ts
│   │       └── addresses.ts
│   ├── sdk/
│   │   ├── package.json
│   │   ├── tsconfig.json
│   │   ├── src/
│   │   │   ├── index.ts
│   │   │   ├── create-calder.ts
│   │   │   ├── apps.ts
│   │   │   ├── markets.ts
│   │   │   ├── perp-market.ts
│   │   │   ├── claim-market.ts
│   │   │   ├── quotes.ts
│   │   │   ├── position.ts
│   │   │   ├── claim.ts
│   │   │   ├── covers.ts
│   │   │   ├── pools.ts
│   │   │   ├── authorization.ts
│   │   │   ├── relayer.ts
│   │   │   ├── watch.ts
│   │   │   ├── errors.ts
│   │   │   └── types.ts
│   │   └── test/
│   │       ├── quotes.test.ts
│   │       ├── position.test.ts
│   │       ├── claim.test.ts
│   │       └── pools.test.ts
│   ├── keeper/
│   │   ├── package.json
│   │   ├── tsconfig.json
│   │   └── src/
│   │       ├── index.ts
│   │       ├── liquidate.ts
│   │       ├── cap-close.ts
│   │       ├── auto-renew.ts
│   │       ├── mark.ts
│   │       ├── markouts.ts
│   │       ├── top-up-book.ts
│   │       ├── withdrawals.ts
│   │       ├── settle.ts
│   │       └── disputes.ts
│   └── ui/
│       ├── package.json
│       ├── tsconfig.json
│       └── src/
│           ├── index.ts
│           ├── calder-provider.tsx
│           ├── wallet-button.tsx
│           ├── amount-input.tsx
│           └── format.ts
├── server/
│   ├── package.json
│   ├── tsconfig.json
│   └── src/
│       ├── common/
│       │   ├── config.ts
│       │   ├── rpc.ts
│       │   ├── signer.ts
│       │   └── logger.ts
│       ├── listing/
│       │   ├── index.ts
│       │   ├── routes.ts
│       │   ├── event-listing.ts
│       │   └── tags.ts
│       ├── keeper/
│       │   ├── index.ts
│       │   ├── scheduler.ts
│       │   └── jobs/
│       │       ├── liquidations.ts
│       │       ├── cap-closes.ts
│       │       ├── auto-renewals.ts
│       │       ├── marks.ts
│       │       ├── markouts.ts
│       │       ├── book-top-ups.ts
│       │       ├── volatility.ts
│       │       ├── withdrawals.ts
│       │       └── settlement.ts
│       └── relayer/
│           ├── index.ts
│           ├── prices.ts
│           ├── results.ts
│           └── venues/
│               ├── polymarket.ts
│               └── kalshi.ts
├── apps/
│   ├── web/
│   │   ├── package.json
│   │   ├── app/
│   │   │   ├── layout.tsx
│   │   │   ├── page.tsx
│   │   │   ├── vault/
│   │   │   │   └── page.tsx
│   │   │   └── backing/
│   │   │       ├── page.tsx
│   │   │       └── [app]/
│   │   │           └── page.tsx
│   │   ├── components/
│   │   │   ├── hero.tsx
│   │   │   ├── how-it-works.tsx
│   │   │   ├── vault-stats.tsx
│   │   │   ├── deposit-form.tsx
│   │   │   ├── withdraw-form.tsx
│   │   │   └── backing-list.tsx
│   │   └── public/
│   ├── demo-perps/
│   │   ├── package.json
│   │   ├── app/
│   │   │   ├── layout.tsx
│   │   │   └── page.tsx
│   │   ├── components/
│   │   │   ├── order-form.tsx
│   │   │   ├── position-list.tsx
│   │   │   └── price-chart.tsx
│   │   └── lib/
│   │       └── program.ts
│   └── demo-predictions/
│       ├── package.json
│       ├── app/
│       │   ├── layout.tsx
│       │   ├── page.tsx
│       │   ├── markets/
│       │   │   └── [id]/
│       │   │       └── page.tsx
│       │   └── api/
│       │       └── authorize/
│       │           └── route.ts
│       └── components/
│           ├── market-card.tsx
│           ├── claim-form.tsx
│           └── claim-list.tsx
├── vectors/
│   ├── fees.json
│   ├── borrow.json
│   ├── spread.json
│   ├── reserve.json
│   ├── capacity.json
│   ├── netting.json
│   ├── renewal.json
│   ├── loss-order.json
│   ├── digital-odds.json
│   ├── claim-pricing.json
│   ├── tail-risk.json
│   └── relay-limits.json
├── sim/
│   ├── package.json
│   └── src/
│       ├── index.ts
│       ├── scenarios.ts
│       ├── perps.ts
│       ├── claims.ts
│       └── report.ts
├── docs/
│   ├── spec.md
│   ├── app-integration.md
│   ├── program-integration.md
│   ├── lp-guide.md
│   ├── backer-guide.md
│   └── keeper-guide.md
├── research/
│   ├── README.md
│   ├── solana-evidence.md
│   ├── paper-notes.md
│   ├── worldsfair-related-projects.md
│   ├── long-tail-hackathon.md
│   ├── papers/
│   ├── data/
│   └── scripts/
├── scripts/
│   ├── deploy-devnet.ts
│   ├── seed-devnet.ts
│   ├── sync-bindings.ts
│   └── check-invariants.ts
└── deploy/
    ├── Dockerfile
    └── compose.yaml
```

**Naming.**

- Names that tools require keep their standard form: `Cargo.toml`, `Anchor.toml`, `package.json`, `tsconfig.json`, `README.md`, `Dockerfile`, and the Next.js `page.tsx`, `layout.tsx`, `route.ts` and bracketed route folders such as `[id]` and `[app]`.
- Rust files use single words, because Rust file names can't contain hyphens.
- Everything else is kebab-case, with at most two hyphens. The files already in `research/` keep their current names, some of which have more hyphens.

**Dependency direction.**

```
apps     → sdk → bindings, core
apps     → ui
server   → sdk, keeper, core
keeper   → bindings, core
ui       → sdk
sim      → core
bindings ← generated from contracts
```

**What the less obvious parts are for.**

- `vectors/` holds shared test cases that both the Rust program (`contracts/programs/calder/tests/vectors.rs`) and `packages/core` (`test/vectors.test.ts`) must pass, so on-chain and off-chain math can't drift apart. They cover fees, borrow fees, spreads, reserves, capacity, the net worst case (`netting.json`), renewal, the loss order, digital odds, claim pricing (with the markup cap and the lag spread), the tail-risk bound and the relayer limits (`relay-limits.json`, section 9.4): the band and the reference step with their 2-minute cap, chained updates seconds apart, a gap of more than 2 minutes, a real jump from 5¢ to 95¢ resuming after 17.4 minutes, out-of-band updates moving the reference and thin sides leaving their side of it unchanged, the first price from two agreeing keys (including two updates in the same `readAt` second, applied in `readAt` order, and refused with one key, two disagreeing keys or updates more than 60 seconds apart), the bound bid and ask, and markouts held to the band around the fill's own update, with thin sides at their signed price and empty sides at their value at the fill, never moving the reference or the stored `readAt`.
- `packages/core` holds the off-chain copy of the protocol math: units, tiers, fees, borrow fees, spreads (skew, exposure and lag), reserves, capacity, netting, the loss order, renewal, digital odds, the tail-risk bound, claim pricing and the relayer limits (`relay-limits.ts`, matching the program's `math/relay.rs`).
- The program's `state/` holds, besides the accounts named after their contents, the claim book's per-group risk sums (`risk.rs`), markouts (`markout.rs`), relayer and resolver bonds (`bond.rs`), disputes (`dispute.rs`) and the timelock queue (`timelock.rs`). The vault's account (`vault.rs`) keeps the borrow index and when it was last rolled forward, each position's cover (`cover.rs`) the index stored at its last charge, and each market account the sum of its positions' reserves and the sum of each reserve × its stored index (section 7.5). Each app's account (`app.rs`) keeps its authority and its signer key or its program id, and a program id can be in only one app's account (section 15). Each feed's account (`feed.rs`) keeps its netting state (Q_L, Q_S, a, b, R_L and R_S, section 11.5) and the last Pyth publish time used. Each event market's account (`market.rs`) keeps its relayer state (section 9.4): the reference bid and ask, the stored `readAt`, the bound bid and ask from the newest update, and, until its first price is set, the candidate update and the key that signed it. Each fill's markout record keeps what its markouts are measured from: the bid and ask of an event fill's own update, and the σ of a binary fill (section 11.6). `withdrawal.rs` holds each queued vault or backing withdrawal request: its owner, the shares or backing tokens it locks, `readyAt` and optional `minAmount`. A request below its minimum keeps its place in the queue with nothing else stored (section 14.1). `relayer.rs` holds each approved relayer key, its bond and whether the guardian has suspended it, and keeps a suspended key's record after its removal, so the same key can't be approved again (section 17.1).
- The program's `instructions/` registers apps (`apps/register.rs`): a backend signer key named by the admin wallet, or a program id through the app program's `register_app` call signed with its app address, refusing a program id that another app already has (section 15). It also adds tags to listed markets with a listing service signature (`apps/tags.rs`), registers and bonds relayers and resolvers once the registry approves them (`relayers/`), runs the resolution council's decisions, results after 7 days, voids and bond cuts (`council/`), and records markouts and tops up the claim book (`keeper/markout.rs` and `keeper/topup.rs`). `admin/timelock.rs` includes the guardian's cancel, and `admin/pause.rs` is the guardian's emergency pause and relayer suspension.
- The program's `constants.rs` holds its constants, including the hard limits and the governance and waiting durations, with one set of durations for each network, chosen when the program is built and deployed for that network (section 17.4).
- `packages/bindings` is generated from the program in `contracts/` (`scripts/sync-bindings.ts`).
- `packages/sdk/src/relayer.ts` fetches signed bid and ask updates from relayers and builds their Ed25519 verification instructions (section 18.3).
- `packages/ui` holds front-end pieces shared by the three apps.
- `server` is one package with three entry points (`listing`, `keeper` and `relayer`), run as separate processes from one Docker image (`deploy/Dockerfile`). `listing` checks and signs event listings and their tags and signs no prices. `relayer/prices.ts` signs depth-averaged bid and ask updates on request.
- `sim` replays perp and claim scenarios against `packages/core` and reports the results.
- `apps/demo-perps` uses the program integration path (`contracts/programs/demo-perps` and `apps/demo-perps/lib/program.ts`), and its program registers itself through `calder::register_app`, only when its upgrade authority asks (section 19). `apps/demo-predictions` uses the server authorization path (`apps/demo-predictions/app/api/authorize/route.ts`).
- `research/` holds the evidence, paper notes, data snapshots and collection scripts this spec cites (section 22).
- `.gitignore` covers every `node_modules` folder, including `research/scripts/node_modules`.
- `docs/spec.md` will hold this spec. Its links to `research/` are relative to the repository root, so they must change to `../research/` when the spec moves to `docs/spec.md`.
