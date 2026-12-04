//! Checks src/math against the shared vectors in vectors/*.json, with the same per-function
//! adapters as packages/core/test/vectors.test.ts, so on-chain and off-chain math can't drift apart.

use std::fs;
use std::path::PathBuf;

use anchor_lang::prelude::Pubkey;
use serde_json::{json, Map, Value};

use calder::constants::Tier;
use calder::errors::CalderError;
use calder::math::capacity::{self, CapacityUse, LpCap, LpCapCheck, PerMarketCheck, StartingCapacityCheck};
use calder::math::fees;
use calder::math::netting::{self, FeedNetting};
use calder::math::odds::{self, BinaryPriceInput, ClaimPrice};
use calder::math::relay::{self, BidAsk, RelayState, RelayerUpdate, VenueTrades};
use calder::math::risk::{
    self, BinaryClaims, BookRisk, EventClaims, GroupKey, MarketRef, PerpSideSums, PositionPortion, RenewalInput,
};
use calder::math::spread;
use calder::math::waterfall::{self, AppLedger, ClaimSettlementInput, MarkInput, MarkResults, PoolMark, Settlement};
use calder::math::{Direction, Outcome, Side, TradeSide, BPS, SCALE};
use calder::state::{AssetClass, MarketKind};

const FILES: [&str; 12] = [
    "borrow.json",
    "capacity.json",
    "claim-pricing.json",
    "digital-odds.json",
    "fees.json",
    "loss-order.json",
    "netting.json",
    "relay-limits.json",
    "renewal.json",
    "reserve.json",
    "spread.json",
    "tail-risk.json",
];

fn vectors_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../../vectors")
}

fn text(value: &Value) -> &str {
    value.as_str().unwrap_or_else(|| panic!("expected a string, got {value}"))
}

fn u(value: &Value) -> u128 {
    text(value).parse().unwrap_or_else(|_| panic!("not an unsigned integer: {value}"))
}

fn i(value: &Value) -> i128 {
    text(value).parse().unwrap_or_else(|_| panic!("not an integer: {value}"))
}

fn u64_of(value: &Value) -> u64 {
    u64::try_from(u(value)).expect("fits u64")
}

fn i64_of(value: &Value) -> i64 {
    i64::try_from(i(value)).expect("fits i64")
}

fn flag(value: &Value) -> bool {
    value.as_bool().unwrap_or(false)
}

fn s<T: ToString>(value: T) -> Value {
    Value::String(value.to_string())
}

fn ok<T>(result: Result<T, CalderError>) -> T {
    result.unwrap_or_else(|error| panic!("unexpected {}", error.name()))
}

fn refusal(result: Result<(), CalderError>) -> Value {
    match result {
        Ok(()) => json!({ "refusal": null }),
        Err(error) => json!({ "refusal": error.name() }),
    }
}

fn side(value: &Value) -> Side {
    match text(value) {
        "long" => Side::Long,
        "short" => Side::Short,
        other => panic!("unknown side {other}"),
    }
}

fn trade(value: &Value) -> TradeSide {
    match text(value) {
        "buy" => TradeSide::Buy,
        "sell" => TradeSide::Sell,
        other => panic!("unknown trade side {other}"),
    }
}

fn direction(value: &Value) -> Direction {
    match text(value) {
        "above" => Direction::Above,
        "below" => Direction::Below,
        other => panic!("unknown direction {other}"),
    }
}

fn outcome(value: &Value) -> Outcome {
    match text(value) {
        "yes" => Outcome::Yes,
        "no" => Outcome::No,
        other => panic!("unknown outcome {other}"),
    }
}

fn tier(value: &Value) -> Option<Tier> {
    match value.as_u64() {
        None => None,
        Some(1) => Some(Tier::One),
        Some(2) => Some(Tier::Two),
        Some(3) => Some(Tier::Three),
        Some(other) => panic!("unknown tier {other}"),
    }
}

fn kind(value: &Value) -> MarketKind {
    match text(value) {
        "perp" => MarketKind::Perp,
        "binary" => MarketKind::Binary,
        "event" => MarketKind::Event,
        other => panic!("unknown market type {other}"),
    }
}

fn asset_class(value: &Value) -> AssetClass {
    match text(value) {
        "crypto" => AssetClass::Crypto,
        "metals" => AssetClass::Metals,
        "fx" => AssetClass::Fx,
        "equities" => AssetClass::Equities,
        other => panic!("unknown asset class {other}"),
    }
}

fn padded(name: &str) -> [u8; 32] {
    let bytes = name.as_bytes();
    assert!(bytes.len() <= 32, "{name} is longer than 32 bytes");
    let mut padded = [0u8; 32];
    padded[..bytes.len()].copy_from_slice(bytes);
    padded
}

fn key(value: &Value) -> Pubkey {
    Pubkey::new_from_array(padded(text(value)))
}

fn key_name(key: &Pubkey) -> String {
    String::from_utf8(key.to_bytes().iter().copied().take_while(|byte| *byte != 0).collect()).expect("ASCII key")
}

fn array(value: &Value) -> &Vec<Value> {
    value.as_array().unwrap_or_else(|| panic!("expected an array, got {value}"))
}

/// formatUnits from packages/core/src/units.ts for a non-negative value.
fn format_units(value: u128, decimals: usize) -> String {
    let digits = format!("{value:0>width$}", width = decimals + 1);
    let (whole, fraction) = digits.split_at(digits.len() - decimals);
    let fraction = fraction.trim_end_matches('0');
    if fraction.is_empty() {
        whole.to_string()
    } else {
        format!("{whole}.{fraction}")
    }
}

fn uses(value: &Value) -> Vec<CapacityUse> {
    array(value).iter().map(|item| CapacityUse { capacity: u(&item["capacity"]), ratio: u(&item["ratio"]) }).collect()
}

fn ledger_of(value: &Value) -> AppLedger {
    AppLedger {
        backing: u(&value["backing"]),
        fee_reserve: u(&value["feeReserve"]),
        backing_covered: u(&value["backingCovered"]),
        fee_reserve_covered: u(&value["feeReserveCovered"]),
        lp_covered: u(&value["lpCovered"]),
    }
}

fn ledger_json(ledger: &AppLedger) -> Value {
    json!({
        "backing": s(ledger.backing),
        "feeReserve": s(ledger.fee_reserve),
        "backingCovered": s(ledger.backing_covered),
        "feeReserveCovered": s(ledger.fee_reserve_covered),
        "lpCovered": s(ledger.lp_covered),
    })
}

