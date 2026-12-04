use anchor_lang::prelude::*;
use pyth_solana_receiver_sdk::price_update::{PriceUpdateV2, VerificationLevel};

use crate::constants::Tier;
use crate::errors::CalderError;
use crate::math::netting::FeedNetting;
use crate::math::{mul, BPS};

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, InitSpace)]
pub enum AssetClass {
    Crypto,
    Metals,
    Fx,
    Equities,
}

/// A weekly trading session in minutes of the UTC week, counted from Monday 00:00, end exclusive.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, PartialEq, Eq, InitSpace)]
pub struct Session {
    pub start: u16,
    pub end: u16,
}

/// A closure (a holiday or an early close) as Unix seconds, end exclusive.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, PartialEq, Eq, InitSpace)]
pub struct Closure {
    pub start: i64,
    pub end: i64,
}

/// A feed's trading schedule (section 10.2): open inside any weekly session and outside every
/// closure. A feed that trades around the clock has the one session [0, 10,080). A session that
/// crosses Monday 00:00 is written as two sessions. Closures are kept current through the timelock.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Debug, PartialEq, Eq, InitSpace)]
pub struct TradingSchedule {
    #[max_len(14)]
    pub sessions: Vec<Session>,
    #[max_len(16)]
    pub closures: Vec<Closure>,
}

impl TradingSchedule {
    pub const MAX_SESSIONS: usize = 14;
    pub const MAX_CLOSURES: usize = 16;
    pub const MINUTES_PER_WEEK: u16 = 10_080;
    /// 1970-01-05 00:00 UTC, the first Monday after the Unix epoch.
    const FIRST_MONDAY: i64 = 4 * 86_400;

    pub fn is_valid(&self) -> bool {
        self.sessions.len() <= Self::MAX_SESSIONS
            && self.closures.len() <= Self::MAX_CLOSURES
            && self.sessions.iter().all(|session| session.start < session.end && session.end <= Self::MINUTES_PER_WEEK)
            && self.closures.iter().all(|closure| closure.start < closure.end)
    }

    pub fn is_open(&self, at: i64) -> bool {
        if self.closures.iter().any(|closure| at >= closure.start && at < closure.end) {
            return false;
        }
        let minute = (at - Self::FIRST_MONDAY).rem_euclid(7 * 86_400) / 60;
        self.sessions.iter().any(|session| minute >= i64::from(session.start) && minute < i64::from(session.end))
    }
}

/// σ during one hour: the value in effect when the hour began and the range it took during the hour.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, Default, PartialEq, Eq, InitSpace)]
pub struct SigmaHour {
    pub hour: i64,
    pub opening: u64,
    pub lowest: u64,
    pub highest: u64,
}

/// A feed's published volatility (section 8.3), annualized at SCALE, with its registry bounds and
/// enough history for the 24-hour limit.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, PartialEq, Eq, InitSpace)]
pub struct Volatility {
    pub sigma: u64,
    pub lowest_allowed: u64,
    pub highest_allowed: u64,
    pub updated_at: i64,
    pub hours: [SigmaHour; 25],
}

impl Volatility {
    const HOURS: i64 = 25;

    pub fn new(sigma: u64, lowest_allowed: u64, highest_allowed: u64, at: i64) -> Self {
        Self { sigma, lowest_allowed, highest_allowed, updated_at: at, hours: [SigmaHour::default(); 25] }
    }

    fn slot(hour: i64) -> usize {
        hour.rem_euclid(Self::HOURS) as usize
    }

    /// The values σ took at `at`, at most 24 hours ago: exact when σ didn't change during that hour,
    /// otherwise the range it took during the hour, so a check against both ends is conservative.
    pub fn range_at(&self, at: i64) -> (u64, u64) {
        let hour = at.div_euclid(3_600);
        let slot = &self.hours[Self::slot(hour)];
        if slot.hour == hour {
            return (slot.lowest, slot.highest);
        }
        self.hours
            .iter()
            .filter(|later| later.hour > hour)
            .min_by_key(|later| later.hour)
            .map(|later| (later.opening, later.opening))
            .unwrap_or((self.sigma, self.sigma))
    }

