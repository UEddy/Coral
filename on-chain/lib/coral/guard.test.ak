//// Adversarial tests for `coral/guard`. Each `fail`/negative test is named
//// after the threat-model row it covers in `spec/coral.md`.

use aiken/builtin
use aiken/cbor
use aiken/collection/list
use aiken/fuzz
use aiken/interval
use cardano/address.{
  Script, VerificationKey, from_script, from_verification_key,
  with_delegation_key,
}
use cardano/assets.{Assets}
use cardano/certificate.{RegisterCredential, UnregisterCredential}
use cardano/transaction.{
  InlineDatum, Input, NoDatum, Output, OutputReference, Transaction, placeholder,
}
use contracts_library/smart_wallet/types.{WalletDatum} as wallet_types
use coral/guard
use coral/oracle.{OrcfaxDatum, OrcfaxRational, OrcfaxStatement}
use coral/pricing
use coral/types.{
  Arm, AssetId, Charli3, Disarm, Evacuate, Feed, GuardAction, GuardConfig,
  Orcfax, OwnerAction, PriceSource, PricedAsset, Rational, WatchState,
}

// ------------------------------------------------------------------ fixture

const own_hash = #"c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0"

const wallet_policy =
  #"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"

const wallet_token = "coral-wallet"

const owner_key = #"0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a"

const open_keeper_key =
  #"0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e"

const harbor_key = #"0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b"

const fee_key = #"0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d"

const keeper_key = #"0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f"

const usda_policy = #"11111111111111111111111111111111111111111111111111111111"

const djed_policy = #"12121212121212121212121212121212121212121212121212121212"

const usdm_policy = #"22222222222222222222222222222222222222222222222222222222"

const feed_policy = #"f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0"

const tx_id =
  #"0000000000000000000000000000000000000000000000000000000000000000"

const other_tx_id =
  #"9999999999999999999999999999999999999999999999999999999999999999"

/// "Now" for all scenarios: a time in 2027, in ms.
const now = 1_800_000_000_000

const minute = 60_000

const hour = 3_600_000

const usda = AssetId { policy: usda_policy, name: "USDA" }

const djed = AssetId { policy: djed_policy, name: "DJED" }

const usdm = AssetId { policy: usdm_policy, name: "USDM" }

fn feed(name: ByteArray, layout) -> Feed {
  Feed { token: AssetId { policy: feed_policy, name }, layout }
}

fn sources(prefix: ByteArray, feed_id: ByteArray) -> List<PriceSource> {
  [
    PriceSource {
      primary: feed(
        builtin.append_bytearray(prefix, "-A"),
        Charli3 { entry: 0 },
      ),
      quote: None,
    },
    PriceSource {
      primary: feed(builtin.append_bytearray(prefix, "-B"), Orcfax { feed_id }),
      quote: None,
    },
  ]
}

fn watched(asset: AssetId, prefix: ByteArray, feed_id: ByteArray) -> PricedAsset {
  PricedAsset {
    asset,
    scale: 1_000_000,
    sources: sources(prefix, feed_id),
    threshold: Rational(97, 100),
  }
}

const config =
  GuardConfig {
    owner: VerificationKey(owner_key),
    harbor: from_verification_key(harbor_key),
    watched: [
      watched(usda, "USDA", "CER/USDA-USD/3"),
      watched(djed, "DJED", "CER/DJED-USD/3"),
    ],
    havens: [
      PricedAsset {
        asset: usdm,
        scale: 1_000_000,
        sources: sources("USDM", "CER/USDM-USD/3"),
        threshold: Rational(99, 100),
      },
    ],
    arm_delay: 10 * minute,
    max_validity: 5 * minute,
    max_feed_age: hour,
    tolerance_bps: 200,
    fill_bps: 2_500,
    fill_window: hour,
    discount_min_bps: 50,
    discount_max_bps: 500,
    auction_len: hour,
    fee_bps: 0,
    fee_to: VerificationKey(fee_key),
    floor_bps: 1_000,
  }

// Prices are in thousandths of a USD.

fn charli3_datum(price_milli: Int, created: Int, expiry: Int) -> Data {
  builtin.constr_data(
    0,
    [
      builtin.constr_data(
        2,
        [
          builtin.map_data(
            [
              Pair(builtin.i_data(0), builtin.i_data(price_milli)),
              Pair(builtin.i_data(1), builtin.i_data(created)),
              Pair(builtin.i_data(2), builtin.i_data(expiry)),
              Pair(builtin.i_data(3), builtin.i_data(3)),
            ],
          ),
        ],
      ),
    ],
  )
}

fn orcfax_datum(feed_id: ByteArray, price_milli: Int, created: Int) -> Data {
  let d: Data = OrcfaxDatum {
    statement: OrcfaxStatement {
      feed_id,
      created_at: created,
      body: OrcfaxRational { num: price_milli, denom: 1000 },
    },
    context: builtin.constr_data(0, []),
  }
  d
}

fn feed_input(name: ByteArray, ix: Int, datum: Data) -> Input {
  Input {
    output_reference: OutputReference {
      transaction_id: other_tx_id,
      output_index: ix,
    },
    output: Output {
      address: from_verification_key(
        #"aa00aa00aa00aa00aa00aa00aa00aa00aa00aa00aa00aa00aa00aa00",
      ),
      value: assets.merge(
        assets.from_lovelace(2_000_000),
        assets.from_asset(feed_policy, name, 1),
      ),
      datum: InlineDatum(datum),
      reference_script: None,
    },
  }
}

/// Both sources of a coin, at the given prices (milli-USD), created 1 minute
/// before `now`.
fn feeds_for(
  prefix: ByteArray,
  feed_id: ByteArray,
  a: Int,
  b: Int,
  ix: Int,
) -> List<Input> {
  [
    feed_input(
      builtin.append_bytearray(prefix, "-A"),
      ix,
      charli3_datum(a, now - minute, now + hour),
    ),
    feed_input(
      builtin.append_bytearray(prefix, "-B"),
      ix + 1,
      orcfax_datum(feed_id, b, now - minute),
    ),
  ]
}

fn usda_feeds(a: Int, b: Int) -> List<Input> {
  feeds_for("USDA", "CER/USDA-USD/3", a, b, 0)
}

fn usdm_feeds(a: Int, b: Int) -> List<Input> {
  feeds_for("USDM", "CER/USDM-USD/3", a, b, 10)
}

fn djed_feeds(a: Int, b: Int) -> List<Input> {
  feeds_for("DJED", "CER/DJED-USD/3", a, b, 20)
}

const idle = guard.idle

fn armed(at: Int) -> WatchState {
  WatchState { ..idle, armed_at: at }
}

fn state_data(s: List<WatchState>) -> Data {
  let d: Data = s
  d
}

fn nft() -> Assets {
  assets.from_asset(wallet_policy, wallet_token, 1)
}

const wallet_ref = OutputReference { transaction_id: tx_id, output_index: 0 }

fn wallet_out(value: Assets, state: List<WatchState>) -> Output {
  Output {
    address: from_script(wallet_policy),
    value: assets.merge(value, nft()),
    datum: InlineDatum(
      WalletDatum {
        spenders: [Pair(own_hash, state_data(state))],
        depositors: [],
      },
    ),
    reference_script: None,
  }
}

/// 1000 USDA, 400 DJED and 5 ADA in the wallet.
fn holdings() -> Assets {
  assets.from_lovelace(5_000_000)
    |> assets.add(usda_policy, "USDA", 1_000_000_000)
    |> assets.add(djed_policy, "DJED", 400_000_000)
}

fn keeper_input() -> Input {
  Input {
    output_reference: OutputReference {
      transaction_id: other_tx_id,
      output_index: 99,
    },
    output: Output {
      address: from_verification_key(keeper_key),
      value: assets.from_lovelace(50_000_000)
        |> assets.add(usdm_policy, "USDM", 10_000_000_000),
      datum: NoDatum,
      reference_script: None,
    },
  }
}

fn harbor_out(usdm_amount: Int) -> Output {
  Output {
    address: from_verification_key(harbor_key),
    value: assets.from_lovelace(1_500_000)
      |> assets.add(usdm_policy, "USDM", usdm_amount),
    datum: InlineDatum(wallet_ref),
    reference_script: None,
  }
}

/// A transaction moving the wallet from `before` (holdings) to
/// `after_value`, with Coral's state going `current` -> `next`.
fn tx(
  after_value: Assets,
  current: List<WatchState>,
  next: List<WatchState>,
  extra_outputs: List<Output>,
  refs: List<Input>,
  lower: Int,
  upper: Int,
) -> Transaction {
  Transaction {
    ..placeholder,
    inputs: [
      Input {
        output_reference: wallet_ref,
        output: wallet_out(holdings(), current),
      },
      keeper_input(),
    ],
    outputs: list.concat([wallet_out(after_value, next)], extra_outputs),
    reference_inputs: refs,
    validity_range: interval.between(lower, upper),
    extra_signatories: [open_keeper_key],
  }
}

