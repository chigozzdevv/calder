use anchor_lang::prelude::*;

use crate::errors::CalderError;

/// A pool's withdrawal queue (section 14.1). Requests get ids in order from `next_id`; `head` is
/// the oldest id that may still be queued. A request skipped for its minimum keeps its id, so it
/// keeps its place, and the requests behind it are still paid in order.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, Default, PartialEq, Eq, InitSpace)]
pub struct WithdrawalQueue {
    pub head: u64,
    pub next_id: u64,
    pub queued: u64,
}

impl WithdrawalQueue {
    /// Queues a new request and returns its id.
    pub fn push(&mut self) -> Result<u64> {
        let id = self.next_id;
        self.next_id = id.checked_add(1).ok_or(CalderError::MathOverflow)?;
        self.queued = self.queued.checked_add(1).ok_or(CalderError::MathOverflow)?;
        Ok(id)
    }

    /// Takes a paid or cancelled request out; an empty queue's head moves past every id handed out.
    pub fn release(&mut self) -> Result<()> {
        self.queued = self.queued.checked_sub(1).ok_or(CalderError::MathOverflow)?;
        if self.queued == 0 {
            self.head = self.next_id;
        }
        Ok(())
    }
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
