use anchor_lang::prelude::*;

#[account]
#[derive(InitSpace)]
pub struct Venue {
    #[max_len(16)]
    pub name: String,
    pub approved: bool,
    pub bump: u8,
}

impl Venue {
    pub const SEED: &'static [u8] = b"venue";
    pub const MAX_NAME_LEN: usize = 16;
}

#[account]
#[derive(InitSpace)]
pub struct Category {
    #[max_len(32)]
    pub name: String,
    pub approved: bool,
    pub bump: u8,
}

impl Category {
    pub const SEED: &'static [u8] = b"category";
    pub const MAX_NAME_LEN: usize = 32;
}
