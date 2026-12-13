//// Coral types: configuration, per-asset state and redeemers of the
//// `coral_guard` withdraw-0 spender. See `spec/coral.md`.

use cardano/address.{Address, Credential}
use cardano/assets.{AssetName, PolicyId}

/// A native asset by policy and name. (ADA would have an empty policy; the
/// guard refuses it as a watched coin or a haven.)
pub type AssetId {
  policy: PolicyId,
  name: AssetName,
}

/// A non-negative price as a fraction. `den` is always positive.
pub type Rational {
  num: Int,
  den: Int,
}

/// How a feed UTxO's inline datum is laid out.
pub type FeedLayout {
  /// Charli3 datum standard: `#6.121([ ?shared, 1*#6.123([price_map]), ?ext ])`
  /// with `price_map = { 0: price, 1: created, 2: expiry, 3: precision }`.
  /// `entry` picks which `#6.123` price entry to read (0-based).
  Charli3 { entry: Int }
  /// Orcfax "current exchange rate" fact statement:
  /// `RationalDatum { statement: { feed_id, created_at, body: { num, denom } }, _context }`.
  /// `feed_id` must match (e.g. "CER/ADA-USD/3").
  Orcfax { feed_id: ByteArray }
}

/// A feed: the reference input holding `token` carries the datum.
pub type Feed {
  token: AssetId,
  layout: FeedLayout,
}

/// One independent USD price for an asset: `primary`, optionally multiplied by
/// `quote` (e.g. COIN/ADA x ADA/USD, as most Cardano feeds quote against ADA).
pub type PriceSource {
  primary: Feed,
  quote: Option<Feed>,
}

/// An asset Coral prices with a two-source quorum.
///
/// - For a *watched* coin, `threshold` is the depeg line: the coin is
///   impaired when both sources price it at or below `threshold`.
/// - For a *haven* coin, `threshold` is the health line: it is healthy when
///   both sources price it at or above `threshold`.
///
/// Prices are USD per whole token; `scale` is `10^decimals` (1_000_000 for
/// ADA and most Cardano stablecoins).
pub type PricedAsset {
  asset: AssetId,
  scale: Int,
  sources: List<PriceSource>,
  threshold: Rational,
}

/// Validator parameter of `coral_guard`. Fixed for the life of the guard: to
/// change it, the owner withdraws, closes the wallet (`Close`) and opens a new
/// one. The guard refuses to be removed from a live wallet.
pub type GuardConfig {
  /// May spend freely (the Owner branch).
  owner: Credential,
  /// Receives the haven coin on each evacuation, at exactly this address
  /// (payment and stake parts), so a keeper cannot choose where the payout's
  /// ADA is delegated. Its payment part is a key, never a script (the payout
  /// carries the wallet input as its datum) and never the wallet.
  harbor: Address,
  watched: List<PricedAsset>,
  havens: List<PricedAsset>,
  /// ms between arming and the first possible evacuation.
  arm_delay: Int,
  /// Max ms between a transaction's validity bounds (bounds time claims).
  max_validity: Int,
  /// Max age in ms of a feed's `created` time, measured at the upper bound.
  max_feed_age: Int,
  /// Max disagreement between the two sources, in basis points.
  tolerance_bps: Int,
  /// Max share of the window-start balance evacuated per window (bps).
  fill_bps: Int,
  /// Rate-limit window in ms.
  fill_window: Int,
  /// Dutch auction: keeper discount rises from `discount_min_bps` to
  /// `discount_max_bps` over `auction_len` ms once the arm delay has passed.
  discount_min_bps: Int,
  discount_max_bps: Int,
  auction_len: Int,
  /// Protocol fee, paid by the keeper on top of the harbor payout: this share
  /// (bps) of the haven coin owed, to `fee_to`. At most `discount_min_bps`, so
  /// a swap stays worth a keeper's while; 0 turns it off. The owner pays
  /// nothing extra: the fee comes out of the keeper's discount.
  fee_bps: Int,
  fee_to: Credential,
  /// Owner's price floor, in bps of each watched coin's line. A swap needs
  /// both sources at or above `threshold × floor_bps / 10000`; below it Coral
  /// stops selling and the owner decides. It caps what two colluding or
  /// broken oracles can take. At least `min_floor_bps` (10% of the line), so
  /// it cannot be turned off.
  floor_bps: Int,
}

/// Per watched coin, kept in the wallet datum under the guard's script hash.
pub type WatchState {
  /// 0 when disarmed; otherwise the arming transaction's upper bound (ms).
  armed_at: Int,
  window_start: Int,
  /// Balance of the coin held by the wallet when the window opened.
  window_base: Int,
  /// Amount evacuated in the current window.
  filled: Int,
}

/// Withdraw redeemer.
pub type GuardAction {
  /// The owner acts; Coral only checks the owner authorized it.
  OwnerAction
  /// Both sources show `watched[watch_ix]` impaired: start the clock.
  Arm { watch_ix: Int }
  /// Both sources show it healthy again: stop the clock.
  Disarm { watch_ix: Int }
  /// Swap part of the impaired coin for `havens[haven_ix]`, paid to the
  /// harbor at output `harbor_out_ix`.
  Evacuate { watch_ix: Int, haven_ix: Int, harbor_out_ix: Int }
}
