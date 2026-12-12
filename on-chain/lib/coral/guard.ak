//// The `coral_guard` rules, as plain functions so tests can drive them
//// directly. The validator in `validators/coral_guard.ak` is a thin wrapper.
////
//// Coral is a delegated spender of a ContractsLibrary smart wallet: the
//// wallet runs it (withdraw-0) on each `Spend`, alongside the base M-of-N
//// signature floor, and keeps Coral's state in its datum under Coral's hash.

use aiken/collection/list
use aiken/crypto.{ScriptHash}
use aiken/interval.{Finite}
use cardano/address.{Credential, Script}
use cardano/assets.{AssetName, Assets}
use cardano/transaction.{InlineDatum, Input, Output, Transaction}
use contracts_library/authorization
use contracts_library/smart_wallet/withdrawal
use coral/oracle
use coral/pricing
use coral/types.{
  Arm, Disarm, Evacuate, GuardAction, GuardConfig, OwnerAction, PricedAsset,
  Rational, WatchState,
}

// ---------------------------------------------------------- configuration

fn asset_valid(a: PricedAsset) -> Bool {
  and {
    a.scale > 0,
    list.length(a.sources) == 2,
    pricing.is_valid(a.threshold),
  }
}

/// Parameters a guard may be registered with.
pub fn config_valid(c: GuardConfig) -> Bool {
  and {
    !list.is_empty(c.watched),
    !list.is_empty(c.havens),
    list.all(c.watched, asset_valid),
    list.all(c.havens, asset_valid),
    // A coin cannot be its own haven.
    list.all(
      c.watched,
      fn(w) { list.all(c.havens, fn(h) { h.asset != w.asset }) },
    ),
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
  }
}

pub const idle: WatchState =
  WatchState { armed_at: 0, window_start: 0, window_base: 0, filled: 0 }

/// The state a guard must be registered with: one idle entry per watched
/// coin. It is preallocated so the wallet datum never grows afterwards (a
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
      let (_lower, upper) = bounded_window(self, config.max_validity)
      expect Some(w) = list.at(config.watched, watch_ix)
      expect Some(s) = list.at(current, watch_ix)
      let (_lo, hi) = oracle.quorum(
        self,
        w,
        upper,
        config.max_feed_age,
        config.tolerance_bps,
      )
      let input = wallet_input(self, wallet, wallet_token_name)
      let output = wallet_output(self, wallet, wallet_token_name)
      and {
        s.armed_at == 0,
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
      let (lo, _hi) = oracle.quorum(
        self,
        w,
        upper,
        config.max_feed_age,
        config.tolerance_bps,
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
      let (_wlo, whi) = oracle.quorum(
        self,
        w,
        upper,
        config.max_feed_age,
        config.tolerance_bps,
      )
      let (hlo, _hhi) = oracle.quorum(
        self,
        h,
        upper,
        config.max_feed_age,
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
      let new_window = lower >= s.window_start + config.fill_window
      let start = if new_window {
        lower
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
      // source price, the haven coin at the lower one.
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
        hlo,
        h.scale,
        discount,
      )
      expect Some(harbor_out) = list.at(self.outputs, harbor_out_ix)
      and {
        // Still impaired, and the haven is healthy.
        pricing.lte(whi, w.threshold),
        pricing.lte(h.threshold, hlo),
        filled * pricing.bps_denominator <= base * config.fill_bps,
        harbor_out.address.payment_credential == config.harbor,
        // Tagged with the wallet input, so one payout cannot satisfy two
        // evacuations in the same transaction.
        harbor_out.datum == InlineDatum(input.output_reference),
        assets.quantity_of(harbor_out.value, h.asset.policy, h.asset.name) >= owed,
        owed > 0,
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
