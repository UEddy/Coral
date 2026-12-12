//// A one-shot NFT that authenticates a price-feed UTxO on devnet and preprod,
//// where Coral's coins have no production feed. The UTxO holding the NFT sits
//// at the operator's address and carries a Charli3- or Orcfax-layout datum;
//// the operator updates it by spending and re-creating it. Production feeds
//// (Charli3, Orcfax) are read the same way, with their own tokens.

use aiken/collection/dict
use aiken/collection/list
use cardano/assets.{PolicyId}
use cardano/transaction.{OutputReference, Transaction}

validator coral_feed(seed: OutputReference, token_name: ByteArray) {
  mint(_redeemer: Data, policy_id: PolicyId, self: Transaction) {
    let minted = assets.tokens(self.mint, policy_id) |> dict.to_pairs()
    when minted is {
      // Mint once, by spending the seed.
      [Pair(name, 1)] ->
        name == token_name && list.any(
          self.inputs,
          fn(i) { i.output_reference == seed },
        )
      // Burn freely: retiring a feed.
      [Pair(_, -1)] -> True
      _ -> False
    }
  }

  else(_) {
    fail
  }
}
