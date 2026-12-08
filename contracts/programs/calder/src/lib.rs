use anchor_lang::prelude::*;

pub mod constants;
pub mod errors;
pub mod events;
pub mod instructions;
pub mod math;
pub mod state;

pub use instructions::*;
use math::relay::VenueTrades;
use math::Direction;
use state::{ChangeAction, EventResult};

declare_id!("9aoAZYDb1nEBgymJ96EBze4iRmM6WnKfma2kAPVUS7m1");

#[program]
pub mod calder {
    use super::*;

    pub fn initialize_protocol(ctx: Context<InitializeProtocol>, roles: ProtocolRoles) -> Result<()> {
        instructions::admin::protocol::initialize_protocol(ctx, roles)
    }

    pub fn initialize_vault(ctx: Context<InitializeVault>) -> Result<()> {
        instructions::admin::protocol::initialize_vault(ctx)
    }

    pub fn execute_role_change(ctx: Context<ExecuteRoleChange>) -> Result<()> {
        instructions::admin::protocol::execute_role_change(ctx)
    }

    pub fn collect_protocol_fees(ctx: Context<CollectProtocolFees>) -> Result<()> {
        instructions::admin::protocol::collect_protocol_fees(ctx)
    }

    pub fn queue_change(ctx: Context<QueueChange>, action: ChangeAction) -> Result<()> {
        instructions::admin::timelock::queue_change(ctx, action)
    }

    pub fn cancel_change(ctx: Context<CancelChange>) -> Result<()> {
        instructions::admin::timelock::cancel_change(ctx)
    }

    pub fn execute_upgrade(ctx: Context<ExecuteUpgrade>) -> Result<()> {
        instructions::admin::timelock::execute_upgrade(ctx)
    }

    pub fn close_upgrade_buffer(ctx: Context<CloseUpgradeBuffer>) -> Result<()> {
        instructions::admin::timelock::close_upgrade_buffer(ctx)
    }

    pub fn execute_feed_listing(ctx: Context<ExecuteFeedListing>, pyth_feed_id: [u8; 32]) -> Result<()> {
        instructions::admin::feeds::execute_feed_listing(ctx, pyth_feed_id)
    }

    pub fn execute_feed_update(ctx: Context<ExecuteFeedUpdate>) -> Result<()> {
        instructions::admin::feeds::execute_feed_update(ctx)
    }

    pub fn execute_venue_change(ctx: Context<ExecuteVenueChange>, name: String) -> Result<()> {
        instructions::admin::venues::execute_venue_change(ctx, name)
    }

    pub fn execute_category_change(ctx: Context<ExecuteCategoryChange>, name: String) -> Result<()> {
        instructions::admin::venues::execute_category_change(ctx, name)
    }

    pub fn execute_relayer_change(ctx: Context<ExecuteRelayerChange>, relayer_key: Pubkey) -> Result<()> {
        instructions::admin::venues::execute_relayer_change(ctx, relayer_key)
    }

    pub fn execute_resolver_change(ctx: Context<ExecuteResolverChange>, resolver_key: Pubkey) -> Result<()> {
        instructions::admin::venues::execute_resolver_change(ctx, resolver_key)
    }

    pub fn set_pause(ctx: Context<SetPause>, paused: bool) -> Result<()> {
        instructions::admin::pause::set_pause(ctx, paused)
    }

    pub fn suspend_relayer(ctx: Context<SuspendRelayer>) -> Result<()> {
        instructions::admin::pause::suspend_relayer(ctx)
    }

    pub fn register_signer_app(ctx: Context<RegisterSignerApp>, name: String, fee_bps: u64, signer: Pubkey) -> Result<()> {
        instructions::apps::register::register_signer_app(ctx, name, fee_bps, signer)
    }

    pub fn register_app(ctx: Context<RegisterApp>) -> Result<()> {
        instructions::apps::register::register_app(ctx)
    }

    pub fn update_app(ctx: Context<UpdateApp>, settings: AppSettings) -> Result<()> {
        instructions::apps::update::update_app(ctx, settings)
    }

    pub fn collect_app_fees(ctx: Context<CollectAppFees>) -> Result<()> {
        instructions::apps::update::collect_app_fees(ctx)
    }

    pub fn create_perp_market(ctx: Context<CreatePerpMarket>, max_leverage: u64, max_move_bps: u64) -> Result<()> {
        instructions::apps::markets::create_perp_market(ctx, max_leverage, max_move_bps)
    }