fn run(action: GuardAction, t: Transaction) -> Bool {
  guard.validate(
    config,
    Script(wallet_policy),
    wallet_token,
    own_hash,
    action,
    t,
  )
}

// ================================================================== Arm

fn arm_tx(a: Int, b: Int, next0: WatchState) -> Transaction {
  tx(
    holdings(),
    [idle, idle],
    [next0, idle],
    [],
    usda_feeds(a, b),
    now - minute,
    now + minute,
  )
}

test arm_when_both_sources_impaired() {
  run(Arm(0), arm_tx(950, 955, armed(now + minute)))
}

test arm_at_exact_threshold() {
  run(Arm(0), arm_tx(970, 970, armed(now + minute)))
}

test arm_rejects_one_source_above_line() fail {
  // 0.965 vs 0.975: they agree within 2%, but one is above the 0.97 line.
  run(Arm(0), arm_tx(965, 975, armed(now + minute)))
}

test arm_rejects_disagreeing_sources() fail {
  // A forged or broken source (0.50) cannot arm alone.
  run(Arm(0), arm_tx(500, 960, armed(now + minute)))
}

test arm_rejects_stale_source_a() fail {
  let refs = [
    feed_input("USDA-A", 0, charli3_datum(950, now - 2 * hour, now + hour)),
    feed_input("USDA-B", 1, orcfax_datum("CER/USDA-USD/3", 950, now - minute)),
  ]
  run(
    Arm(0),
    tx(
      holdings(),
      [idle, idle],
      [armed(now + minute), idle],
      [],
      refs,
      now - minute,
      now + minute,
    ),
  )
}

test arm_rejects_stale_source_b() fail {
  let refs = [
    feed_input("USDA-A", 0, charli3_datum(950, now - minute, now + hour)),
    feed_input("USDA-B", 1, orcfax_datum("CER/USDA-USD/3", 950, now - 2 * hour)),
  ]
  run(
    Arm(0),
    tx(
      holdings(),
      [idle, idle],
      [armed(now + minute), idle],
      [],
      refs,
      now - minute,
      now + minute,
    ),
  )
}

test arm_rejects_expired_charli3_feed() fail {
  let refs = [
    feed_input("USDA-A", 0, charli3_datum(950, now - minute, now)),
    feed_input("USDA-B", 1, orcfax_datum("CER/USDA-USD/3", 950, now - minute)),
  ]
  run(
    Arm(0),
    tx(
      holdings(),
      [idle, idle],
      [armed(now + minute), idle],
      [],
      refs,
      now - minute,
      now + minute,
    ),
  )
}

test arm_rejects_feed_from_the_future() fail {
  let refs = [
    feed_input("USDA-A", 0, charli3_datum(950, now + 2 * minute, now + hour)),
    feed_input("USDA-B", 1, orcfax_datum("CER/USDA-USD/3", 950, now - minute)),
  ]
  run(
    Arm(0),
    tx(
      holdings(),
      [idle, idle],
      [armed(now + minute), idle],
      [],
      refs,
      now - minute,
      now + minute,
    ),
  )
}

test arm_rejects_missing_source() fail {
  let refs = [
    feed_input("USDA-A", 0, charli3_datum(950, now - minute, now + hour)),
  ]
  run(
    Arm(0),
    tx(
      holdings(),
      [idle, idle],
      [armed(now + minute), idle],
      [],
      refs,
      now - minute,
      now + minute,
    ),
  )
}

test arm_rejects_unauthenticated_feed() fail {
  // Right datum, wrong token: anyone can create such a UTxO.
  let fake = Input {
    output_reference: OutputReference {
      transaction_id: other_tx_id,
      output_index: 7,
    },
    output: Output {
      address: from_verification_key(keeper_key),
      value: assets.from_asset(
        #"dead00000000000000000000000000000000000000000000000000ff",
        "USDA-B",
        1,
      ),
      datum: InlineDatum(orcfax_datum("CER/USDA-USD/3", 950, now - minute)),
      reference_script: None,
    },
  }
  let refs = [
    feed_input("USDA-A", 0, charli3_datum(950, now - minute, now + hour)),
    fake,
  ]
  run(
    Arm(0),
    tx(
      holdings(),
      [idle, idle],
      [armed(now + minute), idle],
      [],
      refs,
      now - minute,
      now + minute,
    ),
  )
}

test arm_rejects_wrong_orcfax_feed_id() fail {
  let refs = [
    feed_input("USDA-A", 0, charli3_datum(950, now - minute, now + hour)),
    feed_input("USDA-B", 1, orcfax_datum("CER/ADA-USD/3", 950, now - minute)),
  ]
  run(
    Arm(0),
    tx(
      holdings(),
      [idle, idle],
      [armed(now + minute), idle],
      [],
      refs,
      now - minute,
      now + minute,
    ),
  )
}

test arm_rejects_when_already_armed() {
  !run(
    Arm(0),
    tx(
      holdings(),
      [armed(now - hour), idle],
      [armed(now + minute), idle],
      [],
      usda_feeds(950, 950),
      now - minute,
      now + minute,
    ),
  )
}

test arm_rejects_backdated_clock() {
  // Recording the lower bound would let a keeper skip part of the delay.
  !run(Arm(0), arm_tx(950, 950, armed(now - minute)))
}

test arm_rejects_far_future_clock() {
  // Recording a later time than the upper bound is also refused.
  !run(Arm(0), arm_tx(950, 950, armed(now + hour)))
}

test arm_rejects_wide_validity_window() fail {
  // A 2-hour window would let an armer push the clock far into the future.
  run(
    Arm(0),
    tx(
      holdings(),
      [idle, idle],
      [armed(now + 2 * hour), idle],
      [],
      usda_feeds(950, 950),
      now - minute,
      now + 2 * hour,
    ),
  )
}

test arm_rejects_any_outflow() {
  let after = assets.add(holdings(), "", "", -1)
  !run(
    Arm(0),
    tx(
      after,
      [idle, idle],
      [armed(now + minute), idle],
      [],
      usda_feeds(950, 950),
      now - minute,
      now + minute,
    ),
  )
}

test arm_rejects_touching_another_coin_state() {
  !run(
    Arm(0),
    tx(
      holdings(),
      [idle, idle],
      [armed(now + minute), armed(now + minute)],
      [],
      usda_feeds(950, 950),
      now - minute,
      now + minute,
    ),
  )
}

test arm_second_coin_independently() {
  run(
    Arm(1),
    tx(
      holdings(),
      [idle, idle],
      [idle, armed(now + minute)],
      [],
      djed_feeds(900, 905),
      now - minute,
      now + minute,
    ),
  )
}

// ================================================================== Disarm

fn disarm_tx(
  a: Int,
  b: Int,
  current0: WatchState,
  next0: WatchState,
) -> Transaction {
  tx(
    holdings(),
    [current0, idle],
    [next0, idle],
    [],
    usda_feeds(a, b),
    now - minute,
    now + minute,
  )
}

test disarm_when_both_sources_recover() {
  run(Disarm(0), disarm_tx(998, 1001, armed(now - hour), idle))
}

test disarm_rejects_while_impaired() {
  !run(Disarm(0), disarm_tx(950, 950, armed(now - hour), idle))
}

test disarm_rejects_single_source_recovery() {
  // One source back above the line is not enough to stop the clock.
  !run(Disarm(0), disarm_tx(965, 975, armed(now - hour), idle))
}

/// Feeds for USDA whose readings were both made at `t`.
fn usda_feeds_at(a: Int, b: Int, t: Int) -> List<Input> {
  [
    feed_input("USDA-A", 0, charli3_datum(a, t, t + 2 * hour)),
    feed_input("USDA-B", 1, orcfax_datum("CER/USDA-USD/3", b, t)),
  ]
}

fn run_under(c: GuardConfig, action: GuardAction, t: Transaction) -> Bool {
  guard.validate(c, Script(wallet_policy), wallet_token, own_hash, action, t)
}

test disarm_rejects_readings_made_before_the_arm() fail {
  // Healthy readings from before the dip (made 20 minutes ago) cannot stop a
  // clock that was started 10 minutes ago: a griefer could otherwise reset
  // the arm delay and the auction with any old reading above the line.
  run(
    Disarm(0),
    tx(
      holdings(),
      [armed(now - 10 * minute), idle],
      [idle, idle],
      [],
      usda_feeds_at(998, 1001, now - 20 * minute),
      now - minute,
      now + minute,
    ),
  )
}

