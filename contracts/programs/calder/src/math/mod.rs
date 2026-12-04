//! Integer fixed-point math shared with packages/core, function by function.
//!
//! USDC amounts and claim shares are base units (1 USDC = 1,000,000). Claim prices and relayed
//! bid and ask are USDC per share at PRICE_SCALE. Asset prices are Pyth mantissas, and every price
//! in one computation shares its feed's exponent. Fee rates, spreads, caps and max moves are whole
//! basis points. Ratios, rates, odds, volatility, the borrow index and quantities are fixed point
//! at SCALE (1e18). Times are Unix seconds and a year is 365 days.
//!
//! Every division rounds explicitly in the vault's favor. Rust integer division truncates toward
//! zero exactly like bigint division, and products inside mul_div are exact 256-bit values.

use anchor_lang::prelude::*;

use crate::errors::CalderError;

pub mod capacity;
pub mod fees;
pub mod netting;
pub mod odds;
pub mod relay;
pub mod risk;
pub mod spread;
pub mod waterfall;

pub type MathResult<T> = core::result::Result<T, CalderError>;

pub const USDC: u128 = 1_000_000;
pub const PRICE_SCALE: u128 = 1_000_000;
pub const BPS: u128 = 10_000;
pub const SCALE: u128 = 1_000_000_000_000_000_000;
pub const HALF_SCALE: u128 = SCALE / 2;
pub const PRICE_TO_SCALE: u128 = SCALE / PRICE_SCALE;

pub const SECONDS_PER_MINUTE: u128 = 60;
pub const SECONDS_PER_HOUR: u128 = 3_600;
pub const SECONDS_PER_DAY: u128 = 86_400;
pub const SECONDS_PER_YEAR: u128 = 31_536_000;

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, PartialEq, Eq, InitSpace)]
pub enum Side {
    Long,
    Short,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, PartialEq, Eq, InitSpace)]
pub enum Direction {
    Above,
    Below,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, PartialEq, Eq, InitSpace)]
pub enum Outcome {
    Yes,
    No,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, PartialEq, Eq, InitSpace)]
pub enum TradeSide {
    Buy,
    Sell,
}

pub fn add(a: u128, b: u128) -> MathResult<u128> {
    a.checked_add(b).ok_or(CalderError::MathOverflow)
}

pub fn sub(a: u128, b: u128) -> MathResult<u128> {
    a.checked_sub(b).ok_or(CalderError::MathOverflow)
}

pub fn mul(a: u128, b: u128) -> MathResult<u128> {
    a.checked_mul(b).ok_or(CalderError::MathOverflow)
}

pub fn signed_add(a: i128, b: i128) -> MathResult<i128> {
    a.checked_add(b).ok_or(CalderError::MathOverflow)
}

pub fn signed_sub(a: i128, b: i128) -> MathResult<i128> {
    a.checked_sub(b).ok_or(CalderError::MathOverflow)
}

pub fn signed_mul(a: i128, b: i128) -> MathResult<i128> {
    a.checked_mul(b).ok_or(CalderError::MathOverflow)
}

pub fn signed(value: u128) -> MathResult<i128> {
    i128::try_from(value).map_err(|_| CalderError::MathOverflow)
}

pub fn unsigned(value: i128) -> MathResult<u128> {
    u128::try_from(value).map_err(|_| CalderError::MathOverflow)
}

pub fn to_u64(value: u128) -> MathResult<u64> {
    u64::try_from(value).map_err(|_| CalderError::MathOverflow)
}

pub fn to_i64(value: i128) -> MathResult<i64> {
    i64::try_from(value).map_err(|_| CalderError::MathOverflow)
}

/// value + amount, for a u64 account field.
pub fn add_u64(value: u64, amount: u128) -> MathResult<u64> {
    to_u64(add(u128::from(value), amount)?)
}

/// value − amount, for a u64 account field.
pub fn sub_u64(value: u64, amount: u128) -> MathResult<u64> {
    to_u64(sub(u128::from(value), amount)?)
}

/// max(value, 0)
pub fn positive_part(value: i128) -> u128 {
    if value > 0 {
        value.unsigned_abs()
    } else {
        0
    }
}

/// ceil(a ÷ d) for d > 0.
pub fn div_up(a: u128, d: u128) -> MathResult<u128> {
    if d == 0 {
        return Err(CalderError::MathOverflow);
    }
    Ok(a / d + u128::from(a % d != 0))
}

/// floor(a ÷ d) for any a and d > 0.
pub fn div_floor(a: i128, d: i128) -> MathResult<i128> {
    if d <= 0 {
        return Err(CalderError::MathOverflow);
    }
    let q = a / d;
    Ok(if a < 0 && q * d != a { q - 1 } else { q })
}