fn position_terms(position: &Value) -> (Side, u128, u128, u128) {
    let size = u(&position["size"]);
    let entry = u(&position["entryPrice"]);
    let quantity = ok(risk::quantity_of(size, entry));
    let reserve = ok(risk::reserve_of(size, u(&position["maxMoveBps"])));
    (side(&position["side"]), quantity, reserve, entry)
}

fn feed_of(positions: &Value) -> FeedNetting {
    array(positions).iter().fold(FeedNetting::default(), |state, position| {
        let (side, quantity, reserve, entry) = position_terms(position);
        ok(netting::add_to_feed(&state, side, quantity, reserve, entry))
    })
}

fn perp_side_of(value: &Value) -> PerpSideSums {
    let empty = PerpSideSums { quantity: 0, quantity_entry: 0, collateral: 0, reserve: 0, fees_owed: u(&value["feesOwed"]) };
    array(&value["positions"]).iter().fold(empty, |sums, position| {
        let size = u(&position["size"]);
        let entry = u(&position["entryPrice"]);
        let quantity = ok(risk::quantity_of(size, entry));
        PerpSideSums {
            quantity: sums.quantity + quantity,
            quantity_entry: sums.quantity_entry + quantity * entry,
            collateral: sums.collateral + u(&position["collateral"]),
            reserve: sums.reserve + ok(risk::reserve_of(size, u(&position["maxMoveBps"]))),
            fees_owed: sums.fees_owed,
        }
    })
}

fn mark_results_of(value: &Value) -> MarkResults {
    MarkResults { value: i(&value["value"]), withdraw: i(&value["withdraw"]), deposit: i(&value["deposit"]), fees: u(&value["fees"]) }
}

fn mark_results_json(results: &MarkResults) -> Value {
    json!({
        "value": s(results.value),
        "withdraw": s(results.withdraw),
        "deposit": s(results.deposit),
        "fees": s(results.fees),
    })
}

fn pool_mark_json(mark: &PoolMark) -> Value {
    json!({ "value": s(mark.value), "withdraw": s(mark.withdraw), "deposit": s(mark.deposit) })
}

fn feed_json(state: &FeedNetting) -> Value {
    json!({
        "longQuantity": s(state.long_quantity),
        "shortQuantity": s(state.short_quantity),
        "lowestLongEntry": s(state.lowest_long_entry),
        "highestShortEntry": s(state.highest_short_entry),
        "longReserves": s(state.long_reserves),
        "shortReserves": s(state.short_reserves),
        "netWorstCase": s(ok(netting::net_worst_case(state))),
    })
}

fn settlement_json(settlement: &Settlement) -> Value {
    json!({
        "borrowFeesPaid": s(settlement.borrow_fees_paid),
        "lossCollected": s(settlement.loss_collected),
        "shortfall": s(settlement.shortfall),
        "traderWin": s(settlement.trader_win),
        "calderFeePaid": s(settlement.calder_fee_paid),
        "appFeePaid": s(settlement.app_fee_paid),
        "rewardPaid": s(settlement.reward_paid),
        "toOwner": s(settlement.to_owner),
    })
}

fn claim_price_json(price: &ClaimPrice) -> Value {
    json!({
        "fairOdds": s(price.fair_odds),
        "markup": s(price.markup),
        "exposureSpread": s(price.exposure_spread),
        "lagSpread": s(price.lag_spread),
        "price": s(price.price),
    })
}

fn update_of(value: &Value) -> RelayerUpdate {
    RelayerUpdate {
        bid: u64_of(&value["bid"]),
        ask: u64_of(&value["ask"]),
        bid_depth: u64_of(&value["bidDepth"]),
        ask_depth: u64_of(&value["askDepth"]),
        read_at: i64_of(&value["readAt"]),
        key: key(&value["key"]),
    }
}

fn bid_ask_of(value: &Value) -> Option<BidAsk> {
    if value.is_null() {
        None
    } else {
        Some(BidAsk { bid: u64_of(&value["bid"]), ask: u64_of(&value["ask"]) })
    }
}

fn bid_ask_json(prices: Option<BidAsk>) -> Value {
    prices.map_or(Value::Null, |prices| json!({ "bid": s(prices.bid), "ask": s(prices.ask) }))
}

fn relay_state_of(value: &Value) -> RelayState {
    RelayState {
        reference: bid_ask_of(&value["reference"]),
        read_at: if value["readAt"].is_null() { None } else { Some(i64_of(&value["readAt"])) },
        bound: bid_ask_of(&value["bound"]),
        candidate: if value["candidate"].is_null() { None } else { Some(update_of(&value["candidate"])) },
    }
}

fn relay_state_json(state: &RelayState) -> Value {
    json!({
        "reference": bid_ask_json(state.reference),
        "readAt": state.read_at.map_or(Value::Null, s),
        "bound": bid_ask_json(state.bound),
        "candidate": state.candidate.map_or(Value::Null, |update| json!({
            "bid": s(update.bid),
            "ask": s(update.ask),
            "bidDepth": s(update.bid_depth),
            "askDepth": s(update.ask_depth),
            "readAt": s(update.read_at),
            "key": key_name(&update.key),
        })),
    })
}

struct Book {
    event_ids: Vec<String>,
    events: Vec<EventClaims>,
    binary_ids: Vec<String>,
    binaries: Vec<BinaryClaims>,
    premiums_held: u128,
}

fn group_of(value: &Value) -> GroupKey {
    match text(&value["kind"]) {
        "assetClass" => GroupKey::AssetClass(asset_class(&value["assetClass"])),
        "tag" => GroupKey::Tag(padded(text(&value["id"]))),
        other => panic!("unknown group kind {other}"),
    }
}