test disarm_accepts_readings_made_after_the_arm() {
  run(
    Disarm(0),
    tx(
      holdings(),
      [armed(now - 10 * minute), idle],
      [idle, idle],
      [],
      usda_feeds_at(998, 1001, now - 5 * minute),
      now - minute,
      now + minute,
    ),
  )
}

test arm_rejects_a_reading_older_than_one_window() fail {
  // With 10-minute windows, a reading below the line made 20 minutes ago
  // (and not yet past the 1-hour feed age) cannot start the clock.
  run_under(
    GuardConfig { ..config, fill_window: 10 * minute },
    Arm(0),
    tx(
      holdings(),
      [idle, idle],
      [armed(now + minute), idle],
      [],
      usda_feeds_at(950, 955, now - 20 * minute),
      now - minute,
      now + minute,
    ),
  )
}

test arm_accepts_a_reading_inside_one_window() {
  run_under(
    GuardConfig { ..config, fill_window: 10 * minute },
    Arm(0),
    tx(
      holdings(),
      [idle, idle],
      [armed(now + minute), idle],
      [],
      usda_feeds_at(950, 955, now - 5 * minute),
      now - minute,
      now + minute,
    ),
  )
}

test disarm_rejects_when_not_armed() {
  !run(Disarm(0), disarm_tx(1000, 1000, idle, idle))
}

// ================================================================== Evacuate

/// Armed long enough ago that the auction has just started at `now`.
const arm_time = now - 10 * minute

/// 100 USDA at 0.95 (higher source), USDM at 1.000 (lower source), 0.5%
/// discount at auction start: owed = 100 * 0.95 * 0.995 = 94.525 USDM.
const owed_at_start = 94_525_000

fn evac_after(q: Int) -> Assets {
  assets.add(holdings(), usda_policy, "USDA", -q)
}

fn evac_next(q: Int, start: Int, base: Int) -> List<WatchState> {
  [
    WatchState {
      armed_at: arm_time,
      window_start: start,
      window_base: base,
      filled: q,
    },
    idle,
  ]
}

fn evac_tx(
  q: Int,
  paid: Int,
  usda_a: Int,
  usda_b: Int,
  usdm_a: Int,
  usdm_b: Int,
) -> Transaction {
  tx(
    evac_after(q),
    [armed(arm_time), idle],
    // A new window opens at `upper`.
    evac_next(q, now + minute, 1_000_000_000),
    [harbor_out(paid)],
    list.concat(usda_feeds(usda_a, usda_b), usdm_feeds(usdm_a, usdm_b)),
    now,
    now + minute,
  )
}

fn evac(t: Transaction) -> Bool {
  run(Evacuate { watch_ix: 0, haven_ix: 0, harbor_out_ix: 1 }, t)
}

test evacuate_pays_harbor_at_auction_start() {
  evac(evac_tx(100_000_000, owed_at_start, 940, 950, 1000, 1002))
}

test evacuate_rejects_underpaying_by_one_unit() {
  !evac(evac_tx(100_000_000, owed_at_start - 1, 940, 950, 1000, 1002))
}

test evacuate_prices_conservatively() {
  // Paying at the lower USDA price (0.94) would underpay the owner.
  let at_low_price = 93_530_000
  !evac(evac_tx(100_000_000, at_low_price, 940, 950, 1000, 1002))
}

test evacuate_discount_rises_with_time() {
  // Half-way through the auction the discount is 2.75%: 100*0.95*0.9725.
  let later = now + 30 * minute
  let t = Transaction {
    ..evac_tx(100_000_000, 92_387_500, 940, 950, 1000, 1002),
    validity_range: interval.between(later, later + minute),
    reference_inputs: list.concat(
      feeds_for("USDA", "CER/USDA-USD/3", 940, 950, 0)
        |> list.map(fn(i) { i }),
      usdm_feeds(1000, 1002),
    ),
  }
  // Feeds were created at now - 1 min, still fresh 31 min later.
  run(
    Evacuate { watch_ix: 0, haven_ix: 0, harbor_out_ix: 1 },
    Transaction {
      ..t,
      outputs: [
        wallet_out(
          evac_after(100_000_000),
          evac_next(100_000_000, later + minute, 1_000_000_000),
        ),
        harbor_out(92_387_500),
      ],
    },
  )
}

test evacuate_rejects_claiming_a_later_discount() {
  // At `now` the discount is 0.5%; paying the 2.75% amount is refused.
  !evac(evac_tx(100_000_000, 92_387_500, 940, 950, 1000, 1002))
}

test evacuate_rejects_before_arm_delay() fail {
  let t = tx(
    evac_after(100_000_000),
    [armed(now - 5 * minute), idle],
    [
      WatchState {
        armed_at: now - 5 * minute,
        window_start: now,
        window_base: 1_000_000_000,
        filled: 100_000_000,
      },
      idle,
    ],
    [harbor_out(owed_at_start)],
    list.concat(usda_feeds(940, 950), usdm_feeds(1000, 1002)),
    now,
    now + minute,
  )
  evac(t)
}

test evacuate_rejects_when_not_armed() fail {
  let t = tx(
    evac_after(100_000_000),
    [idle, idle],
    evac_next(100_000_000, now, 1_000_000_000),
    [harbor_out(owed_at_start)],
    list.concat(usda_feeds(940, 950), usdm_feeds(1000, 1002)),
    now,
    now + minute,
  )
  evac(t)
}

test evacuate_rejects_after_recovery() {
  // Armed, but the coin is back above the line: no fire sale.
  !evac(evac_tx(100_000_000, 99_500_000, 990, 995, 1000, 1002))
}

test evacuate_rejects_impaired_haven() {
  !evac(evac_tx(100_000_000, owed_at_start * 2, 940, 950, 960, 965))
}

test evacuate_rejects_stale_haven_feed() fail {
  let refs = list.concat(
    usda_feeds(940, 950),
    [
      feed_input("USDM-A", 10, charli3_datum(1000, now - 2 * hour, now + hour)),
      feed_input(
        "USDM-B",
        11,
        orcfax_datum("CER/USDM-USD/3", 1000, now - minute),
      ),
    ],
  )
  evac(
    Transaction {
      ..evac_tx(100_000_000, owed_at_start, 940, 950, 1000, 1002),
      reference_inputs: refs,
    },
  )
}

test evacuate_rejects_wrong_harbor() {
  let thief = Output {
    ..harbor_out(owed_at_start),
    address: from_verification_key(keeper_key),
  }
  !evac(
    Transaction {
      ..evac_tx(100_000_000, owed_at_start, 940, 950, 1000, 1002),
      outputs: [
        wallet_out(
          evac_after(100_000_000),
          evac_next(100_000_000, now, 1_000_000_000),
        ),
        thief,
      ],
    },
  )
}

// Threat: the keeper pays the owner's key but picks its own stake credential,
// so the payout's ADA is delegated where the keeper likes.
test evacuate_rejects_a_harbor_with_another_stake_credential() {
  let restaked = Output {
    ..harbor_out(owed_at_start),
    address: from_verification_key(harbor_key)
      |> with_delegation_key(keeper_key),
  }
  !evac(
    Transaction {
      ..evac_tx(100_000_000, owed_at_start, 940, 950, 1000, 1002),
      outputs: [
        wallet_out(
          evac_after(100_000_000),
          evac_next(100_000_000, now, 1_000_000_000),
        ),
        restaked,
      ],
    },
  )
}

test evacuate_rejects_untagged_harbor_payment() {
  let untagged = Output { ..harbor_out(owed_at_start), datum: NoDatum }
  !evac(
    Transaction {
      ..evac_tx(100_000_000, owed_at_start, 940, 950, 1000, 1002),
      outputs: [
        wallet_out(
          evac_after(100_000_000),
          evac_next(100_000_000, now, 1_000_000_000),
        ),
        untagged,
      ],
    },
  )
}

test evacuate_rejects_payment_tagged_for_another_wallet() {
  // Double satisfaction: one payout tagged for a different wallet input.
  let other = Output {
    ..harbor_out(owed_at_start),
    datum: InlineDatum(
      OutputReference { transaction_id: tx_id, output_index: 1 },
    ),
  }
  !evac(
    Transaction {
      ..evac_tx(100_000_000, owed_at_start, 940, 950, 1000, 1002),
      outputs: [
        wallet_out(
          evac_after(100_000_000),
          evac_next(100_000_000, now, 1_000_000_000),
        ),
        other,
      ],
    },
  )
}

