//// The `coral_guard` rules, as plain functions so tests can drive them
//// directly. The validator in `validators/coral_guard.ak` is a thin wrapper.
////
//// Coral is a delegated spender of a ContractsLibrary smart wallet: the
//// wallet runs it (withdraw-0) on each `Spend`, alongside the base M-of-N
//// signature floor, and keeps Coral's state in its datum under Coral's hash.

use aiken/collection/list
use aiken/crypto.{ScriptHash}
use aiken/interval.{Finite}
use cardano/address.{Credential, Script, VerificationKey}
use cardano/assets.{AssetName, Assets}
use cardano/transaction.{
  InlineDatum, Input, Output, OutputReference, Transaction,
}
use contracts_library/authorization
use contracts_library/smart_wallet/withdrawal
use coral/oracle
use coral/pricing
use coral/types.{
  Arm, AssetId, Disarm, Evacuate, GuardAction, GuardConfig, OwnerAction,
  PriceSource, PricedAsset, Rational, WatchState,
}

// ---------------------------------------------------------- configuration

fn source_tokens(s: PriceSource) -> List<AssetId> {
  when s.quote is {
    Some(q) -> [s.primary.token, q.token]
    None -> [s.primary.token]
  }
}

/// Two sources, sharing no feed: a quorum of one oracle is not a quorum.
fn sources_independent(sources: List<PriceSource>) -> Bool {
  when sources is {
    [a, b] -> {
      let tb = source_tokens(b)
      list.all(source_tokens(a), fn(t) { !list.has(tb, t) })
    }
    _ -> False
  }
}

fn asset_valid(a: PricedAsset) -> Bool {
  and {
    // A native token: the wallet's own ADA pays its minimum-UTxO, so a swap
    // or a payout in ADA would compete with it.
    a.asset.policy != #"",
    a.scale > 0,
    sources_independent(a.sources),
    pricing.is_valid(a.threshold),
  }
}

fn distinct(xs: List<AssetId>) -> Bool {
  when xs is {
    [] -> True
    [x, ..rest] -> !list.has(rest, x) && distinct(rest)
  }
}

/// How old a reading may be at the upper bound of an arm or a swap: the feed
/// age, but never more than one fill window.
pub fn evacuation_feed_age(c: GuardConfig) -> Int {
  if c.fill_window < c.max_feed_age {
    c.fill_window
  } else {
    c.max_feed_age
  }
}

/// The protocol fee on a swap that owes `owed` of the haven coin.
pub fn protocol_fee(c: GuardConfig, owed: Int) -> Int {
  // Rounded up, so splitting a swap into dust cannot dodge the fee.
  pricing.ceil_div(owed * c.fee_bps, pricing.bps_denominator)
}

/// The price Coral pays a haven at: its lower source, but never above $1. A
/// haven is a stablecoin, so a reading above the peg buys the keeper nothing:
/// without the cap, two sources inflating the haven's price could shrink a
/// payout towards zero while the watched coin stays above the owner's floor.
pub fn haven_price(hlo: Rational) -> Rational {
  pricing.min(hlo, Rational(1, 1))
}

/// The lowest floor an owner may set, in bps of the line: 10%. The floor
/// cannot be turned off, so two sources that agree on a price near zero
/// cannot sell a balance for almost nothing.
pub const min_floor_bps = 1000

/// The lowest price at which Coral sells a watched coin: `floor_bps` of its
/// line.
pub fn price_floor(c: GuardConfig, w: PricedAsset) -> Rational {
  Rational(
    w.threshold.num * c.floor_bps,
    w.threshold.den * pricing.bps_denominator,
  )
}

/// The keeper paid the protocol fee in the haven coin, to `fee_to`, in an
/// output tagged with the wallet input (one output cannot pay two wallets'
/// fees in the same transaction).
fn fee_paid(
  self: Transaction,
  c: GuardConfig,
  haven: PricedAsset,
  owed: Int,
  wallet_ref: OutputReference,
) -> Bool {
  let fee = protocol_fee(c, owed)
  fee == 0 || list.any(
    self.outputs,
    fn(o) {
      and {
        o.address.payment_credential == c.fee_to,
        o.datum == InlineDatum(wallet_ref),
        assets.quantity_of(o.value, haven.asset.policy, haven.asset.name) >= fee,
      }
    },
  )
}

/// Neither payee is the wallet itself: a payout there would land back in the
/// wallet (or be stranded at its address without the NFT).
pub fn payees_valid(c: GuardConfig, wallet: Credential) -> Bool {
  c.harbor.payment_credential != wallet && c.fee_to != wallet
}