fn book_of(value: &Value) -> Book {
    let events = array(&value["events"]);
    let binaries = array(&value["binaries"]);
    Book {
        event_ids: events.iter().map(|market| text(&market["id"]).to_string()).collect(),
        events: events
            .iter()
            .map(|market| EventClaims {
                group: group_of(&market["group"]),
                yes_shares: u(&market["yesShares"]),
                no_shares: u(&market["noShares"]),
                bid: u(&market["bid"]),
                ask: u(&market["ask"]),
            })
            .collect(),
        binary_ids: binaries.iter().map(|market| text(&market["id"]).to_string()).collect(),
        binaries: binaries
            .iter()
            .map(|market| BinaryClaims {
                asset_class: asset_class(&market["assetClass"]),
                feed: key(&market["feed"]),
                expires_at: i64_of(&market["expiresAt"]),
                strike: u64_of(&market["strike"]),
                direction: direction(&market["direction"]),
                yes_shares: u(&market["yesShares"]),
                no_shares: u(&market["noShares"]),
                above_odds: u(&market["aboveOdds"]),
            })
            .collect(),
        premiums_held: u(&value["premiumsHeld"]),
    }
}

fn risk_of(book: &Book) -> BookRisk {
    ok(risk::book_risk(&book.events, &book.binaries, book.premiums_held))
}

fn risk_summary(risk: &BookRisk, book: Option<&Book>) -> Value {
    let per_share = |value: u128| if risk.total_payout == 0 { 0 } else { value * SCALE / risk.total_payout };
    let mut summary = json!({
        "mean": s(risk.mean),
        "variance": s(risk.variance),
        "deviation": s(risk.deviation),
        "bound": s(risk.bound),
        "totalPayout": s(risk.total_payout),
        "premiumsHeld": s(risk.premiums_held),
        "lock": s(risk.lock),
        "fullyLocked": risk.fully_locked,
        "boundPerShare": s(per_share(risk.bound)),
        "lockPerShare": s(per_share(risk.lock)),
        "claimsPerReserveDollar": if risk.lock == 0 { Value::Null } else { s(risk.total_payout * SCALE / risk.lock) },
    });
    if let Some(book) = book {
        let markets: Vec<Value> = risk
            .markets
            .iter()
            .map(|market| {
                let id = match market.market {
                    MarketRef::Event(index) => &book.event_ids[index],
                    MarketRef::Binary(index) => &book.binary_ids[index],
                };
                json!({ "id": id, "mean": s(market.mean), "contribution": s(market.contribution), "share": s(market.share) })
            })
            .collect();
        summary["markets"] = Value::Array(markets);
    }
    summary
}

fn fees_case(function: &str, input: &Value) -> Value {
    match function {
        "tradingFee" => {
            let multiplier = if input["multiplier"].is_null() { SCALE } else { u(&input["multiplier"]) };
            json!({ "fee": s(ok(fees::trading_fee(u(&input["base"]), u(&input["feeBps"]), multiplier))) })
        }
        "backersCut" => {
            let cut = ok(fees::backers_cut(u(&input["ratio"]), flag(&input["startingCapacity"])));
            json!({ "backersCut": s(cut), "lpsCut": s(SCALE - cut) })
        }
        "feeReserveLimit" => {
            let list = uses(&input["uses"]);
            let fallback = u(&input["fallbackRatio"]);
            json!({
                "weightedRatio": s(ok(fees::weighted_ratio(&list, fallback))),
                "limit": s(ok(fees::fee_reserve_limit(u(&input["backing"]), &list, fallback))),
            })
        }
        "blendedCut" => json!({
            "cut": s(ok(fees::blended_cut(&uses(&input["uses"]), u(&input["fallbackRatio"]), flag(&input["startingCapacity"])))),
        }),
        "splitFees" => {
            let split = ok(fees::split_fees(u(&input["fees"]), u(&input["feeReserveHeld"]), u(&input["limit"]), u(&input["cut"])));
            json!({ "protocol": s(split.protocol), "feeReserve": s(split.fee_reserve), "backers": s(split.backers), "lps": s(split.lps) })
        }
        other => panic!("no adapter for fees.{other}"),
    }
}

fn borrow_case(function: &str, input: &Value) -> Value {
    match function {
        "utilization" => json!({ "utilization": s(ok(fees::utilization(u(&input["vaultReserves"]), u(&input["vaultValue"])))) }),
        "borrowRatePerHour" => {
            let rate = ok(fees::borrow_rate_per_hour(u(&input["utilization"])));
            json!({ "ratePerHour": s(rate), "bpsPerHour": format_units(rate * BPS, 18) })
        }
        "rollIndex" => json!({
            "index": s(ok(fees::roll_index(u(&input["index"]), u(&input["ratePerHour"]), i64_of(&input["elapsedSeconds"])))),
        }),
        "borrowFeesOwed" => json!({
            "owed": s(ok(fees::borrow_fees_owed(u(&input["reserve"]), u(&input["index"]), u(&input["storedIndex"])))),
        }),
        "marketBorrowFeesOwed" => {
            let positions = array(&input["positions"]);
            let reserve_sum: u128 = positions.iter().map(|position| u(&position["reserve"])).sum();
            let reserve_index_sum: u128 = positions.iter().map(|position| u(&position["reserve"]) * u(&position["storedIndex"])).sum();
            json!({ "owed": s(ok(fees::market_borrow_fees_owed(u(&input["index"]), reserve_sum, reserve_index_sum))) })
        }
        other => panic!("no adapter for borrow.{other}"),
    }
}

fn spread_case(function: &str, input: &Value) -> Value {
    match function {
        "skewSpread" => json!({
            "spread": s(ok(spread::skew_spread(
                u(&input["price"]),
                u(&input["maxSkewSpreadBps"]),
                i(&input["netBefore"]),
                i(&input["netAfter"]),
                u(&input["feedNetCap"]),
            ))),
        }),
        "feedNetCapRefusal" => refusal(spread::feed_net_cap_refusal(i(&input["netBefore"]), i(&input["netAfter"]), u(&input["feedNetCap"]))),
        "perpPrices" => {
            let (price, conf, skew) = (u(&input["price"]), u(&input["conf"]), u(&input["skew"]));
            json!({
                "openLong": s(ok(spread::open_price(Side::Long, price, conf, skew))),
                "openShort": s(ok(spread::open_price(Side::Short, price, conf, skew))),
                "closeLong": s(ok(spread::close_price(Side::Long, price, conf, skew))),
                "closeShort": s(ok(spread::close_price(Side::Short, price, conf, skew))),
            })
        }
        "exposureSpread" => json!({ "spread": s(ok(spread::exposure_spread(u(&input["exposure"]), u(&input["cap"])))) }),
        "lagSpread" => json!({
            "spread": s(ok(spread::lag_spread(i(&input["d2"]), u(&input["maxPriceAgeSeconds"]), u(&input["secondsToExpiry"])))),
        }),
        "worstFillPrice" => json!({
            "worstPrice": s(ok(spread::worst_fill_price(trade(&input["side"]), u(&input["price"]), u(&input["slippageBps"])))),
        }),
        "slippageRefusal" => {
            refusal(spread::slippage_refusal(trade(&input["side"]), u(&input["fillPrice"]), u(&input["worstPrice"])))
        }
        other => panic!("no adapter for spread.{other}"),
    }
}