test evacuate_rejects_payment_in_the_impaired_coin() {
  let junk = Output {
    ..harbor_out(0),
    value: assets.from_lovelace(1_500_000)
      |> assets.add(usda_policy, "USDA", 100_000_000),
  }
  !evac(
    Transaction {
      ..evac_tx(100_000_000, owed_at_start, 940, 950, 1000, 1002),
      outputs: [
        wallet_out(
          evac_after(100_000_000),
          evac_next(100_000_000, now, 1_000_000_000),
        ),
        junk,
      ],
    },
  )
}

test evacuate_rejects_a_second_coin_leaking() fail {
  let after = evac_after(100_000_000) |> assets.add(djed_policy, "DJED", -1)
  evac(
    Transaction {
      ..evac_tx(100_000_000, owed_at_start, 940, 950, 1000, 1002),
      outputs: [
        wallet_out(after, evac_next(100_000_000, now, 1_000_000_000)),
        harbor_out(owed_at_start),
      ],
    },
  )
}

test evacuate_rejects_draining_lovelace() fail {
  // Fees, deposits and donations must come from the keeper, never the wallet.
  let after = evac_after(100_000_000) |> assets.add("", "", -200_000)
  evac(
    Transaction {
      ..evac_tx(100_000_000, owed_at_start, 940, 950, 1000, 1002),
      outputs: [
        wallet_out(after, evac_next(100_000_000, now, 1_000_000_000)),
        harbor_out(owed_at_start),
      ],
    },
  )
}

test evacuate_rejects_moving_the_haven_coin_out() fail {
  // Evacuating a coin the config does not watch (the haven itself).
  run(
    Evacuate { watch_ix: 0, haven_ix: 0, harbor_out_ix: 1 },
    Transaction {
      ..evac_tx(100_000_000, owed_at_start, 940, 950, 1000, 1002),
      outputs: [
        wallet_out(
          holdings() |> assets.add(usdm_policy, "USDM", 0),
          evac_next(100_000_000, now, 1_000_000_000),
        ),
        harbor_out(owed_at_start),
      ],
    },
  )
}

test evacuate_up_to_the_rate_limit() {
  // 25% of the 1000 USDA window base = 250 USDA.
  let owed = pricing.required_payout(
    250_000_000,
    Rational(950, 1000),
    1_000_000,
    Rational(1000, 1000),
    1_000_000,
    50,
  )
  evac(
    Transaction {
      ..evac_tx(250_000_000, owed, 940, 950, 1000, 1002),
      outputs: [
        wallet_out(
          evac_after(250_000_000),
          evac_next(250_000_000, now + minute, 1_000_000_000),
        ),
        harbor_out(owed),
      ],
    },
  )
}

test evacuate_rejects_exceeding_the_rate_limit() {
  let q = 250_000_001
  let owed = pricing.required_payout(
    q,
    Rational(950, 1000),
    1_000_000,
    Rational(1000, 1000),
    1_000_000,
    50,
  )
  !evac(
    Transaction {
      ..evac_tx(q, owed, 940, 950, 1000, 1002),
      outputs: [
        wallet_out(evac_after(q), evac_next(q, now + minute, 1_000_000_000)),
        harbor_out(owed),
      ],
    },
  )
}

test evacuate_rejects_exceeding_the_limit_across_fills() {
  // 200 already filled in this window; another 100 would make 300 > 250.
  let current = [
    WatchState {
      armed_at: arm_time,
      window_start: now - minute,
      window_base: 1_000_000_000,
      filled: 200_000_000,
    },
    idle,
  ]
  let next = [
    WatchState {
      armed_at: arm_time,
      window_start: now - minute,
      window_base: 1_000_000_000,
      filled: 300_000_000,
    },
    idle,
  ]
  !evac(
    Transaction {
      ..evac_tx(100_000_000, owed_at_start, 940, 950, 1000, 1002),
      inputs: [
        Input {
          output_reference: wallet_ref,
          output: wallet_out(holdings(), current),
        },
        keeper_input(),
      ],
      outputs: [
        wallet_out(evac_after(100_000_000), next),
        harbor_out(owed_at_start),
      ],
    },
  )
}

test evacuate_new_window_resets_the_limit() {
  // The last window opened over an hour ago: a fresh 25% is available,
  // measured against the balance now.
  let current = [
    WatchState {
      armed_at: arm_time,
      window_start: now - 2 * hour,
      window_base: 4_000_000_000,
      filled: 1_000_000_000,
    },
    idle,
  ]
  let next = [
    WatchState {
      armed_at: arm_time,
      window_start: now + minute,
      window_base: 1_000_000_000,
      filled: 100_000_000,
    },
    idle,
  ]
  evac(
    Transaction {
      ..evac_tx(100_000_000, owed_at_start, 940, 950, 1000, 1002),
      inputs: [
        Input {
          output_reference: wallet_ref,
          output: wallet_out(holdings(), current),
        },
        keeper_input(),
      ],
      outputs: [
        wallet_out(evac_after(100_000_000), next),
        harbor_out(owed_at_start),
      ],
    },
  )
}

test evacuate_rejects_not_recording_the_fill() {
  !evac(
    Transaction {
      ..evac_tx(100_000_000, owed_at_start, 940, 950, 1000, 1002),
      outputs: [
        wallet_out(evac_after(100_000_000), [armed(arm_time), idle]),
        harbor_out(owed_at_start),
      ],
    },
  )
}

test evacuate_rejects_inflating_the_window_base() {
  !evac(
    Transaction {
      ..evac_tx(100_000_000, owed_at_start, 940, 950, 1000, 1002),
      outputs: [
        wallet_out(
          evac_after(100_000_000),
          evac_next(100_000_000, now, 9_000_000_000),
        ),
        harbor_out(owed_at_start),
      ],
    },
  )
}

test evacuate_rejects_disarming_itself() {
  !evac(
    Transaction {
      ..evac_tx(100_000_000, owed_at_start, 940, 950, 1000, 1002),
      outputs: [
        wallet_out(
          evac_after(100_000_000),
          [
            WatchState {
              armed_at: 0,
              window_start: now,
              window_base: 1_000_000_000,
              filled: 100_000_000,
            },
            idle,
          ],
        ),
        harbor_out(owed_at_start),
      ],
    },
  )
}

// ================================================================== Owner

test owner_may_spend_anything() {
  let t = Transaction {
    ..tx(
      assets.from_lovelace(2_000_000),
      [armed(arm_time), idle],
      [idle, idle],
      [],
      [],
      now,
      now + minute,
    ),
    extra_signatories: [owner_key, open_keeper_key],
  }
  run(OwnerAction, t)
}

test open_keeper_key_cannot_act_as_owner() {
  // The published open-keeper key meets the wallet's signature floor, but
  // not Coral's owner check.
  let t = tx(
    assets.from_lovelace(2_000_000),
    [idle, idle],
    [idle, idle],
    [],
    [],
    now,
    now + minute,
  )
  !run(OwnerAction, t)
}

test owner_rejects_malformed_state() {
  let t = Transaction {
    ..tx(holdings(), [idle, idle], [idle], [], [], now, now + minute),
    extra_signatories: [owner_key],
  }
  !run(OwnerAction, t)
}

// ================================================================== Config

test config_is_valid() {
  guard.config_valid(config)
}

test config_rejects_a_single_source() {
  let w = PricedAsset {
    ..watched(usda, "USDA", "CER/USDA-USD/3"),
    sources: [
      PriceSource { primary: feed("USDA-A", Charli3 { entry: 0 }), quote: None },
    ],
  }
  !guard.config_valid(GuardConfig { ..config, watched: [w] })
}

test config_rejects_a_coin_as_its_own_haven() {
  !guard.config_valid(
    GuardConfig { ..config, havens: [watched(usda, "USDA", "CER/USDA-USD/3")] },
  )
}

test config_rejects_full_discount() {
  !guard.config_valid(GuardConfig { ..config, discount_max_bps: 10_000 })
}

test initial_state_must_be_idle() {
  and {
    guard.initial_state_valid(config, state_data([idle, idle])),
    !guard.initial_state_valid(config, state_data([idle])),
    !guard.initial_state_valid(config, state_data([armed(1), idle])),
  }
}

// ================================================================== Decoders

test orcfax_decodes_a_real_fact_statement() {
  // Example datum published in the Orcfax consumer docs
  // (docs.orcfax.io/consume): feed CER/CBLP-ADA/3, 54301 / 1250000000.
  expect Some(datum) = cbor.deserialise(
    #"d8799fd8799f4e4345522f43424c502d4144412f331b0000019bf6f0a165d8799f19d41d1a4a817c80ffffd8799f581c3c12f6735ef87655c5b27bced3f828d857d0a27fd20f2cda18ebf2fbffff",
  )
  let reading = oracle.decode_orcfax(datum, "CER/CBLP-ADA/3")
  and {
    reading.price == Rational(54301, 1250000000),
    reading.created == 1769374523749,
    reading.expiry == None,
  }
}

