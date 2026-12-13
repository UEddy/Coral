//// Reading prices from oracle feed UTxOs supplied as reference inputs.
////
//// A feed is authenticated by the token it carries: a Charli3 oracle NFT, or
//// the token Orcfax mints for each fact statement. The datum of a reference
//// input holding `feed.token` (for Orcfax, the one naming the feed's id) is
//// decoded with the feed's layout. Two real layouts are supported: the Charli3 datum
//// standard and Orcfax CER fact statements.

use aiken/builtin
use aiken/collection/list
use aiken/collection/pairs
use cardano/assets
use cardano/transaction.{InlineDatum, Input, Transaction}
use coral/pricing
use coral/types.{Charli3, Feed, Orcfax, PriceSource, PricedAsset, Rational}

/// A decoded observation: a price (USD or quote units per whole base token),
/// when it was created and, if the feed says so, when it expires (POSIX ms).
pub type Reading {
  price: Rational,
  created: Int,
  expiry: Option<Int>,
}

// -------------------------------------------------------------- Orcfax

pub type OrcfaxRational {
  num: Int,
  denom: Int,
}

pub type OrcfaxStatement {
  feed_id: ByteArray,
  created_at: Int,
  body: OrcfaxRational,
}

pub type OrcfaxDatum {
  statement: OrcfaxStatement,
  context: Data,
}

/// Decode an Orcfax CER fact statement; the statement's `feed_id` must match.
pub fn decode_orcfax(datum: Data, feed_id: ByteArray) -> Reading {
  expect d: OrcfaxDatum = datum
  expect d.statement.feed_id == feed_id
  expect d.statement.body.denom > 0
  Reading {
    price: Rational(d.statement.body.num, d.statement.body.denom),
    created: d.statement.created_at,
    expiry: None,
  }
}

// -------------------------------------------------------------- Charli3

/// Decode entry `entry` of a Charli3-standard datum. Price is
/// `price_map[0] / 10^price_map[3]`; created is
/// `price_map[1]` and expiry `price_map[2]` (both required here).
pub const charli3_default_precision = 6

pub fn decode_charli3(datum: Data, entry: Int) -> Reading {
  let outer = builtin.un_constr_data(datum)
  expect builtin.fst_pair(outer) == 0
  let price_entries = list.filter(
    builtin.snd_pair(outer),
    fn(item) { builtin.fst_pair(builtin.un_constr_data(item)) == 2 },
  )
  expect Some(selected) = list.at(price_entries, entry)
  expect [raw_map] = builtin.snd_pair(builtin.un_constr_data(selected))
  let price_map = builtin.un_map_data(raw_map)
  let get = fn(key: Int) -> Option<Int> {
    pairs.get_first(price_map, builtin.i_data(key))
      |> option_map_int
  }
  expect Some(price) = get(0)
  expect Some(created) = get(1)
  expect Some(expiry) = get(2)
  // Charli3 feeds leave out key 3 at their default of 6 decimals: the ADA/USD
  // feed on preprod (last updated December 2025) publishes 407740 for $0.40774.
  let precision = when get(3) is {
    Some(p) -> p
    None -> charli3_default_precision
  }
  expect price >= 0 && precision >= 0 && precision <= 18
  Reading {
    price: Rational(price, pow10(precision)),
    created,
    expiry: Some(expiry),
  }
}

fn option_map_int(value: Option<Data>) -> Option<Int> {
  when value is {
    Some(d) -> Some(builtin.un_i_data(d))
    None -> None
  }
}

fn pow10(n: Int) -> Int {
  if n <= 0 {
    1
  } else {
    10 * pow10(n - 1)
  }
}

// -------------------------------------------------------------- lookup

