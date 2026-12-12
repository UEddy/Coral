//// Test stablecoins for devnet and preprod demos (e.g. "tUSDA", "tDJED",
//// "tUSDM"). Only the operator key can mint or burn. Never use on mainnet.

use aiken/collection/list
use aiken/crypto.{VerificationKeyHash}
use cardano/assets.{PolicyId}
use cardano/transaction.{Transaction}

validator mock_stable(operator: VerificationKeyHash) {
  mint(_redeemer: Data, _policy_id: PolicyId, self: Transaction) {
    list.has(self.extra_signatories, operator)
  }

  else(_) {
    fail
  }
}
