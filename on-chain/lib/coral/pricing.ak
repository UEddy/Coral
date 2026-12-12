//// Integer-only price arithmetic for Coral. Every rounding choice favours the
//// wallet owner: required payouts round up, discounts round down.

use aiken/math
use coral/types.{Rational}

pub const bps_denominator: Int = 10_000

/// A valid price: positive denominator, non-negative numerator.
pub fn is_valid(r: Rational) -> Bool {
  r.den > 0 && r.num >= 0
}

pub fn mul(a: Rational, b: Rational) -> Rational {
  Rational { num: a.num * b.num, den: a.den * b.den }
}

/// a <= b (denominators are positive).
pub fn lte(a: Rational, b: Rational) -> Bool {
  a.num * b.den <= b.num * a.den
}

pub fn max(a: Rational, b: Rational) -> Rational {
  if lte(a, b) {
    b
  } else {
    a
  }
}

pub fn min(a: Rational, b: Rational) -> Rational {
  if lte(a, b) {
    a
  } else {
    b
  }
}

/// The two prices differ by at most `tolerance_bps` of the smaller one.
pub fn agree(a: Rational, b: Rational, tolerance_bps: Int) -> Bool {
  let lo = min(a, b)
  let hi = max(a, b)
  // (hi - lo) / lo <= tol / 10_000, cross-multiplied with positive dens.
  let diff_num = hi.num * lo.den - lo.num * hi.den
  let diff_den = hi.den * lo.den
  diff_num * bps_denominator * lo.den <= tolerance_bps * lo.num * diff_den
}

/// ceil(n / d) for n >= 0, d > 0.
pub fn ceil_div(n: Int, d: Int) -> Int {
  ( n + d - 1 ) / d
}

/// Dutch-auction keeper discount (bps) at time `now`. Zero elapsed time gives
/// `min_bps`; `auction_len` or more gives `max_bps`; linear (floored) between.
pub fn discount_bps(
  elapsed: Int,
  auction_len: Int,
  min_bps: Int,
  max_bps: Int,
) -> Int {
  let t = math.clamp(elapsed, 0, auction_len)
  min_bps + ( max_bps - min_bps ) * t / auction_len
}

/// Smallest amount of the haven coin (base units) that pays for `quantity`
/// base units of the impaired coin at `impaired_price` minus `discount_bps`,
/// valued at `haven_price`. Prices are USD per whole token; scales are
/// `10^decimals`.
///
///   payout >= q * pI * (1 - d) * scaleH / (pH * scaleI)
pub fn required_payout(
  quantity: Int,
  impaired_price: Rational,
  impaired_scale: Int,
  haven_price: Rational,
  haven_scale: Int,
  discount: Int,
) -> Int {
  let num = quantity * impaired_price.num * haven_price.den * haven_scale * (
    bps_denominator - discount
  )
  let den = impaired_price.den * haven_price.num * impaired_scale * bps_denominator
  ceil_div(num, den)
}

// ------------------------------------------------------------------ tests

test agree_within_tolerance() {
  agree(Rational(1000, 1000), Rational(1004, 1000), 50)
}

test agree_rejects_outside_tolerance() {
  !agree(Rational(1000, 1000), Rational(1006, 1000), 50)
}

test agree_is_symmetric() {
  agree(Rational(1005, 1000), Rational(1, 1), 50) && agree(
    Rational(1, 1),
    Rational(1005, 1000),
    50,
  )
}

test discount_rises_linearly() {
  and {
    discount_bps(0, 3_600_000, 50, 500) == 50,
    discount_bps(1_800_000, 3_600_000, 50, 500) == 275,
    discount_bps(3_600_000, 3_600_000, 50, 500) == 500,
    discount_bps(99_000_000, 3_600_000, 50, 500) == 500,
    discount_bps(-5, 3_600_000, 50, 500) == 50,
  }
}

test payout_one_to_one_no_discount() {
  // 100 coins at $0.90 into a $1.00 haven, same decimals: 90 haven coins.
  required_payout(
    100_000_000,
    Rational(90, 100),
    1_000_000,
    Rational(1, 1),
    1_000_000,
    0,
  ) == 90_000_000
}

test payout_rounds_up() {
  // 1 base unit at $0.5 with 1% discount = 0.495 units -> 1.
  required_payout(1, Rational(1, 2), 1_000_000, Rational(1, 1), 1_000_000, 100) == 1
}

test payout_respects_decimals() {
  // 1 whole 6-dec coin at $0.80 into ADA at $0.40 (6 dec): 2 ADA.
  required_payout(
    1_000_000,
    Rational(80, 100),
    1_000_000,
    Rational(40, 100),
    1_000_000,
    0,
  ) == 2_000_000
}