test charli3_decodes_precision_and_times() {
  let reading = oracle.decode_charli3(charli3_datum(1234, 10, 20), 0)
  reading.price == Rational(1234, 1000) && reading.created == 10 && reading.expiry == Some(
    20,
  )
}

test charli3_skips_shared_data_to_pick_entries() {
  let d = builtin.constr_data(
    0,
    [
      builtin.constr_data(0, [builtin.map_data([])]),
      builtin.constr_data(
        2,
        [
          builtin.map_data(
            [
              Pair(builtin.i_data(0), builtin.i_data(1)),
              Pair(builtin.i_data(1), builtin.i_data(1)),
              Pair(builtin.i_data(2), builtin.i_data(2)),
            ],
          ),
        ],
      ),
      builtin.constr_data(
        2,
        [
          builtin.map_data(
            [
              Pair(builtin.i_data(0), builtin.i_data(7)),
              Pair(builtin.i_data(1), builtin.i_data(1)),
              Pair(builtin.i_data(2), builtin.i_data(2)),
            ],
          ),
        ],
      ),
    ],
  )
  oracle.decode_charli3(d, 1).price == Rational(7, 1_000_000)
}

test quote_feed_composes_coin_ada_with_ada_usd() {
  // COIN/ADA = 2.5 (Orcfax-style), ADA/USD = 0.40 (Charli3): COIN = $1.00.
  let source = PriceSource {
    primary: feed("COIN-ADA", Orcfax { feed_id: "CER/COIN-ADA/3" }),
    quote: Some(feed("ADA-USD", Charli3 { entry: 0 })),
  }
  let t = Transaction {
    ..placeholder,
    reference_inputs: [
      feed_input(
        "COIN-ADA",
        0,
        orcfax_datum("CER/COIN-ADA/3", 2500, now - minute),
      ),
      feed_input("ADA-USD", 1, charli3_datum(400, now - minute, now + hour)),
    ],
  }
  let p = oracle.source_price(t, source, now, hour, -1)
  pricing.lte(p, Rational(1, 1)) && pricing.lte(Rational(1, 1), p)
}

test quote_feed_must_also_be_fresh() fail {
  let source = PriceSource {
    primary: feed("COIN-ADA", Orcfax { feed_id: "CER/COIN-ADA/3" }),
    quote: Some(feed("ADA-USD", Charli3 { entry: 0 })),
  }
  let t = Transaction {
    ..placeholder,
    reference_inputs: [
      feed_input(
        "COIN-ADA",
        0,
        orcfax_datum("CER/COIN-ADA/3", 2500, now - minute),
      ),
      feed_input("ADA-USD", 1, charli3_datum(400, now - 3 * hour, now + hour)),
    ],
  }
  pricing.is_valid(oracle.source_price(t, source, now, hour, -1))
}

// ================================================================== Properties

fn price_fuzzer() -> Fuzzer<Rational> {
  fuzz.map2(
    fuzz.int_between(1, 5_000_000),
    fuzz.int_between(1, 5_000_000),
    Rational,
  )
}

test prop_payout_never_underpays(
  x via fuzz.tuple4(
    fuzz.int_between(1, 1_000_000_000_000),
    price_fuzzer(),
    price_fuzzer(),
    fuzz.int_between(0, 9_999),
  ),
) {
  let (q, p_impaired, p_haven, d) = x
  let paid = pricing.required_payout(
    q,
    p_impaired,
    1_000_000,
    p_haven,
    1_000_000,
    d,
  )
  // value received at the haven price >= value owed, exactly, in integers.
  paid * p_haven.num * p_impaired.den * 10_000 >= q * p_impaired.num * p_haven.den * (
    10_000 - d
  )
}

test prop_payout_is_tight(
  x via fuzz.tuple4(
    fuzz.int_between(1, 1_000_000_000_000),
    price_fuzzer(),
    price_fuzzer(),
    fuzz.int_between(0, 9_999),
  ),
) {
  // One unit less would underpay (or the payout is already 0).
  let (q, p_impaired, p_haven, d) = x
  let paid = pricing.required_payout(
    q,
    p_impaired,
    1_000_000,
    p_haven,
    1_000_000,
    d,
  )
  paid == 0 || ( paid - 1 ) * p_haven.num * p_impaired.den * 10_000 < q * p_impaired.num * p_haven.den * (
    10_000 - d
  )
}

test prop_discount_stays_in_bounds(
  x via fuzz.tuple3(
    fuzz.int_between(-10_000_000, 100_000_000),
    fuzz.int_between(0, 4_000),
    fuzz.int_between(0, 5_000),
  ),
) {
  let (elapsed, lo, extra) = x
  let d = pricing.discount_bps(elapsed, hour, lo, lo + extra)
  d >= lo && d <= lo + extra
}

test prop_discount_is_monotone(
  x via fuzz.tuple(
    fuzz.int_between(0, 10_000_000),
    fuzz.int_between(0, 10_000_000),
  ),
) {
  let (a, b) = x
  let t1 = if a <= b {
    a
  } else {
    b
  }
  let t2 = if a <= b {
    b
  } else {
    a
  }
  pricing.discount_bps(t1, hour, 50, 500) <= pricing.discount_bps(
    t2,
    hour,
    50,
    500,
  )
}

// ================================================================== Arm lifetime
// Threat: an arm left behind after a recovery is used for a later dip, skipping
// the arm delay and starting the auction at its maximum. With this config an
// arm lives 10 min + 2 h.

test arm_refreshes_an_expired_arm() {
  let stale = WatchState {
    armed_at: now - 3 * hour,
    window_start: now - 3 * hour,
    window_base: 1_000_000_000,
    filled: 100_000_000,
  }
  // The rate-limit state is kept; only the clock restarts.
  run(
    Arm(0),
    tx(
      holdings(),
      [stale, idle],
      [WatchState { ..stale, armed_at: now + minute }, idle],
      [],
      usda_feeds(950, 950),
      now - minute,
      now + minute,
    ),
  )
}

test arm_rejects_refreshing_a_live_arm() {
  !run(
    Arm(0),
    tx(
      holdings(),
      [armed(now - hour), idle],
      [armed(now + minute), idle],
      [],
      usda_feeds(950, 950),
      now - minute,
      now + minute,
    ),
  )
}

fn evac_with_arm(armed_at: Int, paid: Int) -> Transaction {
  let q = 100_000_000
  Transaction {
    ..evac_tx(q, paid, 940, 950, 1000, 1002),
    inputs: [
      Input {
        output_reference: wallet_ref,
        output: wallet_out(holdings(), [armed(armed_at), idle]),
      },
      keeper_input(),
    ],
    outputs: [
      wallet_out(
        evac_after(q),
        [
          WatchState {
            armed_at,
            window_start: now + minute,
            window_base: 1_000_000_000,
            filled: q,
          },
          idle,
        ],
      ),
      harbor_out(paid),
    ],
  }
}

test evacuate_rejects_an_expired_arm() fail {
  // Even paying full value, a stale arm cannot be used.
  evac(evac_with_arm(now - 3 * hour, 100_000_000))
}

test evacuate_allowed_until_the_arm_expires() {
  // `upper` (now + 1 min) is exactly the expiry; the discount is at its 5% cap.
  let armed_at = now + minute - ( 10 * minute + 2 * hour )
  let owed = pricing.required_payout(
    100_000_000,
    Rational(950, 1000),
    1_000_000,
    Rational(1000, 1000),
    1_000_000,
    500,
  )
  evac(evac_with_arm(armed_at, owed))
}

// ================================================================== Rate-limit windows
// Threat: a keeper opens a window at an early `lower`, so the next window
// opens less than `fill_window` later in real time.

test evacuate_rejects_window_opened_at_lower() {
  !evac(
    Transaction {
      ..evac_tx(100_000_000, owed_at_start, 940, 950, 1000, 1002),
      outputs: [
        wallet_out(
          evac_after(100_000_000),
          evac_next(100_000_000, now, 1_000_000_000),
        ),
        harbor_out(owed_at_start),
      ],
    },
  )
}

/// USDA and USDM feeds created at `t`.
fn feeds_created_at(t: Int) -> List<Input> {
  [
    feed_input("USDA-A", 0, charli3_datum(940, t, t + hour)),
    feed_input("USDA-B", 1, orcfax_datum("CER/USDA-USD/3", 950, t)),
    feed_input("USDM-A", 10, charli3_datum(1000, t, t + hour)),
    feed_input("USDM-B", 11, orcfax_datum("CER/USDM-USD/3", 1002, t)),
  ]
}