/// ceil(a ÷ d) for any a and d > 0.
pub fn div_ceil(a: i128, d: i128) -> MathResult<i128> {
    let negated = a.checked_neg().ok_or(CalderError::MathOverflow)?;
    div_floor(negated, d)?.checked_neg().ok_or(CalderError::MathOverflow)
}

/// The exact 256-bit product of a and b as (high, low) 128-bit halves.
fn widening_mul(a: u128, b: u128) -> (u128, u128) {
    const MASK: u128 = u64::MAX as u128;
    let (a1, a0) = (a >> 64, a & MASK);
    let (b1, b0) = (b >> 64, b & MASK);
    let p00 = a0 * b0;
    let p01 = a0 * b1;
    let p10 = a1 * b0;
    let p11 = a1 * b1;
    let middle = (p00 >> 64) + (p01 & MASK) + (p10 & MASK);
    let low = (p00 & MASK) | ((middle & MASK) << 64);
    let high = p11 + (p01 >> 64) + (p10 >> 64) + (middle >> 64);
    (high, low)
}

/// (high × 2^128 + low) ÷ d as (quotient, remainder), when the quotient fits 128 bits.
fn div_wide(high: u128, low: u128, d: u128) -> MathResult<(u128, u128)> {
    if d == 0 || high >= d {
        return Err(CalderError::MathOverflow);
    }
    if high == 0 {
        return Ok((low / d, low % d));
    }
    let mut remainder = high;
    let mut quotient = 0u128;
    for bit in (0..128).rev() {
        let carry = remainder >> 127;
        remainder = (remainder << 1) | ((low >> bit) & 1);
        quotient <<= 1;
        if carry == 1 || remainder >= d {
            remainder = remainder.wrapping_sub(d);
            quotient |= 1;
        }
    }
    Ok((quotient, remainder))
}

/// floor(a × b ÷ d) for d > 0, with the product computed exactly.
pub fn mul_div(a: u128, b: u128, d: u128) -> MathResult<u128> {
    let (high, low) = widening_mul(a, b);
    Ok(div_wide(high, low, d)?.0)
}

/// ceil(a × b ÷ d) for d > 0, with the product computed exactly.
pub fn mul_div_up(a: u128, b: u128, d: u128) -> MathResult<u128> {
    let (high, low) = widening_mul(a, b);
    let (quotient, remainder) = div_wide(high, low, d)?;
    add(quotient, u128::from(remainder != 0))
}

/// floor(a × b ÷ d) for any a, b ≥ 0 and d > 0, rounding toward −∞.
pub fn mul_div_floor(a: i128, b: u128, d: u128) -> MathResult<i128> {
    if a < 0 {
        let magnitude = mul_div_up(a.unsigned_abs(), b, d)?;
        signed(magnitude)?.checked_neg().ok_or(CalderError::MathOverflow)
    } else {
        signed(mul_div(a.unsigned_abs(), b, d)?)
    }
}

/// a × b ÷ d truncated toward zero, for any a, b ≥ 0 and d > 0.
pub fn mul_div_truncating(a: i128, b: u128, d: u128) -> MathResult<i128> {
    let magnitude = signed(mul_div(a.unsigned_abs(), b, d)?)?;
    Ok(if a < 0 { -magnitude } else { magnitude })
}

/// floor(√n) by Newton's method from x = n.
pub fn sqrt(n: u128) -> u128 {
    if n < 2 {
        return n;
    }
    let mut x = n;
    let mut y = (x >> 1) + (x & 1);
    while y < x {
        x = y;
        y = (x + n / x) >> 1;
    }
    x
}

/// ceil(√n)
pub fn sqrt_up(n: u128) -> u128 {
    let root = sqrt(n);
    if root * root == n {
        root
    } else {
        root + 1
    }
}

/// floor(√x) of a SCALE value, as a SCALE value.
pub fn sqrt_scaled(x: u128) -> MathResult<u128> {
    Ok(sqrt(mul(x, SCALE)?))
}

/// ceil(√x) of a SCALE value, as a SCALE value.
pub fn sqrt_scaled_up(x: u128) -> MathResult<u128> {
    Ok(sqrt_up(mul(x, SCALE)?))
}

pub fn price_to_scaled(price: u128) -> MathResult<u128> {
    mul(price, PRICE_TO_SCALE)
}

pub fn scaled_to_price_up(value: u128) -> MathResult<u128> {
    div_up(value, PRICE_TO_SCALE)
}

pub fn scaled_to_price_down(value: u128) -> u128 {
    value / PRICE_TO_SCALE
}

/// amount × bps ÷ 10,000, rounded up.
pub fn bps_of_up(amount: u128, bps: u128) -> MathResult<u128> {
    mul_div_up(amount, bps, BPS)
}

/// amount × bps ÷ 10,000, rounded down.
pub fn bps_of(amount: u128, bps: u128) -> MathResult<u128> {
    mul_div(amount, bps, BPS)
}