fn reserve_case(function: &str, input: &Value) -> Value {
    match function {
        "reserveOf" => json!({ "reserve": s(ok(risk::reserve_of(u(&input["size"]), u(&input["maxMoveBps"])))) }),
        "capPrice" => json!({
            "capPrice": s(ok(risk::cap_price(side(&input["side"]), u(&input["entryPrice"]), u(&input["maxMoveBps"])))),
        }),
        "capReached" => json!({
            "reached": risk::cap_reached(side(&input["side"]), u(&input["capPrice"]), u(&input["closingPrice"])),
        }),
        "maxMoveLimitBps" => json!({ "limitBps": s(ok(risk::max_move_limit_bps(u(&input["typicalDailyMoveBps"])))) }),
        "typicalDailyMoveUpdateAllowed" => json!({
            "allowed": ok(risk::typical_daily_move_update_allowed(u(&input["previousBps"]), u(&input["nextBps"]))),
        }),
        "perpMarketRefusal" => refusal(risk::perp_market_refusal(
            u(&input["maxMoveBps"]),
            u(&input["limitBps"]),
            u(&input["maxLeverage"]),
            tier(&input["tier"]).expect("perp markets have a tier"),
        )),
        "perpBindRefusal" => refusal(risk::perp_bind_refusal(u(&input["size"]), u(&input["collateral"]), u(&input["maxLeverage"]))),
        "pnl" => {
            let quantity = ok(risk::quantity_of(u(&input["size"]), u(&input["entryPrice"])));
            let profit = ok(risk::pnl(side(&input["side"]), quantity, u(&input["entryPrice"]), u(&input["exitPrice"]), u(&input["reserve"])));
            json!({ "quantity": s(quantity), "pnl": s(profit) })
        }
        "liquidationPrice" => {
            let size = u(&input["size"]);
            let quantity = ok(risk::quantity_of(size, u(&input["entryPrice"])));
            json!({
                "liquidationPrice": s(ok(risk::liquidation_price(
                    side(&input["side"]),
                    u(&input["entryPrice"]),
                    quantity,
                    u(&input["collateral"]),
                    u(&input["borrowOwed"]),
                    size,
                    u(&input["maintenanceMarginBps"]),
                ))),
            })
        }
        "isLiquidatable" => {
            let size = u(&input["size"]);
            let quantity = ok(risk::quantity_of(size, u(&input["entryPrice"])));
            let reserve = ok(risk::reserve_of(size, u(&input["maxMoveBps"])));
            let profit = ok(risk::pnl(side(&input["side"]), quantity, u(&input["entryPrice"]), u(&input["closingPrice"]), reserve));
            let value = ok(risk::equity(u(&input["collateral"]), profit, u(&input["borrowOwed"])));
            json!({
                "equity": s(value),
                "liquidatable": ok(risk::is_liquidatable(value, size, u(&input["maintenanceMarginBps"]))),
            })
        }
        "settlePosition" => settlement_json(&ok(waterfall::settle_position(
            u(&input["collateral"]),
            i(&input["pnl"]),
            u(&input["borrowOwed"]),
            u(&input["calderFee"]),
            u(&input["appFee"]),
            u(&input["reward"]),
        ))),
        "liquidate" => settlement_json(&ok(waterfall::liquidate(
            u(&input["collateral"]),
            i(&input["pnl"]),
            u(&input["borrowOwed"]),
            u(&input["size"]),
        ))),
        "removeCollateralRefusal" => refusal(risk::remove_collateral_refusal(
            u(&input["size"]),
            u(&input["collateralAfter"]),
            i(&input["pnl"]),
            u(&input["borrowOwed"]),
            u(&input["maxLeverage"]),
        )),
        "closedPortion" => {
            let position = PositionPortion {
                size: u(&input["size"]),
                quantity: u(&input["quantity"]),
                collateral: u(&input["collateral"]),
                reserve: u(&input["reserve"]),
            };
            let portion = ok(risk::closed_portion(&position, u(&input["closeSize"])));
            json!({
                "size": s(portion.size),
                "quantity": s(portion.quantity),
                "collateral": s(portion.collateral),
                "reserve": s(portion.reserve),
            })
        }
        "perpMarkResults" => {
            let prices: Vec<u128> = array(&input["prices"]).iter().map(u).collect();
            let results = ok(risk::perp_mark_results(&perp_side_of(&input["longs"]), &perp_side_of(&input["shorts"]), &prices));
            mark_results_json(&results)
        }
        "gapPrices" => {
            let prices = ok(risk::gap_prices(u(&input["price"]), u(&input["gapBufferBps"])));
            json!({ "prices": prices.iter().map(|price| s(*price)).collect::<Vec<_>>() })
        }
        other => panic!("no adapter for reserve.{other}"),
    }
}

