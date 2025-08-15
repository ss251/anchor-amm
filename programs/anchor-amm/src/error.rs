use anchor_lang::prelude::*;

#[error_code]
pub enum ErrorCode {
    #[msg("Invalid fee value")]
    InvalidFee,
    #[msg("Slippage exceeded")]
    SlippageExceeded,
    #[msg("Insufficient liquidity")]
    InsufficientLiquidity,
    #[msg("Invalid amount")]
    InvalidAmount,
    #[msg("Overflow in calculation")]
    Overflow,
    #[msg("Insufficient funds")]
    InsufficientFunds,
    #[msg("Pool is locked")]
    PoolLocked,
    #[msg("Unauthorized")]
    Unauthorized,
    #[msg("Constant product curve error")]
    CurveError,
}

impl From<constant_product_curve::CurveError> for ErrorCode {
    fn from(_: constant_product_curve::CurveError) -> Self {
        ErrorCode::CurveError
    }
}