/// A second evacuation, after a first one that filled the whole 25% limit and
/// opened its window at `u1`. It claims a fresh window: 25% of the remaining
/// 750 USDA, paid generously at the minimum discount.
fn second_fill(u1: Int, lower: Int, upper: Int) -> Transaction {
  let first = WatchState {
    armed_at: arm_time,
    window_start: u1,
    window_base: 1_000_000_000,
    filled: 250_000_000,
  }
  let before = assets.add(holdings(), usda_policy, "USDA", -250_000_000)
  let q = 187_500_000
  let paid = pricing.required_payout(
    q,
    Rational(950, 1000),
    1_000_000,
    Rational(1000, 1000),
    1_000_000,
    50,
  )
  Transaction {
    ..placeholder,
    inputs: [
      Input {
        output_reference: wallet_ref,
        output: wallet_out(before, [first, idle]),
      },
      keeper_input(),
    ],
    outputs: [
      wallet_out(
        assets.add(before, usda_policy, "USDA", -q),
        [
          WatchState {
            armed_at: arm_time,
            window_start: upper,
            window_base: 750_000_000,
            filled: q,
          },
          idle,
        ],
      ),
      harbor_out(paid),
    ],
    reference_inputs: feeds_created_at(lower - minute),
    validity_range: interval.between(lower, upper),
    extra_signatories: [open_keeper_key],
  }
}

test second_fill_allowed_a_full_window_later() {
  let u1 = now + 5 * minute
  evac(second_fill(u1, u1 + hour, u1 + hour + minute))
}

test prop_no_second_window_within_fill_window(
  x via fuzz.tuple3(
    fuzz.int_between(0, 300_000),
    fuzz.int_between(0, 300_000),
    fuzz.int_between(0, 3_599_999),
  ),
) {
  // Whatever validity ranges the keeper picks, a second window cannot open
  // until a full `fill_window` after the first one's latest landing time.
  let (v1, v2, gap) = x
  let u1 = now + v1
  !evac(second_fill(u1, u1 + gap, u1 + gap + v2))
}

test prop_evacuate_whole_transaction(
  x via fuzz.tuple3(
    fuzz.int_between(1, 300_000_000),
    fuzz.int_between(97, 950),
    fuzz.int_between(0, 1_000),
  ),
) {
  // A whole Evacuate transaction, armed with the auction just open (0.5%):
  // any amount up to 300 USDA against a 1000 USDA window base (25% per
  // window), USDA on two sources that agree within the 2% tolerance, below
  // the $0.97 line and at or above the $0.097 floor, USDM at $1.
  let (q, a, spread) = x
  let b = a + spread * a / 50 / 1_000
  let owed = pricing.required_payout(
    q,
    Rational(b, 1000),
    1_000_000,
    Rational(1, 1),
    1_000_000,
    config.discount_min_bps,
  )
  and {
    // It passes exactly when it fits the window's allowance.
    evac(evac_tx(q, owed, a, b, 1000, 1002)) == ( q <= 250_000_000 ),
    // One base unit less is refused.
    !evac(evac_tx(q, owed - 1, a, b, 1000, 1002)),
    // The owner is never paid less than q × floor × (1 − discount_max).
    owed * 1000 * 10_000 >= q * 97 * ( 10_000 - config.discount_max_bps ),
  }
}

// ================================================================== Leaving a wallet
// Threat: the owner removes Coral from a live wallet, and the open-keeper key,
// still a member, passes the wallet's signature floor alone.

fn unregister_tx(outputs: List<Output>, burn: Bool) -> Transaction {
  Transaction {
    ..placeholder,
    inputs: [
      Input {
        output_reference: wallet_ref,
        output: wallet_out(holdings(), [idle, idle]),
      },
    ],
    outputs,
    mint: if burn {
      assets.from_asset(wallet_policy, wallet_token, -1)
    } else {
      assets.zero
    },
    certificates: [
      UnregisterCredential { credential: Script(own_hash), refund: Never },
    ],
    extra_signatories: [owner_key],
  }
}

fn may_unregister(t: Transaction) -> Bool {
  guard.unregister_allowed(t, Script(wallet_policy), wallet_token, own_hash)
}

test unregister_allowed_when_the_wallet_closes() {
  may_unregister(unregister_tx([], True))
}

test unregister_rejects_removal_from_a_live_wallet() {
  let without_coral = Output {
    address: from_script(wallet_policy),
    value: assets.merge(holdings(), nft()),
    datum: InlineDatum(WalletDatum { spenders: [], depositors: [] }),
    reference_script: None,
  }
  !may_unregister(unregister_tx([without_coral], False))
}

test unregister_rejects_while_still_listed() {
  !may_unregister(unregister_tx([wallet_out(holdings(), [idle, idle])], False))
}

test unregister_rejects_a_legacy_reregistration() {
  // A legacy registration certificate runs no script, so "unregister and
  // re-register" must not count as keeping Coral.
  let without_coral = Output {
    address: from_script(wallet_policy),
    value: assets.merge(holdings(), nft()),
    datum: InlineDatum(WalletDatum { spenders: [], depositors: [] }),
    reference_script: None,
  }
  let t = unregister_tx([without_coral], False)
  !may_unregister(
    Transaction {
      ..t,
      certificates: [
        UnregisterCredential { credential: Script(own_hash), refund: Never },
        RegisterCredential { credential: Script(own_hash), deposit: Never },
      ],
    },
  )
}

// ================================================================== Source independence

test config_rejects_sources_sharing_a_feed() {
  let a = feed("USDA-A", Charli3 { entry: 0 })
  let w = PricedAsset {
    ..watched(usda, "USDA", "CER/USDA-USD/3"),
    sources: [
      PriceSource { primary: a, quote: None },
      PriceSource { primary: a, quote: None },
    ],
  }
  !guard.config_valid(GuardConfig { ..config, watched: [w] })
}

test config_rejects_a_quote_feed_shared_with_the_other_source() {
  let w = PricedAsset {
    ..watched(usda, "USDA", "CER/USDA-USD/3"),
    sources: [
      PriceSource { primary: feed("USDA-A", Charli3 { entry: 0 }), quote: None },
      PriceSource {
        primary: feed("USDA-ADA", Orcfax { feed_id: "CER/USDA-ADA/3" }),
        quote: Some(feed("USDA-A", Charli3 { entry: 0 })),
      },
    ],
  }
  !guard.config_valid(GuardConfig { ..config, watched: [w] })
}

test config_accepts_a_quoted_independent_source() {
  let w = PricedAsset {
    ..watched(usda, "USDA", "CER/USDA-USD/3"),
    sources: [
      PriceSource { primary: feed("USDA-A", Charli3 { entry: 0 }), quote: None },
      PriceSource {
        primary: feed("USDA-ADA", Orcfax { feed_id: "CER/USDA-ADA/3" }),
        quote: Some(feed("ADA-USD", Orcfax { feed_id: "CER/ADA-USD/3" })),
      },
    ],
  }
  guard.config_valid(
    GuardConfig {
      ..config,
      watched: [w, watched(djed, "DJED", "CER/DJED-USD/3")],
    },
  )
}

test config_rejects_a_coin_watched_twice() {
  // Two entries for one coin would give it two window allowances.
  !guard.config_valid(
    GuardConfig {
      ..config,
      watched: [
        watched(usda, "USDA", "CER/USDA-USD/3"),
        watched(usda, "USDA2", "CER/USDA-USD/3"),
      ],
    },
  )
}

// ================================================================== Readings for a swap
// Threat: one oracle publish both arms and feeds the swaps, so the arm delay
// never forces a second reading, and one reading feeds several windows.

/// `evac_with_arm`, with USDA feeds made at `usda_at` and USDM feeds at
/// `usdm_at`.
fn evac_with_readings(armed_at: Int, usda_at: Int, usdm_at: Int) -> Transaction {
  Transaction {
    ..evac_with_arm(armed_at, 100_000_000),
    reference_inputs: [
      feed_input("USDA-A", 0, charli3_datum(940, usda_at, usda_at + hour)),
      feed_input("USDA-B", 1, orcfax_datum("CER/USDA-USD/3", 950, usda_at)),
      feed_input("USDM-A", 10, charli3_datum(1000, usdm_at, usdm_at + hour)),
      feed_input("USDM-B", 11, orcfax_datum("CER/USDM-USD/3", 1002, usdm_at)),
    ],
  }
}

fn evac_under(c: GuardConfig, t: Transaction) -> Bool {
  guard.validate(
    c,
    Script(wallet_policy),
    wallet_token,
    own_hash,
    Evacuate { watch_ix: 0, haven_ix: 0, harbor_out_ix: 1 },
    t,
  )
}

test evacuate_rejects_the_readings_that_armed() fail {
  // The arm landed at `arm_time`, so its readings were made at or before it.
  evac(evac_with_readings(arm_time, arm_time, now - minute))
}

