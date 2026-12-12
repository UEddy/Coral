# Coral: specification

Coral is automatic depeg protection for stablecoins held in a
[ContractsLibrary](https://github.com/input-output-hk/contracts-library) smart
wallet. You register it as a spender of your wallet and name the coins it
watches, each with a depeg line, plus one or more haven coins. If two
independent price sources both put a watched coin at or below its line, anyone
can start a clock. Once the clock runs out, anyone can swap the impaired coin
out of the wallet in limited amounts. In the same transaction they must pay
your harbor address in a healthy haven coin. The guard sets the price: the
conservative oracle price minus a small discount that grows over time.

Nobody needs to trust the keeper. The keeper key is public (see *Open
keeper*), so the validator alone decides what a keeper may do.

Source: `on-chain/validators/coral_guard.ak` and `on-chain/lib/coral/*.ak`.
Off-chain mirror: `off-chain/src/coral/*.ts`.

## Actors

| Actor | Holds | Can do |
|---|---|---|
| Owner | the owner credential (a key, or a script authorized the library's way) | anything: `OwnerAction` passes whatever the wallet spends, as long as the guard's state stays well formed |
| Keeper | any wallet, plus the published open-keeper key | arm, disarm and evacuate, only on the terms below |
| Oracle operators | the feed NFTs | publish prices (Charli3 and Orcfax layouts) |
| Harbor | the harbor credential (normally the owner's key) | receives the haven coin |

## Assets

- **Wallet NFT** (smart-wallet policy). It marks the wallet UTxO. The library
  mints it and Coral does not touch it.
- **Watched coins**: stablecoins the guard protects (6 decimals in the demo).
- **Haven coins**: coins the guard pays out in. A coin cannot be both.
- **Feed NFTs**: one per price feed. A feed is the reference input that holds
  its NFT. In the demo they come from `coral_feed`, a one-shot policy that
  mints all of them in one transaction, and the test coins come from
  `mock_stable` (operator-signed mint).

## How it composes with the smart wallet

The smart wallet (contracts-library-aiken v0.2.0) runs every script in its
datum's `spenders` map on each `Spend`, as a withdraw-0. It also requires:

- `m`-of-`n` member signatures, where the members live in a Settings UTxO
  read as a reference input;
- a continuation output that keeps the NFT and the address, holds no more
  value than the input, and has the same spender and depositor keys.

Coral is one of those spenders. Its state (a `List<WatchState>`, one entry per
watched coin) is its `Data` in the wallet datum, so the wallet carries it from
spend to spend.

Coral needs exactly these things from the wallet:

- **Members**: the owner and the open-keeper key, threshold 1. The members
  Settings uses the library's untyped Settings validator (`WalletConfig` has
  two fields).
- **Registration**: the guard's `publish` handler accepts the stake
  registration only if its parameters pass `config_valid` and the wallet
  output holds the preallocated idle state (one idle entry per watched coin).
  Preallocating means the datum never grows, so a later `Spend` never needs
  extra ADA for a larger min-UTxO.

### Composition hazards (stated, not enforced)

- Spenders are AND-composed. Another spender with stricter rules (for example
  a lovelace limit, or a recipient allow-list that leaves out keepers) can
  silently block evacuation. The demo wallet has Coral as its only spender.
- The guard does not restrict deposits. Depositing more of a watched coin in
  the middle of a window does not raise that window's allowance, because the
  allowance is fixed by `window_base`. It does raise the next window's.

## Parameters (`GuardConfig`, applied to the script)

| Field | Meaning | Demo |
|---|---|---|
| `owner` | credential that may do anything | owner key |
| `harbor` | payment credential the harbor output must pay | owner key |
| `watched` | `List<PricedAsset>`: asset, `scale` (10^decimals), two `PriceSource`s, `threshold` (USD) | USDA, DJED at $0.97 |
| `havens` | `List<PricedAsset>`: same shape; `threshold` is the floor below which a haven is unhealthy | USDM at $0.99 |
| `arm_delay` | ms from the arm to the first possible evacuation | 120 s (CLI), 10 s (test) |
| `max_validity` | longest validity window a keeper transaction may have | 10 min |
| `max_feed_age` | how old a reading may be at the window's upper bound | 1 h |
| `tolerance_bps` | how far the two sources may disagree | 100 (1%) |
| `fill_bps`, `fill_window` | share of the window-start balance that may leave per window | 50% per 10 min |
| `discount_min_bps`, `discount_max_bps`, `auction_len` | Dutch auction: discount goes linearly from min to max over `auction_len` | 0.5% → 3% over 30 min |

The script is also parameterised by the wallet's script credential and wallet
token name, so a guard serves one wallet only.

A `PriceSource` is a `primary` feed with an optional `quote` feed whose price
it is multiplied by. This lets a COIN/ADA feed be turned into COIN/USD with an
ADA/USD feed (Orcfax publishes CER pairs against ADA).

### Feed layouts

- **Charli3** (`Charli3 { entry }`): `Constr 0 [ … Constr 2 [ Map {0: price,
  1: created_ms, 2: expiry_ms, 3: precision} ] … ]`. Price is
  `price / 10^precision`. The `entry`-th `Constr 2` item is read. Keys 0–2 are
  required. Precision defaults to 0 and must be at most 18.
- **Orcfax** (`Orcfax { feed_id }`): a CER `RationalDatum`:
  `Constr 0 [ Constr 0 [feed_id, created_ms, Constr 0 [num, denom]], context ]`.
  The feed id must match and `denom > 0`. A test decodes a real Orcfax datum
  copied from Orcfax's documentation.

A reading is **fresh** at the window's upper bound `u` when
`created ≤ u ≤ created + max_feed_age` and, for Charli3, `u ≤ expiry`.

### Quorum

Each asset needs exactly two sources, both fresh. Their prices `pa` and `pb`
must agree: `|pa − pb| ≤ tolerance × min(pa, pb)`. The quorum is
`(low, high) = (min, max)`.

- A watched coin is **impaired** when `high ≤ threshold`: even the higher
  source is at or below the line.
- It has **recovered** when `low > threshold`.
- A haven is **healthy** when `threshold ≤ low`.

One forged, stale or lagging source can therefore neither arm nor evacuate.

## State (`WatchState`, per watched coin)

`armed_at` (0 = idle), `window_start`, `window_base`, `filled`.

## Redeemer (`GuardAction`) and rules

Every keeper action requires a finite validity window `[lower, upper]` with
`upper − lower ≤ max_validity`. It may change only its own state entry,
exactly as stated below.

### `OwnerAction`

- The owner credential is authorized (the library's `is_authorized`: a key
  signs, or the script withdraws).
- The next state is well formed: one entry per watched coin.

### `Arm { watch_ix }`

- The entry is idle (`armed_at == 0`).
- The coin is impaired.
- Zero outflow: the continuation holds exactly the input's value.
- Next `armed_at = upper`. This is the latest time the transaction could be
  valid, so a keeper cannot backdate the clock.

### `Disarm { watch_ix }`

- The entry is armed.
- The coin has recovered.
- Zero outflow.
- Next `armed_at = 0`.

### `Evacuate { watch_ix, haven_ix, harbor_out_ix }`

1. The entry is armed and `lower ≥ armed_at + arm_delay`.
2. The watched coin is impaired (`whi = high`) and the haven is healthy
   (`hlo = low`).
3. The only value leaving the wallet is `q > 0` of the watched coin. Lovelace
   and every other asset are unchanged.
4. **Rate limit.** If `lower ≥ window_start + fill_window`, a new window
   starts at `lower`, its base is the wallet's balance of the coin, and
   `filled = q`. Otherwise `filled += q`. It is required that
   `filled × 10000 ≤ window_base × fill_bps`.
5. **Price.** `d = discount(lower − (armed_at + arm_delay))` and
   `owed = ceil(q × whi × scale_H × (10000 − d) / (hlo × scale_I × 10000))`,
   with `owed > 0`. The impaired coin is priced at its higher source and the
   haven at its lower one, so rounding and disagreement favour the owner.
6. **Harbor.** Output `harbor_out_ix` pays the `harbor` payment credential.
   It holds at least `owed` of the haven coin, and its inline datum is the
   wallet input's `OutputReference`. The datum tag stops one payout from
   being counted for two wallets in one transaction.
7. The entry becomes `{armed_at, window_start, window_base, filled}` as
   computed above.

The keeper keeps the `q` impaired coins and pays the haven coin from its own
wallet. Its profit is the discount, which is why someone has a reason to run
the keeper.

## Open keeper

The members list must hold verification-key hashes, and the threshold must be
at least 1. So a "permissionless keeper" is a published key: the sha-256 of
`coral/open-keeper/v1`. Its hash is `2879def065a949a3ae94299259f995887469c45a52c87df36f14d441`;
see `OPEN_KEEPER` in `off-chain/src/coral/client.ts`. Because it is a
member, it satisfies the wallet's signature check. Everything else the
transaction does is checked by Coral's withdraw-0 against the rules above.
Never send funds to the open-keeper key's addresses.

## Transactions (off-chain: `off-chain/src/coral/client.ts`)

| Transaction | Signers | Notes |
|---|---|---|
| Demo deploy | operator | mint 3 test coins; mint 7 feed NFTs (seed-gated); lock each feed with its datum at the operator's enterprise address |
| Feed update | operator | spend and re-create each feed with a new datum |
| Setup 1 | owner | launch the members Settings (spends seed A); park the wallet script as a reference script |
| Setup 1b | owner | park the guard script as a reference script (all three scripts together exceed 16 KB) |
| Mint wallet | owner | spend seed B; mint the wallet NFT; stake-register the guard (runs `publish`); wallet output with the idle state and the first deposit |
| Deposit | anyone | the library's deposit; no spender runs |
| Arm / Disarm / Evacuate | keeper + open-keeper key | wallet spend (members check), guard withdraw-0, Settings and feed reference inputs |
| Owner withdrawal | owner | `OwnerAction` |

Reference scripts are parked at the `mock_stable` script address. That script
only has a `mint` handler, so nothing there can ever be spent.

## Invariants

1. Arm and Disarm move no value.
2. An evacuation moves only the impaired coin, never more than
   `fill_bps` of the window's base per window.
3. Every evacuated unit is paid for, in the same transaction, at or above
   the guard's conservative price less at most `discount_max_bps`.
4. Nothing happens on one source's word: arming and evacuating need both
   sources fresh, in agreement and impaired. An evacuation also needs the
   haven healthy on both of its sources.
5. The clock cannot be backdated, and the discount cannot be claimed early
   (both use the window bounds against the keeper).
6. The owner can always leave (`OwnerAction`).

Each invariant has named negative tests in `on-chain/lib/coral/guard.test.ak`
(50+ unit tests and property tests), plus five refusals in the devnet
end-to-end test.

## Threat model

| Threat | Mitigation | Residual |
|---|---|---|
| A forged or compromised feed | two independent sources must agree and both show impairment | both sources compromised at once |
| A stale feed during a fast move | `max_feed_age`, Charli3 expiry, freshness at the upper bound | the feeds' own update latency |
| A keeper backdates the arm, or claims a later discount | `armed_at = upper`; discount computed from `lower` | none known |
| A keeper drains the wallet | rate limit per window; only the impaired coin; payment enforced | a full drain at fair price over several windows during a true depeg is the intended behaviour |
| A keeper pays one harbor output for two wallets | harbor datum = this wallet's input reference | none known |
| A haven depegs too | haven must be healthy on both sources at evacuation | systemic depeg of every haven |
| No keeper shows up (no liquidity) | discount rises to `discount_max_bps`; anyone can run the bot | a stall, not a loss |
| Owner key lost | out of scope (the library's admin/close flows) | — |
| Another spender blocks evacuation | documented composition hazard | owner's configuration |
| Settings members changed to remove the open key | requires the owner's Settings authority and `apply_delay` | owner's choice |

## Status

This is hackathon code: unaudited, with contracts-library v0.x (pre-release).
Do not hold real value in it.
