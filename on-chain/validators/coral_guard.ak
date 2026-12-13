//// Coral: automatic depeg protection for a ContractsLibrary smart wallet.
////
//// A withdraw-0 spender. Register it in a wallet's `spenders` map and the
//// wallet runs it on each `Spend`. It lets anyone holding a member key (in
//// Coral's open-keeper mode, a published key) arm, disarm and evacuate, but
//// only on the terms below; anything else needs the owner.
////
//// - Arm: both price sources show a watched coin at or below its depeg line.
//// - Disarm: both show it healthy again, on readings made after the arm.
//// - Evacuate: armed for `arm_delay`, still impaired on readings made after
////   the arm and no older than one window, at or above the owner's floor, the
////   haven coin healthy. Only the impaired coin leaves (rate limited per
////   window); the harbor is
////   paid in the haven coin at the conservative price minus a Dutch-auction
////   discount, in the same transaction.
////
//// See `spec/coral.md` for the full specification and threat model.

use aiken/builtin
use aiken/collection/list
use aiken/interval
use cardano/address.{
  Credential, Script, VerificationKey, from_script, from_verification_key,
}
use cardano/assets.{AssetName, Assets}
use cardano/certificate.{Certificate, UnregisterCredential}
use cardano/transaction.{
  InlineDatum, Input, NoDatum, Output, OutputReference, Transaction, placeholder,
}
use contracts_library/smart_wallet/types.{WalletDatum} as wallet_types
use contracts_library/smart_wallet/withdrawal
use coral/guard
use coral/oracle.{OrcfaxDatum, OrcfaxRational, OrcfaxStatement}
use coral/types.{
  Arm, AssetId, Charli3, Evacuate, Feed, GuardAction, GuardConfig, Orcfax,
  PriceSource, PricedAsset, Rational, WatchState,
}

validator coral_guard(
  wallet: Credential,
  wallet_token_name: AssetName,
  config: GuardConfig,
) {
  /// Registration (when added to the wallet) checks the parameters and that
  /// the wallet datum holds the preallocated idle state, following the
  /// library's reference-script convention. Deregistration is stricter than
  /// the convention: Coral leaves only when the wallet is closed (see
  /// `guard.unregister_allowed`).
  publish(_redeemer: Data, certificate: Certificate, self: Transaction) {
    when certificate is {
      UnregisterCredential { credential: Script(own_hash), .. } ->
        guard.unregister_allowed(self, wallet, wallet_token_name, own_hash)
      _ ->
        withdrawal.reference_publish(
          certificate,
          self,
          wallet,
          wallet_token_name,
          withdrawal.Spender,
          fn(data) {
            guard.config_valid(config) && guard.payees_valid(config, wallet) && guard.initial_state_valid(
              config,
              data,
            )
          },
        )
    }
  }

  withdraw(action: GuardAction, account: Credential, self: Transaction) {
    expect Script(own_hash) = account
    guard.validate(config, wallet, wallet_token_name, own_hash, action, self)
  }

  else(_) {
    fail
  }
}

// ---------------------------------------------------------------- handler
//
// The tests in lib/coral/guard.test.ak call `guard.validate` directly. These
// go through the compiled handlers above, so the parameter wiring (the
// wallet credential, the token name, the own script hash taken from the
// withdrawal account) and the dispatch on the certificate are covered too.
// The fixture mirrors the one in guard.test.ak.

const t_own = #"c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0"

const t_wallet_policy =
  #"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"

const t_token = "coral-wallet"

const t_feed_policy =
  #"f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0"

const t_usda = #"11111111111111111111111111111111111111111111111111111111"

const t_usdm = #"22222222222222222222222222222222222222222222222222222222"

const t_harbor = #"0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b"

const t_keeper = #"0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f"

const t_open_keeper =
  #"0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e"

const t_tx = #"0000000000000000000000000000000000000000000000000000000000000000"

const t_other =
  #"9999999999999999999999999999999999999999999999999999999999999999"

const t_now = 1_800_000_000_000

const t_minute = 60_000

const t_hour = 3_600_000

fn t_priced(
  policy: ByteArray,
  name: ByteArray,
  feed_id: ByteArray,
  line: Rational,
) {
  PricedAsset {
    asset: AssetId { policy, name },
    scale: 1_000_000,
    sources: [
      PriceSource {
        primary: Feed {
          token: AssetId {
            policy: t_feed_policy,
            name: builtin.append_bytearray(name, "-A"),
          },
          layout: Charli3 { entry: 0 },
        },
        quote: None,
      },
      PriceSource {
        primary: Feed {
          token: AssetId {
            policy: t_feed_policy,
            name: builtin.append_bytearray(name, "-B"),
          },
          layout: Orcfax { feed_id },
        },
        quote: None,
      },
    ],
    threshold: line,
  }
}