test evacuate_accepts_a_reading_made_after_the_arm() {
  evac(evac_with_readings(arm_time, arm_time + 1, now - minute))
}

test evacuate_rejects_one_watched_source_from_before_the_arm() fail {
  let t = evac_with_readings(arm_time, now - minute, now - minute)
  evac(
    Transaction {
      ..t,
      reference_inputs: [
        feed_input("USDA-A", 0, charli3_datum(940, now - minute, now + hour)),
        feed_input("USDA-B", 1, orcfax_datum("CER/USDA-USD/3", 950, arm_time)),
        ..list.drop(t.reference_inputs, 2)
      ],
    },
  )
}

test evacuate_accepts_an_older_haven_reading() {
  // Only the coin being sold must be priced after the arm.
  evac(evac_with_readings(arm_time, now - minute, arm_time - minute))
}

test evacuate_rejects_a_reading_older_than_one_window() fail {
  // With a 30-minute window, a reading 31 minutes old at `upper` cannot
  // price a swap, even though it is younger than the feed age.
  let c = GuardConfig { ..config, fill_window: 30 * minute }
  let armed_at = now - 40 * minute
  evac_under(c, evac_with_readings(armed_at, now - 30 * minute, now - minute))
}

test evacuate_accepts_a_reading_inside_one_window() {
  let c = GuardConfig { ..config, fill_window: 30 * minute }
  let armed_at = now - 40 * minute
  evac_under(c, evac_with_readings(armed_at, now - 28 * minute, now - minute))
}

test evacuation_feed_age_is_the_shorter_limit() {
  and {
    guard.evacuation_feed_age(config) == hour,
    guard.evacuation_feed_age(
      GuardConfig { ..config, fill_window: 30 * minute },
    ) == 30 * minute,
    guard.evacuation_feed_age(GuardConfig { ..config, fill_window: 2 * hour }) == hour,
  }
}

// ================================================================== Harbor
// Threat: a harbor at the wallet's own address strands payouts there.

test payees_may_be_keys() {
  guard.payees_valid(config, Script(wallet_policy))
}

test harbor_rejects_the_wallet_itself() {
  !guard.payees_valid(
    GuardConfig { ..config, harbor: from_script(wallet_policy) },
    Script(wallet_policy),
  )
}

test fee_recipient_may_not_be_the_wallet() {
  !guard.payees_valid(
    GuardConfig { ..config, fee_to: Script(wallet_policy) },
    Script(wallet_policy),
  )
}

// ================================================================== Protocol fee
// The keeper pays a share of the haven coin owed to the protocol, on top of
// the harbor payout. The owner's payout is unchanged.

/// 10 bps of the haven coin owed, to the fee key.
const fee_config = GuardConfig { ..config, fee_bps: 10 }

/// 10 bps of `owed_at_start` (94.525 USDM): 94_525 units.
const fee_at_start = 94_525

fn fee_out(usdm_amount: Int, tag: OutputReference) -> Output {
  Output {
    address: from_verification_key(fee_key),
    value: assets.from_lovelace(1_500_000)
      |> assets.add(usdm_policy, "USDM", usdm_amount),
    datum: InlineDatum(tag),
    reference_script: None,
  }
}

fn evac_with_fee(fee: Output) -> Transaction {
  let t = evac_tx(100_000_000, owed_at_start, 940, 950, 1000, 1002)
  Transaction { ..t, outputs: list.concat(t.outputs, [fee]) }
}

test protocol_fee_is_a_share_of_the_payout() {
  and {
    guard.protocol_fee(fee_config, owed_at_start) == fee_at_start,
    guard.protocol_fee(config, owed_at_start) == 0,
    // Rounds up: splitting a swap into dust cannot dodge the fee.
    guard.protocol_fee(fee_config, 999) == 1,
    guard.protocol_fee(fee_config, 1) == 1,
  }
}

test evacuate_pays_the_protocol_fee() {
  evac_under(fee_config, evac_with_fee(fee_out(fee_at_start, wallet_ref)))
}

test evacuate_rejects_a_missing_protocol_fee() {
  !evac_under(
    fee_config,
    evac_tx(100_000_000, owed_at_start, 940, 950, 1000, 1002),
  )
}

test evacuate_rejects_a_short_protocol_fee() {
  !evac_under(fee_config, evac_with_fee(fee_out(fee_at_start - 1, wallet_ref)))
}

test evacuate_rejects_a_fee_tagged_for_another_wallet() {
  let other = OutputReference { transaction_id: other_tx_id, output_index: 0 }
  !evac_under(fee_config, evac_with_fee(fee_out(fee_at_start, other)))
}

test evacuate_rejects_a_fee_to_another_address() {
  let wrong = Output {
    ..fee_out(fee_at_start, wallet_ref),
    address: from_verification_key(keeper_key),
  }
  !evac_under(fee_config, evac_with_fee(wrong))
}

test evacuate_without_a_fee_needs_no_fee_output() {
  evac(evac_tx(100_000_000, owed_at_start, 940, 950, 1000, 1002))
}

test config_rejects_a_fee_above_the_minimum_discount() {
  !guard.config_valid(GuardConfig { ..config, fee_bps: 51 })
}

test config_accepts_a_fee_equal_to_the_minimum_discount() {
  guard.config_valid(GuardConfig { ..config, fee_bps: 50 })
}

test config_rejects_a_negative_fee() {
  !guard.config_valid(GuardConfig { ..config, fee_bps: -1 })
}

test config_rejects_the_harbor_as_fee_recipient() {
  // One output would then count as both the payout and the fee.
  !guard.config_valid(
    GuardConfig { ..config, fee_to: config.harbor.payment_credential },
  )
}

test prop_fee_never_exceeds_the_keeper_discount(
  x via fuzz.tuple(
    fuzz.int_between(1, 1_000_000_000_000),
    fuzz.int_between(0, 50),
  ),
) {
  // With `fee_bps` at most `discount_min_bps`, the fee is at most the
  // keeper's minimum discount on the same amount, both rounded up (so at most
  // one base unit over it on a dust swap).
  let (owed, fee_bps) = x
  let fee = guard.protocol_fee(GuardConfig { ..config, fee_bps }, owed)
  fee >= 0 && fee <= pricing.ceil_div(owed * config.discount_min_bps, 10_000)
}

// ================================================================== Real Charli3 datum

test charli3_decodes_the_preprod_ada_usd_feed_datum() {
  // The Charli3 ADA/USD OracleFeed datum on preprod (tx 6f518a1d…f52#1, at
  // addr_test1wzn5ee2…u6a). It leaves out the precision key: 6 decimals.
  expect Some(datum) = cbor.deserialise(
    #"d8799fd87b9fa3001a000638bc011b0000019b1c5dabb6021b0000019b1c7922f6ffff",
  )
  let reading = oracle.decode_charli3(datum, 0)
  and {
    reading.price == Rational(407740, 1_000_000),
    reading.created == 1765707459510,
    reading.expiry == Some(1765709259510),
  }
}

// ================================================================== Real Orcfax facts

// Orcfax preprod (docs.orcfax.io/deployments): all facts carry one token, the
// fact-statement policy with an empty name, so several feeds, and several
// facts for one feed, share it. These three facts sat at the fact-statement
// address together in April 2026.
const orcfax_fs_policy =
  #"fa0f8722df2372ccbb3649a23e3c541ad7e4f8218b3500d0c0b505f7"

const orcfax_ada_usd =
  #"d8799fd8799f4d4345522f4144412d5553442f331b0000019dbbb5c60cd8799f1a000789e11a001e8480ffffd8799f581ca18585c95cd65367d4d0351e8efaee0b73c10259ac564a75c0e76de5ffff"

const orcfax_lq_ada_newer =
  #"d8799fd8799f4c4345522f4c512d4144412f331b0000019dbbfbb64cd8799f1b00000001db38bfb91b00000002540be400ffffd8799f581ca18585c95cd65367d4d0351e8efaee0b73c10259ac564a75c0e76de5ffff"

const orcfax_lq_ada_older =
  #"d8799fd8799f4c4345522f4c512d4144412f331b0000019dbbe47cf3d8799f1b00000001db38bfb91b00000002540be400ffffd8799f581ca18585c95cd65367d4d0351e8efaee0b73c10259ac564a75c0e76de5ffff"