fn capacity_case(function: &str, input: &Value) -> Value {
    match function {
        "capacity" => json!({
            "lpAllocation": s(ok(capacity::lp_allocation(u(&input["backing"]), u(&input["ratio"])))),
            "capacity": s(ok(capacity::capacity(u(&input["backing"]), u(&input["ratio"])))),
        }),
        "effectiveRatio" => json!({ "ratio": s(ok(capacity::effective_ratio(u(&input["ratio"]), u(&input["flowMultiplier"])))) }),
        "backingUsedFor" => json!({
            "backingUsed": s(ok(capacity::backing_used_for(u(&input["capacityUsed"]), u(&input["ratio"])))),
            "lpAllocationUsed": s(ok(capacity::lp_allocation_used_for(u(&input["capacityUsed"]), u(&input["ratio"])))),
        }),
        "splitClaimShare" => {
            let split = ok(capacity::split_claim_share(u(&input["share"]), u(&input["ratio"]), i(&input["availableBacking"])));
            json!({ "backingUsed": s(split.backing_used), "lpAllocation": s(split.lp_allocation) })
        }
        "backingRefusal" => refusal(capacity::backing_refusal(u(&input["backing"]), ok(capacity::backing_used(&uses(&input["uses"]))))),
        "lpCapRefusal" => {
            let tags: Vec<u128> = if input["tags"].is_null() { Vec::new() } else { array(&input["tags"]).iter().map(u).collect() };
            let check = LpCapCheck {
                vault_value: u(&input["vaultValue"]),
                lp_added: u(&input["lpAdded"]),
                market: LpCap { lp_allocation: u(&input["market"]["lpAllocation"]), cap_bps: u(&input["market"]["capBps"]) },
                app_lp_allocation: u(&input["app"]["lpAllocation"]),
                feed_binaries: if input["feedBinaries"].is_null() {
                    None
                } else {
                    Some(LpCap { lp_allocation: u(&input["feedBinaries"]["lpAllocation"]), cap_bps: u(&input["feedBinaries"]["capBps"]) })
                },
                tags: &tags,
            };
            refusal(capacity::lp_cap_refusal(&check))
        }
        "vaultReservesRefusal" => refusal(capacity::vault_reserves_refusal(u(&input["vaultReserves"]), u(&input["vaultValue"]))),
        "startingCapacityRefusal" => refusal(capacity::starting_capacity_refusal(&StartingCapacityCheck {
            kind: kind(&input["marketType"]),
            tier: tier(&input["tier"]),
            added: u(&input["added"]),
            app_used: u(&input["appUsed"]),
            all_apps_used: u(&input["allAppsUsed"]),
            vault_value: u(&input["vaultValue"]),
        })),
        "perMarketRefusal" => refusal(capacity::per_market_refusal(&PerMarketCheck {
            yes_payout: u(&input["yesPayout"]),
            no_payout: u(&input["noPayout"]),
            premiums: u(&input["premiums"]),
            available_backing: i(&input["availableBacking"]),
            lp_cap: u(&input["lpCap"]),
        })),
        "flowScoreActive" => json!({ "active": capacity::flow_score_active(u(&input["historyDays"]), u(&input["fills"])) }),
        "perpMarkout" => {
            let quantity = ok(risk::quantity_of(u(&input["size"]), u(&input["fillPrice"])));
            json!({
                "markout": s(ok(capacity::perp_markout(
                    trade(&input["side"]),
                    u(&input["fillPrice"]),
                    u(&input["laterPrice"]),
                    quantity,
                    u(&input["size"]),
                ))),
            })
        }
        "claimMarkout" => json!({
            "markout": s(ok(capacity::claim_markout(
                trade(&input["side"]),
                u(&input["fillValue"]),
                u(&input["laterValue"]),
                u(&input["shares"]),
                u(&input["cost"]),
            ))),
        }),
        "eventFairValue" => json!({
            "value": s(ok(capacity::event_fair_value(outcome(&input["outcome"]), u(&input["bid"]), u(&input["ask"])))),
        }),
        "flowLine" => {
            let fills: Vec<(i128, u128)> = array(&input["fills"]).iter().map(|fill| (i(&fill["markout"]), u(&fill["feeBps"]))).collect();
            let position = ok(capacity::flow_position(&fills));
            json!({
                "position": s(position),
                "capacityMultiplier": s(capacity::flow_capacity_multiplier(position)),
                "feeMultiplier": s(ok(capacity::flow_fee_multiplier(position))),
            })
        }
        other => panic!("no adapter for capacity.{other}"),
    }
}

fn netting_case(function: &str, input: &Value) -> Value {
    match function {
        "netWorstCase" => feed_json(&feed_of(&input["positions"])),
        "owedAt" => {
            let state = feed_of(&input["positions"]);
            Value::Array(
                array(&input["prices"])
                    .iter()
                    .map(|price| {
                        let longs = ok(netting::longs_owed_at(&state, i(price)));
                        let shorts = ok(netting::shorts_owed_at(&state, i(price)));
                        json!({ "price": price, "longs": s(longs), "shorts": s(shorts), "total": s(longs + shorts) })
                    })
                    .collect(),
            )
        }
        "removeFromFeed" => {
            let removed = array(&input["remove"]).iter().fold(feed_of(&input["positions"]), |state, position| {
                let (side, quantity, reserve, _) = position_terms(position);
                ok(netting::remove_from_feed(&state, side, quantity, reserve))
            });
            feed_json(&removed)
        }
        "vaultReserves" => {
            let cases: Vec<u128> = array(&input["netWorstCases"]).iter().map(u).collect();
            json!({ "vaultReserves": s(ok(netting::vault_reserves(&cases, u(&input["sharedReserve"]), u(&input["lock"])))) })
        }
        other => panic!("no adapter for netting.{other}"),
    }
}

fn renewal_case(function: &str, input: &Value) -> Value {
    match function {
        "renew" => {
            let size = u(&input["size"]);
            let entry = u(&input["entryPrice"]);
            let max_move = u(&input["maxMoveBps"]);
            let result = risk::renew(&RenewalInput {
                side: side(&input["side"]),
                size,
                quantity: ok(risk::quantity_of(size, entry)),
                collateral: u(&input["collateral"]),
                entry_price: entry,
                reserve: ok(risk::reserve_of(size, max_move)),
                closing_price: u(&input["closingPrice"]),
                max_move_bps: max_move,
                max_leverage: u(&input["maxLeverage"]),
                borrow_owed: u(&input["borrowOwed"]),
                calder_fee_bps: u(&input["calderFeeBps"]),
                app_fee_bps: u(&input["appFeeBps"]),
                fee_multiplier: u(&input["feeMultiplier"]),
                keeper_reward: u(&input["keeperReward"]),
            });
            match result {
                Ok(renewal) => json!({
                    "ok": true,
                    "value": {
                        "pnl": s(renewal.pnl),
                        "size": s(renewal.size),
                        "entryPrice": s(renewal.entry_price),
                        "quantity": s(renewal.quantity),
                        "collateral": s(renewal.collateral),
                        "collateralTopUp": s(renewal.collateral_top_up),
                        "collateralReleased": s(renewal.collateral_released),
                        "reserve": s(renewal.reserve),
                        "capPrice": s(renewal.cap_price),
                        "calderFee": s(renewal.calder_fee),
                        "appFee": s(renewal.app_fee),
                        "borrowFees": s(renewal.borrow_fees),
                        "keeperReward": s(renewal.keeper_reward),
                        "payout": s(renewal.payout),
                    },
                }),
                Err(error) => json!({ "ok": false, "reason": error.name() }),
            }
        }
        "autoRenewPrice" => json!({
            "trigger": s(ok(risk::auto_renew_price(side(&input["side"]), u(&input["entryPrice"]), u(&input["capPrice"])))),
        }),
        other => panic!("no adapter for renewal.{other}"),
    }
}