const t_config =
  GuardConfig {
    owner: VerificationKey(
      #"0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a",
    ),
    harbor: from_verification_key(t_harbor),
    watched: [t_priced(t_usda, "USDA", "CER/USDA-USD/3", Rational(97, 100))],
    havens: [t_priced(t_usdm, "USDM", "CER/USDM-USD/3", Rational(99, 100))],
    arm_delay: 10 * t_minute,
    max_validity: 5 * t_minute,
    max_feed_age: t_hour,
    tolerance_bps: 200,
    fill_bps: 2_500,
    fill_window: t_hour,
    discount_min_bps: 50,
    discount_max_bps: 500,
    auction_len: t_hour,
    fee_bps: 0,
    fee_to: VerificationKey(
      #"0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d",
    ),
    floor_bps: 1_000,
  }

fn t_feed(name: ByteArray, ix: Int, datum: Data) -> Input {
  Input {
    output_reference: OutputReference {
      transaction_id: t_other,
      output_index: ix,
    },
    output: Output {
      address: from_verification_key(
        #"aa00aa00aa00aa00aa00aa00aa00aa00aa00aa00aa00aa00aa00aa00",
      ),
      value: assets.merge(
        assets.from_lovelace(2_000_000),
        assets.from_asset(t_feed_policy, name, 1),
      ),
      datum: InlineDatum(datum),
      reference_script: None,
    },
  }
}

/// Both sources of a coin at the given prices (thousandths of a USD), made a
/// minute before `t_now`.
fn t_feeds(name: ByteArray, feed_id: ByteArray, a: Int, b: Int, ix: Int) {
  let charli3 = builtin.constr_data(
    0,
    [
      builtin.constr_data(
        2,
        [
          builtin.map_data(
            [
              Pair(builtin.i_data(0), builtin.i_data(a)),
              Pair(builtin.i_data(1), builtin.i_data(t_now - t_minute)),
              Pair(builtin.i_data(2), builtin.i_data(t_now + t_hour)),
              Pair(builtin.i_data(3), builtin.i_data(3)),
            ],
          ),
        ],
      ),
    ],
  )
  let orcfax: Data = OrcfaxDatum {
    statement: OrcfaxStatement {
      feed_id,
      created_at: t_now - t_minute,
      body: OrcfaxRational { num: b, denom: 1000 },
    },
    context: builtin.constr_data(0, []),
  }
  [
    t_feed(builtin.append_bytearray(name, "-A"), ix, charli3),
    t_feed(builtin.append_bytearray(name, "-B"), ix + 1, orcfax),
  ]
}

const t_wallet_ref = OutputReference { transaction_id: t_tx, output_index: 0 }

fn t_wallet(value: Assets, state: WatchState) -> Output {
  let s: Data = [state]
  Output {
    address: from_script(t_wallet_policy),
    value: assets.merge(value, assets.from_asset(t_wallet_policy, t_token, 1)),
    datum: InlineDatum(
      WalletDatum { spenders: [Pair(t_own, s)], depositors: [] },
    ),
    reference_script: None,
  }
}

/// 1000 USDA and 5 ADA in the wallet.
fn t_holdings() -> Assets {
  assets.from_lovelace(5_000_000) |> assets.add(t_usda, "USDA", 1_000_000_000)
}

fn t_spend(
  after: Assets,
  current: WatchState,
  next: WatchState,
  extra: List<Output>,
  refs: List<Input>,
  lower: Int,
  upper: Int,
) -> Transaction {
  Transaction {
    ..placeholder,
    inputs: [
      Input {
        output_reference: t_wallet_ref,
        output: t_wallet(t_holdings(), current),
      },
      Input {
        output_reference: OutputReference {
          transaction_id: t_other,
          output_index: 99,
        },
        output: Output {
          address: from_verification_key(t_keeper),
          value: assets.from_lovelace(50_000_000)
            |> assets.add(t_usdm, "USDM", 10_000_000_000),
          datum: NoDatum,
          reference_script: None,
        },
      },
    ],
    outputs: list.concat([t_wallet(after, next)], extra),
    reference_inputs: refs,
    validity_range: interval.between(lower, upper),
    extra_signatories: [t_open_keeper],
  }
}

