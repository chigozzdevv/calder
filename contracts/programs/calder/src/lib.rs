use anchor_lang::prelude::*;

pub mod constants;
pub mod errors;
pub mod events;
pub mod instructions;
pub mod math;
pub mod state;

declare_id!("9aoAZYDb1nEBgymJ96EBze4iRmM6WnKfma2kAPVUS7m1");

#[program]
pub mod calder {}
