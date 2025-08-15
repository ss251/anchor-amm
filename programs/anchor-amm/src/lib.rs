pub mod constants;
pub mod error;
pub mod instructions;
pub mod state;

use anchor_lang::prelude::*;

pub use constants::*;
pub use instructions::*;
pub use state::*;

declare_id!("CRnJissJAtZbtNG7aPaFj2qpq7fRvC4VuxDfYLoAG6hW");

#[program]
pub mod anchor_amm {
    use super::*;

    pub fn initialize(
        ctx: Context<Initialize>,
        config_id: u64,
        fee: u16,
        authority: Option<Pubkey>
    ) -> Result<()> {
        ctx.accounts.initialize(config_id, fee, authority, &ctx.bumps)
    }

    pub fn deposit(ctx: Context<Deposit>, _seed: u64, amount: u64, max_x: u64, max_y: u64) -> Result<()> {
        ctx.accounts.deposit(amount, max_x, max_y)
    }

    pub fn withdraw(ctx: Context<Withdraw>, _seed: u64, amount: u64, min_x: u64, min_y: u64) -> Result<()> {
        ctx.accounts.withdraw(amount, min_x, min_y)
    }

    pub fn swap(ctx: Context<Swap>, _seed: u64, amount_in: u64, is_x_to_y: bool, min_out: u64) -> Result<()> {
        ctx.accounts.swap(amount_in, is_x_to_y, min_out)
    }
}