fn is_key(c: Credential) -> Bool {
  when c is {
    VerificationKey(_) -> True
    Script(_) -> False
  }
}

/// Parameters a guard may be registered with.
pub fn config_valid(c: GuardConfig) -> Bool {
  and {
    !list.is_empty(c.watched),
    !list.is_empty(c.havens),
    list.all(c.watched, asset_valid),
    list.all(c.havens, asset_valid),
    // Each coin appears once: a coin watched twice would get two window
    // allowances, and a coin cannot be its own haven.
    distinct(list.map(list.concat(c.watched, c.havens), fn(a) { a.asset })),
    c.arm_delay >= 0,
    c.max_validity > 0,
    c.max_feed_age > 0,
    c.tolerance_bps >= 0,
    c.tolerance_bps <= pricing.bps_denominator,
    c.fill_bps > 0,
    c.fill_bps <= pricing.bps_denominator,
    c.fill_window > 0,
    c.discount_min_bps >= 0,
    c.discount_min_bps <= c.discount_max_bps,
    c.discount_max_bps < pricing.bps_denominator,
    c.auction_len > 0,
    c.fee_bps >= 0,
    c.fee_bps <= c.discount_min_bps,
    // Separate payees: one output must not count as both the harbor payout
    // and the fee.
    c.fee_to != c.harbor.payment_credential,
    // Both payees are keys. A payout carries the wallet input as its inline
    // datum; a Plutus script expecting its own datum type could never spend it.
    is_key(c.harbor.payment_credential),
    is_key(c.fee_to),
    c.floor_bps >= min_floor_bps,
    c.floor_bps < pricing.bps_denominator,
  }
}

pub const idle: WatchState =
  WatchState { armed_at: 0, window_start: 0, window_base: 0, filled: 0 }

/// The state a guard must be registered with: one idle entry per watched
/// coin. Preallocating keeps the datum's shape fixed: afterwards only its
/// integers grow, by a few bytes, which the wallet's ADA buffer covers (a
/// `Spend` cannot add ADA to cover a larger min-UTxO).
pub fn initial_state_valid(c: GuardConfig, data: Data) -> Bool {
  expect state: List<WatchState> = data
  list.length(state) == list.length(c.watched) && list.all(
    state,
    fn(s) { s == idle },
  )
}

// ---------------------------------------------------------- wallet helpers

/// The wallet input: at the wallet credential, holding the wallet NFT.
pub fn wallet_input(
  self: Transaction,
  wallet: Credential,
  wallet_token_name: AssetName,
) -> Input {
  expect Script(wallet_hash) = wallet
  expect Some(input) = list.find(
    self.inputs,
    fn(i) {
      i.output.address.payment_credential == wallet && assets.has_nft(
        i.output.value,
        wallet_hash,
        wallet_token_name,
      )
    },
  )
  input
}

/// The wallet continuation output (the wallet validator already checks there
/// is exactly one and that it gained no value).
pub fn wallet_output(
  self: Transaction,
  wallet: Credential,
  wallet_token_name: AssetName,
) -> Output {
  expect Script(wallet_hash) = wallet
  expect Some(output) = list.find(
    self.outputs,
    fn(o) {
      o.address.payment_credential == wallet && assets.has_nft(
        o.value,
        wallet_hash,
        wallet_token_name,
      )
    },
  )
  output
}

/// All the value that left the wallet in this transaction.
pub fn outflow(input: Output, output: Output) -> Assets {
  assets.merge(input.value, assets.negate(output.value))
}

/// Exactly `q > 0` of `watched` left the wallet, and nothing else: no other
/// token and not a single lovelace (fees and deposits are the keeper's).
fn only_outflow_is(out: Assets, w: PricedAsset) -> Option<Int> {
  when assets.flatten(out) is {
    [(policy, name, q)] ->
      if policy == w.asset.policy && name == w.asset.name && q > 0 {
        Some(q)
      } else {
        None
      }
    _ -> None
  }
}

// ---------------------------------------------------------- time

/// Finite bounds no further apart than `max_validity`, as `(lower, upper)`.
pub fn bounded_window(self: Transaction, max_validity: Int) -> (Int, Int) {
  expect Finite(lower) = self.validity_range.lower_bound.bound_type
  expect Finite(upper) = self.validity_range.upper_bound.bound_type
  expect upper >= lower && upper - lower <= max_validity
  (lower, upper)
}