fn t_arm_tx(a: Int, b: Int) -> Transaction {
  t_spend(
    t_holdings(),
    guard.idle,
    WatchState { ..guard.idle, armed_at: t_now + t_minute },
    [],
    t_feeds("USDA", "CER/USDA-USD/3", a, b, 0),
    t_now - t_minute,
    t_now + t_minute,
  )
}

fn t_withdraw(action: GuardAction, account: Credential, t: Transaction) -> Bool {
  coral_guard.withdraw(
    Script(t_wallet_policy),
    t_token,
    t_config,
    action,
    account,
    t,
  )
}

/// Armed ten minutes ago: with a ten-minute delay the auction starts at
/// `t_now`, at the 0.5% opening discount. 100 USDA at $0.95 (higher source)
/// for USDM at $1.00 (lower source): 100 × 0.95 × 0.995 = 94.525 USDM.
fn t_evac_tx(q: Int, paid: Int, armed_at: Int) -> Transaction {
  t_spend(
    assets.add(t_holdings(), t_usda, "USDA", -q),
    WatchState { ..guard.idle, armed_at },
    WatchState {
      armed_at,
      window_start: t_now + t_minute,
      window_base: 1_000_000_000,
      filled: q,
    },
    [
      Output {
        address: from_verification_key(t_harbor),
        value: assets.from_lovelace(1_500_000)
          |> assets.add(t_usdm, "USDM", paid),
        datum: InlineDatum(t_wallet_ref),
        reference_script: None,
      },
    ],
    list.concat(
      t_feeds("USDA", "CER/USDA-USD/3", 940, 950, 0),
      t_feeds("USDM", "CER/USDM-USD/3", 1000, 1002, 10),
    ),
    t_now,
    t_now + t_minute,
  )
}

const t_evacuate = Evacuate { watch_ix: 0, haven_ix: 0, harbor_out_ix: 1 }

test handler_arms_on_two_impaired_sources() {
  t_withdraw(Arm(0), Script(t_own), t_arm_tx(950, 955))
}

test handler_refuses_to_arm_on_healthy_sources() {
  !t_withdraw(Arm(0), Script(t_own), t_arm_tx(980, 985))
}

test handler_refuses_a_key_as_its_own_account() fail {
  t_withdraw(Arm(0), VerificationKey(t_own), t_arm_tx(950, 955))
}

test handler_refuses_state_kept_under_another_script() fail {
  t_withdraw(
    Arm(0),
    Script(#"c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1"),
    t_arm_tx(950, 955),
  )
}

test handler_evacuates_and_pays_the_harbor() {
  t_withdraw(
    t_evacuate,
    Script(t_own),
    t_evac_tx(100_000_000, 94_525_000, t_now - 10 * t_minute),
  )
}

test handler_refuses_a_harbor_paid_less() {
  !t_withdraw(
    t_evacuate,
    Script(t_own),
    t_evac_tx(100_000_000, 94_524_999, t_now - 10 * t_minute),
  )
}

test handler_refuses_a_swap_before_the_arm_delay() fail {
  t_withdraw(
    t_evacuate,
    Script(t_own),
    t_evac_tx(100_000_000, 94_525_000, t_now - 9 * t_minute),
  )
}

test handler_refuses_more_than_the_window_allows() {
  !t_withdraw(
    t_evacuate,
    Script(t_own),
    t_evac_tx(250_000_001, 237_500_001, t_now - 10 * t_minute),
  )
}

test handler_refuses_to_unregister_from_a_live_wallet() {
  let t = Transaction {
    ..placeholder,
    inputs: [
      Input {
        output_reference: t_wallet_ref,
        output: t_wallet(t_holdings(), guard.idle),
      },
    ],
    outputs: [t_wallet(t_holdings(), guard.idle)],
    certificates: [
      UnregisterCredential { credential: Script(t_own), refund: Never },
    ],
    extra_signatories: [
      #"0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a",
    ],
  }
  !coral_guard.publish(
    Script(t_wallet_policy),
    t_token,
    t_config,
    Void,
    UnregisterCredential { credential: Script(t_own), refund: Never },
    t,
  )
}

test handler_allows_a_full_window() {
  // 250 USDA is a quarter of the 1000 USDA window base: 250 × 0.95 × 0.995.
  t_withdraw(
    t_evacuate,
    Script(t_own),
    t_evac_tx(250_000_000, 236_312_500, t_now - 10 * t_minute),
  )
}
