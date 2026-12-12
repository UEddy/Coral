//// Coral: automatic depeg protection for a ContractsLibrary smart wallet.
////
//// A withdraw-0 spender. Register it in a wallet's `spenders` map and the
//// wallet runs it on every `Spend`. It lets anyone holding a member key (in
//// Coral's open-keeper mode, a published key) arm, disarm and evacuate, but
//// only on the terms below; everything else needs the owner.
////
//// - Arm: both price sources show a watched coin at or below its depeg line.
//// - Disarm: both show it healthy again.
//// - Evacuate: armed for `arm_delay`, still impaired, the haven coin healthy.
////   Only the impaired coin leaves (rate limited per window); the harbor is
////   paid in the haven coin at the conservative price minus a Dutch-auction
////   discount, in the same transaction.
////
//// See `spec/coral.md` for the full specification and threat model.

use cardano/address.{Credential, Script}
use cardano/assets.{AssetName}
use cardano/certificate.{Certificate}
use cardano/transaction.{Transaction}
use contracts_library/smart_wallet/withdrawal
use coral/guard
use coral/types.{GuardAction, GuardConfig}

validator coral_guard(
  wallet: Credential,
  wallet_token_name: AssetName,
  config: GuardConfig,
) {
  /// Registration (when added to the wallet) checks the parameters and that
  /// the wallet datum holds the preallocated idle state. Deregistration is
  /// allowed when the guard is removed from the wallet, following the
  /// library's reference-script convention.
  publish(_redeemer: Data, certificate: Certificate, self: Transaction) {
    withdrawal.reference_publish(
      certificate,
      self,
      wallet,
      wallet_token_name,
      withdrawal.Spender,
      fn(data) {
        guard.config_valid(config) && guard.initial_state_valid(config, data)
      },
    )
  }

  withdraw(action: GuardAction, account: Credential, self: Transaction) {
    expect Script(own_hash) = account
    guard.validate(config, wallet, wallet_token_name, own_hash, action, self)
  }

  else(_) {
    fail
  }
}