    pub fn record(&mut self, at: i64, sigma: u64) {
        let hour = at.div_euclid(3_600);
        let previous = self.sigma;
        let slot = &mut self.hours[Self::slot(hour)];
        if slot.hour == hour {
            slot.lowest = slot.lowest.min(sigma);
            slot.highest = slot.highest.max(sigma);
        } else {
            *slot = SigmaHour { hour, opening: previous, lowest: previous.min(sigma), highest: previous.max(sigma) };
        }
        self.sigma = sigma;
        self.updated_at = at;
    }
}

/// An approved Pyth feed (section 6.3), with its netting state (section 11.5) and the last
/// publish time used (section 10.1). Seeds: ["feed", pyth_feed_id].
#[account]
#[derive(InitSpace)]
pub struct Feed {
    pub pyth_feed_id: [u8; 32],
    #[max_len(16)]
    pub symbol: String,
    pub asset_class: AssetClass,
    pub tier: Tier,
    /// The Pyth exponent every price on this feed carries.
    pub exponent: i32,
    /// Approved for new markets. A feed is never deleted, so its open markets keep working.
    pub approved: bool,
    pub schedule: TradingSchedule,
    /// The 30-day average absolute daily return in bps, published weekly (section 7.2).
    pub typical_daily_move_bps: u64,
    pub typical_daily_move_at: i64,
    /// The largest net size the vault holds on the feed, in bps of the vault (section 7.1).
    pub feed_net_cap_bps: u64,
    pub volatility: Volatility,
    /// The newest Pyth publish time used for this feed, other than markouts.
    pub last_publish_time: i64,
    pub netting: FeedNetting,
    /// The net worst case as last computed, counted in the vault's sum over feeds.
    pub net_worst_case: u64,
    /// Σ size of open longs and of open shorts: the vault's net exposure is their difference.
    pub long_size: u64,
    pub short_size: u64,
    /// LP allocation of every binary on the feed, across every app (section 11.3).
    pub binary_lp_allocation: u64,
    pub bump: u8,
}

/// A Pyth price valid for an action on its feed (section 10.1): the price and confidence as
/// mantissas in the feed's precision, and the update's publish time.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct OraclePrice {
    pub price: u128,
    pub conf: u128,
    pub publish_time: i64,
}

impl Feed {
    pub const SEED: &'static [u8] = b"feed";
    pub const MAX_SYMBOL_LEN: usize = 16;

    /// The vault's net size on the feed: longs minus shorts across every app.
    pub fn net_size(&self) -> i128 {
        i128::from(self.long_size) - i128::from(self.short_size)
    }

    /// Section 10.1: reads a fully verified update for this feed that is at most the tier's max
    /// price age old, has a confidence band within the tier's limit and is at least as new as the
    /// last update used, which it then becomes. Any other update is refused with StaleOracle.
    pub fn use_price(&mut self, update: &PriceUpdateV2, now: i64) -> Result<OraclePrice> {
        let message = &update.price_message;
        require!(
            message.feed_id == self.pyth_feed_id && message.exponent == self.exponent,
            CalderError::InvalidAccount
        );
        let limits = self.tier.limits();
        let fresh = now.checked_sub(message.publish_time).is_some_and(|age| age <= limits.max_price_age_seconds);
        require!(
            matches!(update.verification_level, VerificationLevel::Full)
                && message.publish_time >= self.last_publish_time
                && fresh
                && message.price > 0,
            CalderError::StaleOracle
        );
        let price = u128::from(message.price.unsigned_abs());
        let conf = u128::from(message.conf);
        require!(mul(conf, BPS)? <= mul(price, limits.max_confidence_bps)?, CalderError::StaleOracle);
        self.last_publish_time = message.publish_time;
        Ok(OraclePrice { price, conf, publish_time: message.publish_time })
    }
}
