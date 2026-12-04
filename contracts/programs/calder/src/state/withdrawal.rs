use anchor_lang::prelude::*;

/// A pool's withdrawal queue (section 14.1). Requests get ids in order from `next_id`; `head` is
/// the oldest id that may still be queued. A request skipped for its minimum keeps its id, so it
/// keeps its place, and the requests behind it are still paid in order.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, Default, PartialEq, Eq, InitSpace)]
pub struct WithdrawalQueue {
    pub head: u64,
    pub next_id: u64,
    pub queued: u64,
}

/// One queued vault or backing withdrawal (sections 14.1 and 14.2). Seeds: ["withdrawal", pool, id],
/// where the pool is the vault account or an app's backing account. The shares or backing tokens
/// it locks sit in the pool's locked token account until the request is paid or cancelled.
#[account]
#[derive(InitSpace)]
pub struct WithdrawalRequest {
    pub pool: Pubkey,
    pub id: u64,
    pub owner: Pubkey,
    pub amount: u64,
    pub requested_at: i64,
    pub ready_at: i64,
    /// The least USDC the owner accepts; a request that would be paid less is skipped.
    pub min_amount: Option<u64>,
    pub bump: u8,
}

impl WithdrawalRequest {
    pub const SEED: &'static [u8] = b"withdrawal";
}