// ---------------------------------------------------------- arm lifetime

/// An arm lasts for the arm delay plus two auction lengths: long enough for
/// the discount to reach its maximum and hold there, short enough that an
/// arm left behind after a recovery cannot be used for a later dip. A stale
/// arm can be refreshed, which restarts the delay and the auction.
pub fn arm_expiry(c: GuardConfig, armed_at: Int) -> Int {
  armed_at + c.arm_delay + 2 * c.auction_len
}

// ---------------------------------------------------------- state helpers

/// `next` equals `current` except at index `ix`, where it equals `updated`.
fn only_entry_changed(
  current: List<WatchState>,
  next: List<WatchState>,
  ix: Int,
  updated: WatchState,
) -> Bool {
  when (current, next) is {
    ([], []) -> True
    ([c, ..cs], [n, ..ns]) ->
      if ix == 0 {
        n == updated && cs == ns
      } else {
        c == n && only_entry_changed(cs, ns, ix - 1, updated)
      }
    _ -> False
  }
}

fn state_well_formed(c: GuardConfig, state: List<WatchState>) -> Bool {
  list.length(state) == list.length(c.watched) && list.all(
    state,
    fn(s) {
      and {
        s.armed_at >= 0,
        s.window_start >= 0,
        s.window_base >= 0,
        s.filled >= 0,
      }
    },
  )
}

// ---------------------------------------------------------- the rules

