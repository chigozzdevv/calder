use anchor_lang::prelude::*;

use crate::math::relay::BidAsk;
use crate::math::{Outcome, TradeSide};

/// What a fill's markouts are measured from (section 11.6).
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, PartialEq, Eq, InitSpace)]
pub enum FillTerms {
    /// The Pyth price the fill used, and the fill's quantity and size.
    Perp { price: u64, quantity: u128, size: u64 },
    /// The binary's fair odds at the fill (SCALE) and the σ it used.
    Binary { outcome: Outcome, fair_value: u64, volatility: u64, shares: u64, base: u64 },
    /// The bid and ask of the fill's own update.
    Event { outcome: Outcome, update: BidAsk, shares: u64, base: u64 },
}

/// One recorded markout: the publish time or readAt of its update and the markout at SCALE.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, PartialEq, Eq, InitSpace)]
pub struct Markout {
    pub update_time: i64,
    pub value: i128,
}

/// One fill's markout record (section 11.6). Seeds: ["fill", market, index], the index counting the
/// market's fills. Each horizon's markout can be replaced by a closer one until 10 minutes after
/// the fill's price time plus the horizon; then the 60-second one joins the app's flow score and
/// the record closes, returning its rent to whoever paid it.
#[account]
#[derive(InitSpace)]
pub struct Fill {
    pub market: Pubkey,
    pub app: Pubkey,
    pub index: u64,
    pub payer: Pubkey,
    pub side: TradeSide,
    /// The publish time of the Pyth price the fill used, or the readAt of its relayer update.
    pub price_time: i64,
    /// The fee rate on the markout's base: the tier's trading fee or the event trading fee.
    pub fee_bps: u64,
    pub terms: FillTerms,
    /// Markouts at 1, 10 and 60 seconds.
    pub markouts: [Option<Markout>; 3],
    pub bump: u8,
}

impl Fill {
    pub const SEED: &'static [u8] = b"fill";
}
