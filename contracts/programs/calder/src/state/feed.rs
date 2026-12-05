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

// Weekly sessions use UTC minutes from Monday 00:00 and exclude the end minute.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, PartialEq, Eq, InitSpace)]
pub struct Session {
    pub start: u16,
    pub end: u16,
}

// Closures exclude the end timestamp.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, PartialEq, Eq, InitSpace)]
pub struct Closure {
    pub start: i64,
    pub end: i64,
}

// Split a session crossing Monday 00:00 into two entries.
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
    // First Monday after the Unix epoch.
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

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, Default, PartialEq, Eq, InitSpace)]
pub struct SigmaHour {
    pub hour: i64,
    pub opening: u64,
    pub lowest: u64,
    pub highest: u64,
}

// Volatility is annualized at SCALE. The history enforces the 24-hour limit.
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

    // Use both extremes when volatility changed within the hour.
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

#[account]
#[derive(InitSpace)]
pub struct Feed {
    pub pyth_feed_id: [u8; 32],
    #[max_len(16)]
    pub symbol: String,
    pub asset_class: AssetClass,
    pub tier: Tier,
    pub exponent: i32,
    pub approved: bool,
    pub schedule: TradingSchedule,
    pub typical_daily_move_bps: u64,
    pub typical_daily_move_at: i64,
    pub feed_net_cap_bps: u64,
    pub volatility: Volatility,
    pub last_publish_time: i64,
    pub netting: FeedNetting,
    pub net_worst_case: u64,
    pub long_size: u64,
    pub short_size: u64,
    pub binary_lp_allocation: u64,
    pub bump: u8,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct OraclePrice {
    pub price: u128,
    pub conf: u128,
    pub publish_time: i64,
}

impl Feed {
    pub const SEED: &'static [u8] = b"feed";
    pub const MAX_SYMBOL_LEN: usize = 16;

    pub fn net_size(&self) -> i128 {
        i128::from(self.long_size) - i128::from(self.short_size)
    }

    pub fn verified_price(&self, update: &PriceUpdateV2) -> Result<OraclePrice> {
        let message = &update.price_message;
        require!(
            message.feed_id == self.pyth_feed_id && message.exponent == self.exponent,
            CalderError::InvalidAccount
        );
        require!(
            matches!(update.verification_level, VerificationLevel::Full) && message.price > 0,
            CalderError::StaleOracle
        );
        let price = u128::from(message.price.unsigned_abs());
        let conf = u128::from(message.conf);
        require!(mul(conf, BPS)? <= mul(price, self.tier.limits().max_confidence_bps)?, CalderError::StaleOracle);
        Ok(OraclePrice { price, conf, publish_time: message.publish_time })
    }

    pub fn use_price(&mut self, update: &PriceUpdateV2, now: i64) -> Result<OraclePrice> {
        let oracle = self.verified_price(update)?;
        let max_age = self.tier.limits().max_price_age_seconds;
        let fresh = now.checked_sub(oracle.publish_time).is_some_and(|age| age <= max_age);
        require!(oracle.publish_time >= self.last_publish_time && fresh, CalderError::StaleOracle);
        self.last_publish_time = oracle.publish_time;
        Ok(oracle)
    }

    pub fn last_price(&mut self, update: &PriceUpdateV2) -> Result<OraclePrice> {
        let oracle = self.verified_price(update)?;
        require!(oracle.publish_time >= self.last_publish_time, CalderError::StaleOracle);
        self.last_publish_time = oracle.publish_time;
        Ok(oracle)
    }
}