fn loss_order_case(function: &str, input: &Value) -> Value {
    match function {
        "ledger" => {
            let mut state = ledger_of(&input["ledger"]);
            Value::Array(
                array(&input["steps"])
                    .iter()
                    .map(|step| {
                        if !step["loss"].is_null() {
                            let (next, paid) = ok(waterfall::apply_loss(&state, u(&step["loss"])));
                            state = next;
                            json!({
                                "paid": { "backing": s(paid.backing), "feeReserve": s(paid.fee_reserve), "lps": s(paid.lps) },
                                "ledger": ledger_json(&state),
                            })
                        } else {
                            let (next, used) = ok(waterfall::apply_gain(&state, u(&step["gain"]), u(&step["cut"])));
                            state = next;
                            json!({
                                "use": {
                                    "lpRepaid": s(used.lp_repaid),
                                    "feeReserveRefilled": s(used.fee_reserve_refilled),
                                    "backersRepaid": s(used.backers_repaid),
                                    "backers": s(used.backers),
                                    "lps": s(used.lps),
                                },
                                "ledger": ledger_json(&state),
                            })
                        }
                    })
                    .collect(),
            )
        }
        "claimSale" => {
            let sale = ok(waterfall::claim_sale(u(&input["cost"]), u(&input["shares"]), u(&input["sharesSold"]), u(&input["proceeds"])));
            json!({
                "premiumReleased": s(sale.premium_released),
                "costRemaining": s(sale.cost_remaining),
                "tradingLoss": s(sale.trading_loss),
                "tradingGain": s(sale.trading_gain),
            })
        }
        "haircut" => {
            let haircut = ok(waterfall::pro_rata_haircut(u(&input["owed"]), u(&input["available"])));
            let paid: Vec<u128> = array(&input["claims"]).iter().map(|claim| ok(waterfall::after_haircut(u(claim), haircut))).collect();
            let total: u128 = paid.iter().sum();
            json!({ "haircut": s(haircut), "paid": paid.iter().map(|value| s(*value)).collect::<Vec<_>>(), "totalPaid": s(total) })
        }
        "settleClaims" => {
            let settlement = ok(waterfall::settle_claims(&ClaimSettlementInput {
                yes_shares: u(&input["yesShares"]),
                no_shares: u(&input["noShares"]),
                yes_fraction: u(&input["yesFraction"]),
                premiums: u(&input["premiums"]),
                backing: u(&input["backing"]),
                fee_reserve: u(&input["feeReserve"]),
                shared_reserve: u(&input["sharedReserve"]),
            }));
            json!({
                "owed": s(settlement.owed),
                "haircut": s(settlement.haircut),
                "paid": s(settlement.paid),
                "tradingGain": s(settlement.trading_gain),
                "tradingLoss": s(settlement.trading_loss),
            })
        }
        "reduceOnlyAfter" => json!({
            "reduceOnly": waterfall::reduce_only_after(u(&input["backing"]), flag(&input["wasReduceOnly"]), flag(&input["startingCapacity"])),
        }),
        "claimMarkResults" => {
            let owed: Vec<u128> = array(&input["owed"]).iter().map(u).collect();
            let results =
                ok(waterfall::claim_mark_results(u(&input["premiums"]), u(&input["yesShares"]), u(&input["noShares"]), &owed));
            mark_results_json(&results)
        }
        "markShares" => {
            let shares = ok(waterfall::mark_shares(i(&input["result"]), u(&input["backingLayer"]), u(&input["cut"])));
            json!({ "lps": s(shares.lps), "backers": s(shares.backers) })
        }
        "markValues" => {
            let split = ok(waterfall::mark_values(&MarkInput {
                results: mark_results_of(&input["results"]),
                backing_layer: u(&input["backingLayer"]),
                cut: u(&input["cut"]),
                fee_reserve: u(&input["feeReserve"]),
                fee_reserve_limit: u(&input["feeReserveLimit"]),
                fee_cut: u(&input["feeCut"]),
            }));
            json!({ "lps": pool_mark_json(&split.lps), "backers": pool_mark_json(&split.backers) })
        }
        other => panic!("no adapter for loss-order.{other}"),
    }
}

fn digital_odds_case(function: &str, input: &Value) -> Value {
    match function {
        "sqrt" => {
            let n = u(&input["n"]);
            json!({ "floor": s(calder::math::sqrt(n)), "ceil": s(calder::math::sqrt_up(n)) })
        }
        "sqrtScaled" => {
            let x = u(&input["x"]);
            json!({ "floor": s(ok(calder::math::sqrt_scaled(x))), "ceil": s(ok(calder::math::sqrt_scaled_up(x))) })
        }
        "ln" => json!({ "value": s(ok(odds::ln(u(&input["x"])))) }),
        "expNeg" => json!({ "value": s(ok(odds::exp_neg(u(&input["x"])))) }),
        "normalDensity" => json!({ "value": s(ok(odds::normal_density(i(&input["x"])))) }),
        "normalCdf" => json!({ "value": s(ok(odds::normal_cdf(i(&input["x"])))) }),
        "d2" => {
            let d = ok(odds::d2(u(&input["price"]), u(&input["strike"]), u(&input["volatility"]), u(&input["secondsToExpiry"])));
            let above = ok(odds::normal_cdf(d));
            json!({
                "d2": s(d),
                "aboveYes": s(odds::fair_odds(Direction::Above, Outcome::Yes, above)),
                "aboveNo": s(odds::fair_odds(Direction::Above, Outcome::No, above)),
                "belowYes": s(odds::fair_odds(Direction::Below, Outcome::Yes, above)),
                "belowNo": s(odds::fair_odds(Direction::Below, Outcome::No, above)),
            })
        }
        "volatilityUpdateAllowed" => json!({
            "allowed": ok(odds::volatility_update_allowed(
                u(&input["next"]),
                u(&input["previous"]),
                u(&input["dayAgo"]),
                u(&input["lowest"]),
                u(&input["highest"]),
            )),
        }),
        other => panic!("no adapter for digital-odds.{other}"),
    }
}

