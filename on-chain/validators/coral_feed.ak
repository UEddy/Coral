//// One-shot NFTs that authenticate price-feed UTxOs on devnet and preprod,
//// where Coral's coins have no production feed. One transaction, spending
//// `seed`, mints all the feed tokens at once (one unit per name); each token
//// then sits in its own UTxO at a feed key's address with a Charli3- or
//// Orcfax-layout datum (on preprod the operator holds the Charli3-style
//// feeds and a second key the Orcfax-style ones), and that key publishes a
//// new observation by spending and re-creating the UTxO. Production feeds (Charli3, Orcfax)
//// are read the same way, through their own tokens.

use aiken/collection/dict
use aiken/collection/list
use cardano/address
use cardano/assets.{PolicyId}
use cardano/transaction.{OutputReference, Transaction}

validator coral_feed(seed: OutputReference) {
  mint(_redeemer: Data, policy_id: PolicyId, self: Transaction) {
    let minted = assets.tokens(self.mint, policy_id) |> dict.to_pairs()
    expect [_, ..] = minted
    if list.all(minted, fn(Pair(_, q)) { q == 1 }) {
      // Minting: only in the transaction that spends the seed, so never again.
      list.any(self.inputs, fn(i) { i.output_reference == seed })
    } else {
      // Retiring feeds: burning is always allowed.
      list.all(minted, fn(Pair(_, q)) { q < 0 })
    }
  }

  else(_) {
    fail
  }
}

test feed_mint_requires_seed() {
  let seed = OutputReference { transaction_id: #"00", output_index: 0 }
  let policy = #"f0"
  let tx = transaction.Transaction {
    ..transaction.placeholder,
    mint: assets.from_asset(policy, "USDA-A", 1)
      |> assets.add(policy, "USDA-B", 1),
  }
  !coral_feed.mint(seed, Void, policy, tx)
}

test feed_mint_with_seed() {
  let seed = OutputReference { transaction_id: #"00", output_index: 0 }
  let policy = #"f0"
  let tx = transaction.Transaction {
    ..transaction.placeholder,
    inputs: [
      transaction.Input {
        output_reference: seed,
        output: transaction.Output {
          address: address.from_verification_key(#"aa"),
          value: assets.zero,
          datum: transaction.NoDatum,
          reference_script: None,
        },
      },
    ],
    mint: assets.from_asset(policy, "USDA-A", 1)
      |> assets.add(policy, "USDA-B", 1),
  }
  coral_feed.mint(seed, Void, policy, tx)
}

test feed_cannot_mint_two_of_a_name() {
  let seed = OutputReference { transaction_id: #"00", output_index: 0 }
  let policy = #"f0"
  let tx = transaction.Transaction {
    ..transaction.placeholder,
    inputs: [
      transaction.Input {
        output_reference: seed,
        output: transaction.Output {
          address: address.from_verification_key(#"aa"),
          value: assets.zero,
          datum: transaction.NoDatum,
          reference_script: None,
        },
      },
    ],
    mint: assets.from_asset(policy, "USDA-A", 2),
  }
  !coral_feed.mint(seed, Void, policy, tx)
}