/// The datum of the first reference input that carries the feed's token and
/// holds a datum for this feed. Fails if there is none, so a missing feed can
/// never read as a price.
///
/// A Charli3 feed is an NFT: one UTxO carries it. Orcfax marks each fact
/// statement with one shared token (the fact-statement policy, empty name), so
/// facts for several feeds, and several facts for one feed, can sit in the
/// reference inputs together; the statement's feed id picks the feed. Among
/// facts for the same feed, the builder chooses by which ones it carries (the
/// ledger sorts reference inputs), and the freshness rules bound that choice
/// (see `spec/coral.md`).
pub fn feed_datum(self: Transaction, feed: Feed) -> Data {
  expect Some(datum) = first_feed_datum(self.reference_inputs, feed)
  datum
}

fn first_feed_datum(inputs: List<Input>, feed: Feed) -> Option<Data> {
  when inputs is {
    [] -> None
    [i, ..rest] ->
      if assets.quantity_of(i.output.value, feed.token.policy, feed.token.name) > 0 {
        when i.output.datum is {
          InlineDatum(d) ->
            if names_feed(d, feed) {
              Some(d)
            } else {
              first_feed_datum(rest, feed)
            }
          _ -> first_feed_datum(rest, feed)
        }
      } else {
        first_feed_datum(rest, feed)
      }
  }
}

/// Whether a datum carrying the feed's token belongs to this feed: an Orcfax
/// fact must name the feed's id; a Charli3 NFT carries one feed only.
fn names_feed(datum: Data, feed: Feed) -> Bool {
  when feed.layout is {
    Charli3 { .. } -> True
    Orcfax { feed_id } ->
      if datum is d: OrcfaxDatum {
        d.statement.feed_id == feed_id
      } else {
        False
      }
  }
}

pub fn read_feed(self: Transaction, feed: Feed) -> Reading {
  let datum = feed_datum(self, feed)
  when feed.layout is {
    Charli3 { entry } -> decode_charli3(datum, entry)
    Orcfax { feed_id } -> decode_orcfax(datum, feed_id)
  }
}

/// A reading is fresh at `upper` (the transaction's upper validity bound,
/// the latest moment it can be valid) when it is at most `max_age` old
/// then, was not created after it, and has not expired.
pub fn is_fresh(reading: Reading, upper: Int, max_age: Int) -> Bool {
  and {
    reading.created <= upper,
    reading.created + max_age >= upper,
    when reading.expiry is {
      Some(e) -> upper <= e
      None -> True
    },
  }
}

/// One source's USD price, failing unless all its feeds are fresh and were
/// created after `after`.
pub fn source_price(
  self: Transaction,
  source: PriceSource,
  upper: Int,
  max_age: Int,
  after: Int,
) -> Rational {
  let primary = read_feed(self, source.primary)
  expect is_fresh(primary, upper, max_age) && primary.created > after
  when source.quote is {
    None -> primary.price
    Some(quote_feed) -> {
      let quote = read_feed(self, quote_feed)
      expect is_fresh(quote, upper, max_age) && quote.created > after
      pricing.mul(primary.price, quote.price)
    }
  }
}

/// The asset's two source prices, which must agree within `tolerance_bps`.
/// Returns `(low, high)`.
pub fn quorum(
  self: Transaction,
  asset: PricedAsset,
  upper: Int,
  max_age: Int,
  tolerance_bps: Int,
) -> (Rational, Rational) {
  quorum_since(self, asset, upper, max_age, tolerance_bps, -1)
}

/// `quorum`, from readings all created after `after` (POSIX ms).
pub fn quorum_since(
  self: Transaction,
  asset: PricedAsset,
  upper: Int,
  max_age: Int,
  tolerance_bps: Int,
  after: Int,
) -> (Rational, Rational) {
  expect [a, b] = asset.sources
  let pa = source_price(self, a, upper, max_age, after)
  let pb = source_price(self, b, upper, max_age, after)
  expect pricing.is_valid(pa) && pricing.is_valid(pb)
  expect pricing.agree(pa, pb, tolerance_bps)
  (pricing.min(pa, pb), pricing.max(pa, pb))
}