fn claim_pricing_case(function: &str, input: &Value) -> Value {
    match function {
        "markup" => json!({ "markup": s(ok(odds::markup(u(&input["fairOdds"])))) }),
        "eventClaimPrice" => claim_price_json(&ok(odds::event_claim_price(
            trade(&input["trade"]),
            outcome(&input["outcome"]),
            u(&input["bid"]),
            u(&input["ask"]),
            u(&input["exposure"]),
            u(&input["exposureCap"]),
        ))),
        "binaryClaimPrice" => claim_price_json(&ok(odds::binary_claim_price(&BinaryPriceInput {
            trade: trade(&input["trade"]),
            direction: direction(&input["direction"]),
            outcome: outcome(&input["outcome"]),
            price: u(&input["price"]),
            strike: u(&input["strike"]),
            volatility: u(&input["volatility"]),
            seconds_to_expiry: u(&input["secondsToExpiry"]),
            max_price_age_seconds: u(&input["maxPriceAgeSeconds"]),
            exposure: u(&input["exposure"]),
            exposure_cap: u(&input["exposureCap"]),
        }))),
        "claimAmounts" => {
            let cost = ok(odds::claim_cost(u(&input["shares"]), u(&input["price"])));
            json!({
                "cost": s(cost),
                "proceeds": s(ok(odds::claim_proceeds(u(&input["shares"]), u(&input["price"])))),
                "maxCost": s(ok(odds::max_cost(cost, u(&input["slippageBps"])))),
            })
        }
        "claimPayout" => {
            let payout = ok(odds::claim_payout(outcome(&input["outcome"]), u(&input["shares"]), u(&input["yesFraction"])));
            json!({ "payout": s(payout), "paid": s(ok(waterfall::after_haircut(payout, u(&input["haircut"])))) })
        }
        "tradingCutoffRefusal" => refusal(odds::trading_cutoff_refusal(i64_of(&input["now"]), i64_of(&input["expiresAt"]))),
        "binaryExpiryRefusal" => refusal(odds::binary_expiry_refusal(i64_of(&input["createdAt"]), i64_of(&input["expiresAt"]))),
        "settlementWindow" => {
            let down_slots_ratio = u32::try_from(u(&input["downSlotsRatio"])).expect("fits u32");
            match odds::settlement_window(
                i64_of(&input["expiresAt"]),
                i64_of(&input["startTime"]),
                i64_of(&input["endTime"]),
                down_slots_ratio,
            ) {
                Ok(k) => json!({ "ok": true, "value": s(k) }),
                Err(error) => json!({ "ok": false, "reason": error.name() }),
            }
        }
        "binaryYesFraction" => json!({
            "yesFraction": s(ok(odds::binary_yes_fraction(direction(&input["direction"]), i(&input["price"]), u(&input["strike"])))),
        }),
        "claimsOwed" => json!({
            "owed": s(ok(odds::claims_owed(
                u(&input["yesShares"]),
                u(&input["noShares"]),
                u(&input["yesValue"]),
                u(&input["noValue"]),
            ))),
        }),
        other => panic!("no adapter for claim-pricing.{other}"),
    }
}

fn tail_risk_case(function: &str, input: &Value) -> Value {
    match function {
        "bookRisk" => {
            let book = book_of(input);
            risk_summary(&risk_of(&book), Some(&book))
        }
        "lockTable" => {
            let shares = u(&input["shares"]);
            let count: usize = text(&input["markets"]).parse().expect("market count");
            let events: Vec<EventClaims> = (0..count)
                .map(|index| EventClaims {
                    group: GroupKey::Tag(padded(&format!("t{index}"))),
                    yes_shares: shares,
                    no_shares: 0,
                    bid: u(&input["bid"]),
                    ask: u(&input["ask"]),
                })
                .collect();
            let premiums_held = ok(odds::claim_cost(shares, u(&input["price"]))) * count as u128;
            risk_summary(&ok(risk::book_risk(&events, &[], premiums_held)), None)
        }
        "shortfallChance" => {
            let book = book_of(&input["book"]);
            let summary = risk_of(&book);
            json!({
                "chance": s(ok(risk::shortfall_chance(
                    summary.variance,
                    summary.mean,
                    summary.total_payout,
                    summary.premiums_held,
                    u(&input["sharedReserve"]),
                ))),
            })
        }
        "mergeTagGroups" => {
            let markets = array(&input["markets"]);
            let tags: Vec<Vec<String>> =
                markets.iter().map(|market| array(&market["tags"]).iter().map(|tag| text(tag).to_string()).collect()).collect();
            let roots = ok(risk::merge_tag_groups(&tags));
            let mut groups = Map::new();
            for (market, root) in markets.iter().zip(roots) {
                groups.insert(text(&market["id"]).to_string(), Value::String(root));
            }
            Value::Object(groups)
        }
        other => panic!("no adapter for tail-risk.{other}"),
    }
}

