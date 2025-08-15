use anchor_lang::prelude::*;

#[constant]
pub const SEED: &str = "anchor";

pub const FEE_SCALE: u128 = 10000;
pub const MIN_FEE: u16 = 1;
pub const MAX_FEE: u16 = 10000;

pub const MIN_LIQUIDITY: u64 = 100;