fn orcfax_feed(feed_id: ByteArray) -> Feed {
  Feed {
    token: AssetId { policy: orcfax_fs_policy, name: #"" },
    layout: Orcfax { feed_id },
  }
}

fn fact_input(ix: Int, bytes: ByteArray) -> Input {
  expect Some(datum) = cbor.deserialise(bytes)
  Input {
    output_reference: OutputReference {
      transaction_id: other_tx_id,
      output_index: ix,
    },
    output: Output {
      address: from_script(
        #"fa0f8722df2372ccbb3649a23e3c541ad7e4f8218b3500d0c0b505f7",
      ),
      value: assets.merge(
        assets.from_lovelace(2_000_000),
        assets.from_asset(orcfax_fs_policy, #"", 1),
      ),
      datum: InlineDatum(datum),
      reference_script: None,
    },
  }
}

fn with_facts(inputs: List<Input>) -> Transaction {
  Transaction { ..placeholder, reference_inputs: inputs }
}

const all_facts =
  [
    fact_input(0, orcfax_lq_ada_newer),
    fact_input(1, orcfax_lq_ada_older),
    fact_input(2, orcfax_ada_usd),
  ]

test orcfax_decodes_the_preprod_ada_usd_fact() {
  expect Some(datum) = cbor.deserialise(orcfax_ada_usd)
  let reading = oracle.decode_orcfax(datum, "CER/ADA-USD/3")
  and {
    reading.price == Rational(494049, 2_000_000),
    reading.created == 1776970745356,
    reading.expiry == None,
  }
}

test orcfax_lookup_skips_facts_for_other_feeds_under_the_shared_token() {
  // Two LQ-ADA facts come first; the guard still reads the ADA-USD fact.
  let reading = oracle.read_feed(
    with_facts(all_facts),
    orcfax_feed("CER/ADA-USD/3"),
  )
  reading.price == Rational(494049, 2_000_000)
}

test orcfax_lookup_takes_the_first_fact_naming_the_feed() {
  // Two facts for one feed: the builder's order picks, and freshness bounds
  // the choice. Here the newer one comes first.
  let reading = oracle.read_feed(
    with_facts(all_facts),
    orcfax_feed("CER/LQ-ADA/3"),
  )
  and {
    reading.price == Rational(7972896697, 10_000_000_000),
    reading.created == 1776975328844,
  }
}

test orcfax_lookup_fails_when_no_fact_names_the_feed() fail {
  let reading = oracle.read_feed(
    with_facts(all_facts),
    orcfax_feed("CER/DJED-USD/3"),
  )
  reading.created > 0
}

test orcfax_composite_price_from_two_facts_under_one_token() {
  // A coin priced in ADA times ADA in USD, both read from real facts that
  // share the fact-statement token.
  let source = PriceSource {
    primary: orcfax_feed("CER/LQ-ADA/3"),
    quote: Some(orcfax_feed("CER/ADA-USD/3")),
  }
  let upper = 1776975328844 + minute
  let p = oracle.source_price(
    with_facts(all_facts),
    source,
    upper,
    2 * hour,
    -1,
  )
  p == pricing.mul(
    Rational(7972896697, 10_000_000_000),
    Rational(494049, 2_000_000),
  )
}

test orcfax_fact_older_than_the_limit_cannot_price() fail {
  // The ADA-USD fact is 1h16m older than the LQ-ADA one, so under a one-hour
  // limit no order of reference inputs makes this source price.
  let source = PriceSource {
    primary: orcfax_feed("CER/LQ-ADA/3"),
    quote: Some(orcfax_feed("CER/ADA-USD/3")),
  }
  let upper = 1776975328844 + minute
  pricing.is_valid(
    oracle.source_price(with_facts(all_facts), source, upper, hour, -1),
  )
}

// ================================================================== v6 config rules

test config_rejects_ada_as_a_watched_coin() {
  let ada = AssetId { policy: #"", name: #"" }
  !guard.config_valid(
    GuardConfig { ..config, watched: [watched(ada, "ADA", "CER/ADA-USD/3")] },
  )
}

test config_rejects_ada_as_a_haven() {
  let ada = AssetId { policy: #"", name: #"" }
  !guard.config_valid(
    GuardConfig { ..config, havens: [watched(ada, "ADA", "CER/ADA-USD/3")] },
  )
}

test config_rejects_a_script_harbor() {
  // A treasury validator expecting its own datum could never spend a payout.
  !guard.config_valid(GuardConfig { ..config, harbor: from_script(own_hash) })
}

test config_rejects_a_script_fee_recipient() {
  !guard.config_valid(GuardConfig { ..config, fee_to: Script(own_hash) })
}

test evacuate_rejects_a_haven_reading_older_than_one_window() fail {
  // With a 30-minute window, a USDM reading 31 minutes old at `upper` cannot
  // price the payout.
  let c = GuardConfig { ..config, fill_window: 30 * minute }
  evac_under(
    c,
    evac_with_readings(now - 40 * minute, now - minute, now - 30 * minute),
  )
}

test evacuate_accepts_a_haven_reading_inside_one_window() {
  let c = GuardConfig { ..config, fill_window: 30 * minute }
  evac_under(
    c,
    evac_with_readings(now - 40 * minute, now - minute, now - 28 * minute),
  )
}

// ================================================================== Owner's price floor
// Below `floor_bps` of the line on either source, Coral stops selling: two
// colluding or broken oracles cannot sell the coin at any price.

test evacuate_sells_above_the_floor() {
  // Floor 96% of $0.97 = $0.9312; both USDA sources (0.94, 0.95) are above.
  evac_under(
    GuardConfig { ..config, floor_bps: 9_600 },
    evac_tx(100_000_000, owed_at_start, 940, 950, 1000, 1002),
  )
}

test evacuate_refuses_a_source_below_the_floor() {
  // Floor 97% of $0.97 = $0.9409: the 0.94 source is below it.
  !evac_under(
    GuardConfig { ..config, floor_bps: 9_700 },
    evac_tx(100_000_000, owed_at_start, 940, 950, 1000, 1002),
  )
}

test evacuate_refuses_a_collapse_reported_by_both_sources() {
  // Both sources at $0.01 (what two colluding feeds would report): even the
  // lowest floor an owner may set (10% of the line, $0.097) refuses the sale.
  !evac_under(config, evac_tx(1_000_000, 9_950, 10, 10, 1000, 1002))
}

test evacuate_sells_just_above_the_lowest_floor() {
  // Both sources at $0.10, above the lowest floor of $0.097: the sale goes
  // ahead, at 100 USDA * 0.10 * 0.995 = 9.95 USDM.
  evac_under(config, evac_tx(100_000_000, 9_950_000, 100, 100, 1000, 1002))
}

test config_rejects_a_floor_at_or_above_the_line() {
  and {
    !guard.config_valid(GuardConfig { ..config, floor_bps: 10_000 }),
    guard.config_valid(GuardConfig { ..config, floor_bps: 9_999 }),
  }
}

test config_rejects_a_floor_below_a_tenth_of_the_line() {
  // The floor cannot be turned off: 10% of the line is the lowest allowed.
  and {
    !guard.config_valid(GuardConfig { ..config, floor_bps: 0 }),
    !guard.config_valid(GuardConfig { ..config, floor_bps: -1 }),
    !guard.config_valid(GuardConfig { ..config, floor_bps: 999 }),
    guard.config_valid(GuardConfig { ..config, floor_bps: 1_000 }),
  }
}

test price_floor_is_a_share_of_the_line() {
  guard.price_floor(
    GuardConfig { ..config, floor_bps: 5_000 },
    watched(usda, "USDA", "CER/USDA-USD/3"),
  ) == Rational(97 * 5_000, 100 * 10_000)
}

// ================================================================== Haven price cap
// The haven is priced at its lower source but never above $1. Two sources
// reporting the haven far above its peg must not shrink the owner's payout.

test evacuate_refuses_a_payout_shrunk_by_an_inflated_haven() {
  // USDM reported at $1,000 on both sources: uncapped, 100 USDA at $0.95
  // would owe about 0.0945 USDM. Capped at $1, the full 94.525 USDM is owed.
  and {
    !evac(
      evac_tx(
        100_000_000,
        owed_at_start / 1_000,
        940,
        950,
        1_000_000,
        1_000_000,
      ),
    ),
    evac(evac_tx(100_000_000, owed_at_start, 940, 950, 1_000_000, 1_000_000)),
  }
}

test evacuate_pays_a_haven_above_the_peg_as_if_at_the_peg() {
  // USDM at $1.010 and $1.012: the owner is still owed 94.525 USDM, not 93.589.
  and {
    evac(evac_tx(100_000_000, owed_at_start, 940, 950, 1010, 1012)),
    !evac(evac_tx(100_000_000, owed_at_start - 1, 940, 950, 1010, 1012)),
  }
}

test haven_price_is_capped_at_one_dollar() {
  and {
    guard.haven_price(Rational(999, 1000)) == Rational(999, 1000),
    pricing.lte(guard.haven_price(Rational(5, 1)), Rational(1, 1)),
    pricing.lte(Rational(1, 1), guard.haven_price(Rational(5, 1))),
  }
}