fn relay_limits_case(function: &str, input: &Value) -> Value {
    match function {
        "band" => {
            let term = relay::time_term_seconds(i64_of(&input["storedReadAt"]), i64_of(&input["readAt"]));
            json!({ "timeTerm": s(term), "band": s(ok(relay::relayer_band(term))), "step": s(ok(relay::reference_step(term))) })
        }
        "sequence" => {
            let mut state = relay_state_of(&input["state"]);
            Value::Array(
                array(&input["steps"])
                    .iter()
                    .map(|step| {
                        let now = i64_of(&step["now"]);
                        if text(&step["kind"]) == "trade" {
                            match relay::apply_trade_update(&state, &update_of(&step["update"]), now) {
                                Ok(next) => {
                                    state = next;
                                    json!({ "ok": true, "state": relay_state_json(&state) })
                                }
                                Err(error) => json!({ "ok": false, "reason": error.name() }),
                            }
                        } else {
                            let updates: Vec<RelayerUpdate> = array(&step["updates"]).iter().map(update_of).collect();
                            match relay::apply_mark_updates(&state, &updates, now) {
                                Ok(result) => {
                                    state = result.state;
                                    json!({ "ok": true, "stale": result.stale, "state": relay_state_json(&state) })
                                }
                                Err(error) => json!({ "ok": false, "reason": error.name() }),
                            }
                        }
                    })
                    .collect(),
            )
        }
        "depthAdjusted" => {
            let update = update_of(&input["update"]);
            let reference = bid_ask_of(&input["reference"]).expect("a reference");
            json!({
                "adjusted": bid_ask_json(Some(ok(relay::depth_adjusted(&update)))),
                "bound": bid_ask_json(Some(ok(relay::bound_bid_ask(reference, &update)))),
            })
        }
        "markout" => {
            let fill = BidAsk { bid: u64_of(&input["fill"]["bid"]), ask: u64_of(&input["fill"]["ask"]) };
            let fill_read_at = i64_of(&input["fill"]["readAt"]);
            let update = update_of(&input["update"]);
            let held = ok(relay::markout_bid_ask(fill, fill_read_at, &update));
            json!({
                "timeValid": relay::markout_time_valid(fill_read_at, i64_of(&input["horizon"]), update.read_at),
                "held": bid_ask_json(Some(held)),
                "yesValueAtFill": s(ok(capacity::event_fair_value(Outcome::Yes, u128::from(fill.bid), u128::from(fill.ask)))),
                "yesValueLater": s(ok(capacity::event_fair_value(Outcome::Yes, u128::from(held.bid), u128::from(held.ask)))),
            })
        }
        "markoutReplaces" => json!({
            "replaces": relay::markout_replaces(
                i64_of(&input["fillTime"]),
                i64_of(&input["horizon"]),
                i64_of(&input["recordedTime"]),
                i64_of(&input["candidateTime"]),
            ),
        }),
        "relayerBondTrigger" => {
            let trades = if input["trades"].is_null() {
                None
            } else {
                Some(VenueTrades { highest: u64_of(&input["trades"]["highest"]), lowest: u64_of(&input["trades"]["lowest"]) })
            };
            let update = BidAsk { bid: u64_of(&input["bid"]), ask: u64_of(&input["ask"]) };
            json!({ "cut": relay::relayer_bond_trigger(update, trades) })
        }
        other => panic!("no adapter for relay-limits.{other}"),
    }
}

fn run(module: &str, function: &str, input: &Value) -> Value {
    match module {
        "fees" => fees_case(function, input),
        "borrow" => borrow_case(function, input),
        "spread" => spread_case(function, input),
        "reserve" => reserve_case(function, input),
        "capacity" => capacity_case(function, input),
        "netting" => netting_case(function, input),
        "renewal" => renewal_case(function, input),
        "loss-order" => loss_order_case(function, input),
        "digital-odds" => digital_odds_case(function, input),
        "claim-pricing" => claim_pricing_case(function, input),
        "tail-risk" => tail_risk_case(function, input),
        "relay-limits" => relay_limits_case(function, input),
        other => panic!("no adapters for module {other}"),
    }
}

fn digits(text: &str) -> (i128, u32) {
    let (negative, magnitude) = match text.strip_prefix('-') {
        Some(rest) => (true, rest),
        None => (false, text),
    };
    let (whole, fraction) = magnitude.split_once('.').unwrap_or((magnitude, ""));
    let value: i128 = format!("{whole}{fraction}").parse().expect("a decimal figure");
    (if negative { -value } else { value }, fraction.len() as u32)
}

fn field<'a>(expected: &'a Value, path: &str) -> &'a str {
    let value = path.split('.').fold(expected, |node, key| match node {
        Value::Array(items) => &items[key.parse::<usize>().expect("an array index")],
        Value::Object(_) => &node[key],
        other => panic!("no field {path} in {other}"),
    });
    value.as_str().unwrap_or_else(|| panic!("field {path} is not an integer string"))
}

/// The exact value, read at `scale` decimals, is within the tolerance (by default half a unit of
/// the figure's last digit) of the spec's figure.
fn rounds_to_figure(exact: i128, figure: &Value) -> bool {
    let target = digits(text(&figure["figure"]));
    let tolerance = if figure["tolerance"].is_null() { None } else { Some(digits(text(&figure["tolerance"]))) };
    let decimals = target.1.max(tolerance.map_or(0, |value| value.1));
    let lift = |(value, places): (i128, u32)| value * 10i128.pow(decimals - places);
    let unit = 10i128.pow(u32::try_from(figure["scale"].as_u64().expect("a scale")).expect("a small scale"));
    let difference = (exact * 10i128.pow(decimals) - lift(target) * unit).abs();
    let allowed = tolerance.map_or(unit / 2, |value| lift(value) * unit);
    difference <= allowed
}

fn check(file: &str) {
    let path = vectors_dir().join(file);
    let vectors: Value = serde_json::from_str(&fs::read_to_string(&path).unwrap_or_else(|_| panic!("read {}", path.display())))
        .unwrap_or_else(|_| panic!("parse {file}"));
    let module = text(&vectors["module"]);
    let cases = array(&vectors["cases"]);
    assert!(!cases.is_empty(), "{file} has no cases");
    for case in cases {
        let name = text(&case["name"]);
        let actual = run(module, text(&case["function"]), &case["input"]);
        assert_eq!(actual, case["expected"], "{file}: {name}");
        if let Some(figures) = case["specFigures"].as_array() {
            for figure in figures {
                let path = text(&figure["field"]);
                let exact: i128 = field(&case["expected"], path).parse().expect("an integer");
                assert!(rounds_to_figure(exact, figure), "{file}: {name}: {path} = {exact} does not round to {}", figure["figure"]);
            }
        }
    }
}

#[test]
fn every_vector_file_is_checked() {
    let mut files: Vec<String> = fs::read_dir(vectors_dir())
        .expect("vectors directory")
        .map(|entry| entry.expect("directory entry").file_name().to_string_lossy().into_owned())
        .filter(|name| name.ends_with(".json"))
        .collect();
    files.sort();
    assert_eq!(files, FILES);
}

#[test]
fn borrow() {
    check("borrow.json");
}

#[test]
fn capacity() {
    check("capacity.json");
}

#[test]
fn claim_pricing() {
    check("claim-pricing.json");
}

#[test]
fn digital_odds() {
    check("digital-odds.json");
}

#[test]
fn fees() {
    check("fees.json");
}

#[test]
fn loss_order() {
    check("loss-order.json");
}

#[test]
fn netting() {
    check("netting.json");
}

#[test]
fn relay_limits() {
    check("relay-limits.json");
}

#[test]
fn renewal() {
    check("renewal.json");
}

#[test]
fn reserve() {
    check("reserve.json");
}

#[test]
fn spread() {
    check("spread.json");
}

#[test]
fn tail_risk() {
    check("tail-risk.json");
}