/// The withdraw-0 rule. `own_hash` is Coral's script hash.
pub fn validate(
  config: GuardConfig,
  wallet: Credential,
  wallet_token_name: AssetName,
  own_hash: ScriptHash,
  action: GuardAction,
  self: Transaction,
) -> Bool {
  expect current: List<WatchState> = withdrawal.own_withdrawal_data_in(
    self,
    wallet,
    wallet_token_name,
    own_hash,
  )
  expect next: List<WatchState> = withdrawal.own_withdrawal_data(
    self,
    wallet,
    wallet_token_name,
    own_hash,
  )
  when action is {
    OwnerAction -> and {
        authorization.is_authorized(
          config.owner,
          self.extra_signatories,
          self.withdrawals,
        ),
        state_well_formed(config, next),
      }

    Arm { watch_ix } -> {
      let (lower, upper) = bounded_window(self, config.max_validity)
      expect Some(w) = list.at(config.watched, watch_ix)
      expect Some(s) = list.at(current, watch_ix)
      // Readings no older than one window: an old reading from earlier in a
      // dip cannot start the clock after the coin has recovered.
      let (_lo, hi) = oracle.quorum(
        self,
        w,
        upper,
        evacuation_feed_age(config),
        config.tolerance_bps,
      )
      let input = wallet_input(self, wallet, wallet_token_name)
      let output = wallet_output(self, wallet, wallet_token_name)
      and {
        // Idle, or an arm that has expired (it is refreshed, rate-limit
        // state kept).
        s.armed_at == 0 || lower > arm_expiry(config, s.armed_at),
        // Impaired on both sources: even the higher price is at the line.
        pricing.lte(hi, w.threshold),
        // Arming moves nothing.
        assets.is_zero(outflow(input.output, output)),
        // `upper` is the latest time this transaction could be valid, so the
        // clock can never be started in the past.
        only_entry_changed(
          current,
          next,
          watch_ix,
          WatchState { ..s, armed_at: upper },
        ),
      }
    }

    Disarm { watch_ix } -> {
      let (_lower, upper) = bounded_window(self, config.max_validity)
      expect Some(w) = list.at(config.watched, watch_ix)
      expect Some(s) = list.at(current, watch_ix)
      // Readings made after the arm: an old reading from before the dip
      // cannot stop the clock while the coin is still below its line.
      let (lo, _hi) = oracle.quorum_since(
        self,
        w,
        upper,
        config.max_feed_age,
        config.tolerance_bps,
        s.armed_at,
      )
      let input = wallet_input(self, wallet, wallet_token_name)
      let output = wallet_output(self, wallet, wallet_token_name)
      and {
        s.armed_at > 0,
        // Healthy on both sources: even the lower price is above the line.
        !pricing.lte(lo, w.threshold),
        assets.is_zero(outflow(input.output, output)),
        only_entry_changed(
          current,
          next,
          watch_ix,
          WatchState { ..s, armed_at: 0 },
        ),
      }
    }

    Evacuate { watch_ix, haven_ix, harbor_out_ix } -> {
      let (lower, upper) = bounded_window(self, config.max_validity)
      expect Some(w) = list.at(config.watched, watch_ix)
      expect Some(h) = list.at(config.havens, haven_ix)
      expect Some(s) = list.at(current, watch_ix)
      expect s.armed_at > 0
      let auction_start = s.armed_at + config.arm_delay
      // `lower` is the earliest time it could be valid: the delay has passed.
      expect lower >= auction_start
      // `upper` is the latest: the arm has not expired.
      expect upper <= arm_expiry(config, s.armed_at)
      // The impaired coin's price must come from readings made after the arm
      // and no older than one window: the reading that armed cannot also
      // sell, and one reading sells at most one window's allowance.
      let (wlo, whi) = oracle.quorum_since(
        self,
        w,
        upper,
        evacuation_feed_age(config),
        config.tolerance_bps,
        s.armed_at,
      )
      // The haven's readings are held to one window too: the owner is paid
      // in it at that price.
      let (hlo, _hhi) = oracle.quorum(
        self,
        h,
        upper,
        evacuation_feed_age(config),
        config.tolerance_bps,
      )
      let input = wallet_input(self, wallet, wallet_token_name)
      let output = wallet_output(self, wallet, wallet_token_name)
      expect Some(q) = only_outflow_is(outflow(input.output, output), w)
      // Rate limit against the balance at the start of the window.
      let balance = assets.quantity_of(
        input.output.value,
        w.asset.policy,
        w.asset.name,
      )
      // A window opens at `upper`, the latest time this transaction could
      // land, and the next one only once `lower` is a full window later: two
      // windows are always at least `fill_window` apart in real time.
      let new_window = lower >= s.window_start + config.fill_window
      let start = if new_window {
        upper
      } else {
        s.window_start
      }
      let base = if new_window {
        balance
      } else {
        s.window_base
      }
      let filled = if new_window {
        q
      } else {
        s.filled + q
      }
      // Dutch auction, priced conservatively: the impaired coin at the higher
      // source price, the haven coin at the lower one, capped at $1.
      let discount = pricing.discount_bps(
        lower - auction_start,
        config.auction_len,
        config.discount_min_bps,
        config.discount_max_bps,
      )
      let owed = pricing.required_payout(
        q,
        whi,
        w.scale,
        haven_price(hlo),
        h.scale,
        discount,
      )
      expect Some(harbor_out) = list.at(self.outputs, harbor_out_ix)
      and {
        // Still impaired, but not below the owner's floor on either source,
        // and the haven is healthy.
        pricing.lte(whi, w.threshold),
        pricing.lte(price_floor(config, w), wlo),
        pricing.lte(h.threshold, hlo),
        filled * pricing.bps_denominator <= base * config.fill_bps,
        harbor_out.address == config.harbor,
        // Tagged with the wallet input, so one payout cannot satisfy two
        // evacuations in the same transaction.
        harbor_out.datum == InlineDatum(input.output_reference),
        assets.quantity_of(harbor_out.value, h.asset.policy, h.asset.name) >= owed,
        owed > 0,
        fee_paid(self, config, h, owed, input.output_reference),
        only_entry_changed(
          current,
          next,
          watch_ix,
          WatchState {
            armed_at: s.armed_at,
            window_start: start,
            window_base: base,
            filled,
          },
        ),
      }
    }
  }
}

/// Coral may leave a wallet only together with the wallet: when it is
/// unregistered, the wallet NFT must be burned in the same transaction
/// (`Close`). Removing Coral from a live wallet would leave the open-keeper
/// member key passing the wallet's signature floor on its own. There is no
/// re-registration escape: a legacy registration certificate runs no script,
/// so "unregister and re-register" could still drop Coral from `spenders`.
pub fn unregister_allowed(
  self: Transaction,
  wallet: Credential,
  wallet_token_name: AssetName,
  own_hash: ScriptHash,
) -> Bool {
  expect Script(wallet_hash) = wallet
  and {
    withdrawal.own_withdrawal_removed(self, wallet, wallet_token_name, own_hash),
    assets.quantity_of(self.mint, wallet_hash, wallet_token_name) == -1,
  }
}

/// Exposed for tests and off-chain parity checks.
pub fn payout_for(
  quantity: Int,
  impaired_price: Rational,
  w: PricedAsset,
  haven_price: Rational,
  h: PricedAsset,
  discount: Int,
) -> Int {
  pricing.required_payout(
    quantity,
    impaired_price,
    w.scale,
    haven_price,
    h.scale,
    discount,
  )
}
