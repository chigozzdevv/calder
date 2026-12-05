use anchor_lang::prelude::*;

use crate::errors::CalderError;

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, Default, PartialEq, Eq, InitSpace)]
pub struct WithdrawalQueue {
    pub head: u64,
    pub next_id: u64,
    pub queued: u64,
}

impl WithdrawalQueue {
    pub fn push(&mut self) -> Result<u64> {
        let id = self.next_id;
        self.next_id = id.checked_add(1).ok_or(CalderError::MathOverflow)?;
        self.queued = self.queued.checked_add(1).ok_or(CalderError::MathOverflow)?;
        Ok(id)
    }

    pub fn release(&mut self) -> Result<()> {
        self.queued = self.queued.checked_sub(1).ok_or(CalderError::MathOverflow)?;
        if self.queued == 0 {
            self.head = self.next_id;
        }
        Ok(())
    }
}

#[account]
#[derive(InitSpace)]
pub struct WithdrawalRequest {
    pub pool: Pubkey,
    pub id: u64,
    pub owner: Pubkey,
    pub amount: u64,
    pub requested_at: i64,
    pub ready_at: i64,
    pub min_amount: Option<u64>,
    pub bump: u8,
}

impl WithdrawalRequest {
    pub const SEED: &'static [u8] = b"withdrawal";
}