    pub fn create_binary_market(
        ctx: Context<CreateBinaryMarket>,
        strike: u64,
        direction: Direction,
        expires_at: i64,
    ) -> Result<()> {
        instructions::apps::markets::create_binary_market(ctx, strike, direction, expires_at)
    }

    pub fn create_event_market<'info>(
        ctx: Context<'_, '_, '_, 'info, CreateEventMarket<'info>>,
        listing: Listing,
    ) -> Result<()> {
        instructions::apps::markets::create_event_market(ctx, listing)
    }

    pub fn add_tags<'info>(ctx: Context<'_, '_, '_, 'info, AddTags<'info>>, addition: TagAddition) -> Result<()> {
        instructions::apps::tags::add_tags(ctx, addition)
    }

    pub fn register_relayer(ctx: Context<RegisterRelayer>, amount: u64) -> Result<()> {
        instructions::relayers::register::register_relayer(ctx, amount)
    }

    pub fn register_resolver(ctx: Context<RegisterResolver>, amount: u64) -> Result<()> {
        instructions::relayers::register::register_resolver(ctx, amount)
    }

    pub fn add_bond(ctx: Context<AddBond>, amount: u64) -> Result<()> {
        instructions::relayers::bond::add_bond(ctx, amount)
    }

    pub fn deposit(ctx: Context<Deposit>, amount: u64) -> Result<()> {
        instructions::pools::deposit::deposit(ctx, amount)
    }

    pub fn deposit_backing(ctx: Context<DepositBacking>, amount: u64) -> Result<()> {
        instructions::pools::deposit::deposit_backing(ctx, amount)
    }

    pub fn request_withdrawal(ctx: Context<RequestWithdrawal>, shares: u64, min_amount: Option<u64>) -> Result<()> {
        instructions::pools::withdraw::request_withdrawal(ctx, shares, min_amount)
    }

    pub fn request_backing_withdrawal(
        ctx: Context<RequestBackingWithdrawal>,
        tokens: u64,
        min_amount: Option<u64>,
    ) -> Result<()> {
        instructions::pools::withdraw::request_backing_withdrawal(ctx, tokens, min_amount)
    }

    pub fn cancel_withdrawal(ctx: Context<CancelWithdrawal>) -> Result<()> {
        instructions::pools::withdraw::cancel_withdrawal(ctx)
    }

    pub fn cancel_backing_withdrawal(ctx: Context<CancelBackingWithdrawal>) -> Result<()> {
        instructions::pools::withdraw::cancel_backing_withdrawal(ctx)
    }

    pub fn complete_withdrawals<'info>(ctx: Context<'_, '_, '_, 'info, CompleteWithdrawals<'info>>) -> Result<()> {
        instructions::pools::complete::complete_withdrawals(ctx)
    }

    pub fn complete_backing_withdrawals<'info>(
        ctx: Context<'_, '_, '_, 'info, CompleteBackingWithdrawals<'info>>,
    ) -> Result<()> {
        instructions::pools::complete::complete_backing_withdrawals(ctx)
    }

    pub fn bind_position(ctx: Context<BindPosition>, order: PerpOrder, approval: Option<BindApproval>) -> Result<()> {
        instructions::perps::bind::bind_position(ctx, order, approval)
    }

    pub fn adjust_position(ctx: Context<AdjustPosition>, adjustment: Adjustment) -> Result<()> {
        instructions::perps::adjust::adjust_position(ctx, adjustment)
    }

    pub fn close_position(
        ctx: Context<ClosePosition>,
        size: Option<u64>,
        limit_price: Option<u64>,
        approval: Option<SignerApproval>,
    ) -> Result<()> {
        instructions::perps::close::close_position(ctx, size, limit_price, approval)
    }

    pub fn renew_position(ctx: Context<RenewPosition>, approval: Option<SignerApproval>) -> Result<()> {
        instructions::perps::renew::renew_position(ctx, approval)
    }

    pub fn update_position(
        ctx: Context<UpdatePosition>,
        settings: PositionSettings,
        approval: Option<SignerApproval>,
    ) -> Result<()> {
        instructions::perps::update::update_position(ctx, settings, approval)
    }

    pub fn bind_binary_claim(
        ctx: Context<BindBinaryClaim>,
        order: ClaimOrder,
        approval: Option<SignerApproval>,
    ) -> Result<()> {
        instructions::claims::bind::bind_binary_claim(ctx, order, approval)
    }

    pub fn bind_event_claim<'info>(
        ctx: Context<'_, '_, '_, 'info, BindEventClaim<'info>>,
        order: ClaimOrder,
        update: SignedUpdate,
        approval: Option<SignerApproval>,
    ) -> Result<()> {
        instructions::claims::bind::bind_event_claim(ctx, order, update, approval)
    }

    pub fn sell_binary_claim(ctx: Context<SellBinaryClaim>, shares: u64, min_proceeds: u64) -> Result<()> {
        instructions::claims::sell::sell_binary_claim(ctx, shares, min_proceeds)
    }

    pub fn sell_event_claim<'info>(
        ctx: Context<'_, '_, '_, 'info, SellEventClaim<'info>>,
        shares: u64,
        min_proceeds: u64,
        update: SignedUpdate,
    ) -> Result<()> {
        instructions::claims::sell::sell_event_claim(ctx, shares, min_proceeds, update)
    }

    pub fn redeem_claim(ctx: Context<RedeemClaim>) -> Result<()> {
        instructions::claims::redeem::redeem_claim(ctx)
    }

    pub fn liquidate_position(ctx: Context<LiquidatePosition>) -> Result<()> {
        instructions::keeper::liquidate::liquidate_position(ctx)
    }

    pub fn cap_position(ctx: Context<CapPosition>) -> Result<()> {
        instructions::keeper::cap::cap_position(ctx)
    }

    pub fn auto_renew_position(ctx: Context<AutoRenewPosition>) -> Result<()> {
        instructions::keeper::renew::auto_renew_position(ctx)
    }

    pub fn mark_perp_market(ctx: Context<MarkPerpMarket>) -> Result<()> {
        instructions::keeper::mark::mark_perp_market(ctx)
    }

    pub fn mark_binary_market(ctx: Context<MarkBinaryMarket>) -> Result<()> {
        instructions::keeper::mark::mark_binary_market(ctx)
    }

    pub fn mark_event_market<'info>(
        ctx: Context<'_, '_, '_, 'info, MarkEventMarket<'info>>,
        update: SignedUpdate,
        second_update: Option<SignedUpdate>,
    ) -> Result<()> {
        instructions::keeper::mark::mark_event_market(ctx, update, second_update)
    }

    pub fn top_up_claim_book(ctx: Context<TopUpClaimBook>) -> Result<()> {
        instructions::keeper::topup::top_up_claim_book(ctx)
    }

    pub fn post_fallback_window(ctx: Context<PostFallbackWindow>) -> Result<()> {
        instructions::keeper::settle::post_fallback_window(ctx)
    }

    pub fn settle_binary_market(ctx: Context<SettleBinaryMarket>) -> Result<()> {
        instructions::keeper::settle::settle_binary_market(ctx)
    }

    pub fn settle_event_market<'info>(ctx: Context<'_, '_, '_, 'info, SettleEventMarket<'info>>) -> Result<()> {
        instructions::keeper::settle::settle_event_market(ctx)
    }

    pub fn post_result(ctx: Context<ResolverPost>, result: EventResult) -> Result<()> {
        instructions::keeper::resolve::post_result(ctx, result)
    }

    pub fn post_venue_change(ctx: Context<ResolverPost>, venue_closes_at: Option<i64>) -> Result<()> {
        instructions::keeper::resolve::post_venue_change(ctx, venue_closes_at)
    }

    pub fn dispute_result(ctx: Context<DisputeResult>) -> Result<()> {
        instructions::keeper::dispute::dispute_result(ctx)
    }

    pub fn decide_dispute<'info>(
        ctx: Context<'_, '_, '_, 'info, DecideDispute<'info>>,
        venue_result: EventResult,
    ) -> Result<()> {
        instructions::council::decide::decide_dispute(ctx, venue_result)
    }

    pub fn council_post_result<'info>(
        ctx: Context<'_, '_, '_, 'info, CouncilPostResult<'info>>,
        result: EventResult,
    ) -> Result<()> {
        instructions::council::post::council_post_result(ctx, result)
    }

    pub fn void_event_market<'info>(ctx: Context<'_, '_, '_, 'info, VoidEventMarket<'info>>) -> Result<()> {
        instructions::council::void::void_event_market(ctx)
    }

    pub fn cut_relayer_bond(ctx: Context<CutRelayerBond>, update: SignedUpdate, trades: Option<VenueTrades>) -> Result<()> {
        instructions::council::cut::cut_relayer_bond(ctx, update, trades)
    }
}
