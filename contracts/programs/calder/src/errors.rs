use anchor_lang::prelude::*;

#[error_code]
pub enum CalderError {
    #[msg("The trade or renewal would break an app, market, feed, tag or vault cap")]
    CapacityExceeded,
    #[msg("The market only accepts closes and sales")]
    ReduceOnly,
    #[msg("The feed is outside its trading hours, or the event market's trading has closed")]
    MarketClosed,
    #[msg("Binds and sells on a binary stop 5 minutes before expiry")]
    TradingCutoff,
    #[msg("The emergency pause is on and the trade adds risk")]
    Paused,
    #[msg("No valid, fully verified Pyth price at least as new as the last one used for the feed")]
    StaleOracle,
    #[msg("No valid relayer update for the market within its age, forward rule and move limit, or no first price yet")]
    SourceStale,
    #[msg("Either side of the primary venue's book is thinner than the set depth")]
    DepthTooThin,
    #[msg("Leverage is above the market's max leverage")]
    LeverageTooHigh,
    #[msg("Collateral is below the minimum")]
    BelowMinCollateral,
    #[msg("The claim book would fail its tail-risk bound, the market fails the per-market check, or the drift rule has stopped new claims")]
    TailRiskLimit,
    #[msg("A binary's expiry is less than 15 minutes after creation")]
    ExpiryTooSoon,
    #[msg("A binary's expiry falls outside the feed's trading hours")]
    ExpiryOutsideHours,
    #[msg("A perp's max move is above the feed's max move limit")]
    MaxMoveTooHigh,
    #[msg("The feed isn't in the registry")]
    FeedNotApproved,
    #[msg("The venue or category isn't approved, or the listing failed the listing check")]
    EventNotApproved,
    #[msg("The fill moved past the allowed slippage")]
    SlippageExceeded,
    #[msg("The authorization or signed close expired before it was used")]
    QuoteExpired,
    #[msg("The wallet doesn't own the cover or the withdrawal request")]
    NotOwner,
    #[msg("The position's profit doesn't cover its renewal costs")]
    NotProfitable,
    #[msg("The withdrawal's wait isn't over or the queue hasn't reached it")]
    WithdrawalNotReady,
    #[msg("The wallet lacks the USDC for collateral and fees")]
    InsufficientFunds,
    #[msg("The authorization or signed close is missing, invalid or already used")]
    Unauthorized,
    #[msg("Another app already has this program id")]
    ProgramAlreadyRegistered,
    #[msg("Arithmetic overflow or division by zero")]
    MathOverflow,
    #[msg("An account doesn't match the one the instruction needs")]
    InvalidAccount,
    #[msg("An amount or value is zero, out of range or more than the cover or account holds")]
    InvalidAmount,
    #[msg("The queued change's delay isn't over")]
    ChangeNotReady,
    #[msg("The keeper job has nothing to do: its trigger hasn't been reached or nothing can move")]
    NotTriggered,
    #[msg("The market hasn't settled or been voided yet")]
    NotSettled,
    #[msg("The market's result or settlement isn't at the step this needs")]
    WrongPhase,
}
