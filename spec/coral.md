# Coral: specification

Coral is automatic depeg protection for stablecoins held in a
[contracts-library](https://github.com/input-output-hk/contracts-library-aiken) smart
wallet. You register it as a spender of your wallet and name the coins it
watches, each with a depeg line, plus one or more haven coins. If a watched
coin's two price sources, which share no feed with each other, both put it at or below its line, anyone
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
| Oracle operators | the feed tokens | publish prices (Charli3 and Orcfax layouts) |
| Harbor | the harbor address, whose payment part is a key (normally the owner's address) | receives the haven coin |
| Fee recipient | the `fee_to` credential, a key (the operator's, in the demo) | receives the protocol fee |

## Assets

- **Wallet NFT** (smart-wallet policy). It marks the wallet UTxO. The library
  mints it and Coral does not touch it.
- **Watched coins**: stablecoins the guard protects (6 decimals in the demo).
- **Haven coins**: coins the guard pays out in. A coin cannot be both.
- **Feed tokens**: a feed is the reference input that holds its token. A
  Charli3 feed has its own NFT; Orcfax marks all its facts with one token,
  and the guard picks the fact whose statement names the feed id. In the
  demo the feeds come from `coral_feed`, a one-shot policy that mints one NFT
  per feed in one transaction, and the test coins come from
  `mock_stable` (operator-signed mint).

## How it composes with the smart wallet

The smart wallet (contracts-library-aiken v0.2.0) runs each script in its
datum's `spenders` map on each `Spend`, as a withdraw-0. It also requires:

- `m`-of-`n` member signatures, where the members live in a Settings UTxO
  read as a reference input;
- a continuation output that keeps the NFT and the address, holds no more
  value than the input, and has the same spender and depositor keys.

It runs each script in the datum's `depositors` map on each `Deposit` in the
same way.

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
  Preallocating means Coral never adds entries later. The datum's size can
  still change a little, because integer fields such as `armed_at` take more
  CBOR bytes as they grow. The deposit at mint carries enough ADA for that.
- **Deposits**: the wallet's only depositor is the library's
  `asset_deposit_allow_list`, listing the watched coins. A deposit may bring
  in ADA and those coins, nothing else. Without it, a stranger could deposit
  junk tokens until the wallet output's minimum ADA exceeds what it holds,
  and each later `Arm` would fail on the ledger's minimum-UTxO rule. The
  library script also requires its own `Data` to stay the canonical `0` on
  both sides of a deposit (`reference_withdraw`), so a depositor cannot grow
  the datum either.
- **Leaving**: the guard's stake credential may be unregistered (which runs
  `publish` with `UnregisterCredential`) only when the wallet closes: its NFT
  burns in the same transaction. Without this, an admin `UpdatePermissions`
  could drop Coral from a live wallet. The open-keeper key would still be a
  member, so anyone could then spend the wallet with that published key
  alone. An earlier version also allowed it when the credential was
  registered again in the same transaction; a legacy registration certificate
  (which runs no script) made that a way out, so it was removed. To change
  the guard's parameters, the owner withdraws, closes the wallet and opens a
  new one.

### Composition hazards (stated, not enforced)

- Spenders are AND-composed. Another spender with stricter rules (for example
  a lovelace limit, or a recipient allow-list that leaves out keepers) can
  silently block evacuation. The demo wallet has Coral as its only spender.
- Depositing more of a watched coin in the middle of a window does not raise that window's allowance, because the
  allowance is fixed by `window_base`. It does raise the next window's.

## Parameters (`GuardConfig`, applied to the script)

| Field | Meaning | Demo |
|---|---|---|
| `owner` | credential that may do anything | owner key |
| `harbor` | address the harbor output must pay, matched in full (payment and stake parts); its payment part is a key, never a script | owner's address |
| `watched` | `List<PricedAsset>`: asset, `scale` (10^decimals), two `PriceSource`s, `threshold` (USD) | USDA, DJED at $0.97 |
| `havens` | `List<PricedAsset>`: same shape; `threshold` is the line below which a haven is unhealthy | USDM at $0.99 |
| `arm_delay` | ms from the arm to the first possible evacuation | 120 s (CLI), 10 s (test) |
| `max_validity` | longest validity window a keeper transaction may have | 2 min |
| `max_feed_age` | how old a reading may be at the transaction's upper validity bound | 1 h |
| `tolerance_bps` | how far the two sources may disagree | 100 (1%) |
| `fill_bps`, `fill_window` | share of the window-start balance that may leave per window | 50% per 10 min |
| `discount_min_bps`, `discount_max_bps`, `auction_len` | Dutch auction: discount goes linearly from min to max over `auction_len` | 0.5% → 3% over 30 min |
| `fee_bps`, `fee_to` | protocol fee: the keeper pays `fee_bps` of the haven coin owed to `fee_to` (a key, never a script), on top of the harbor payout, rounded up; at most `discount_min_bps`, 0 for none | 10 (0.1%) to the operator |
| `floor_bps` | owner's price floor, in bps of each watched coin's line: a swap needs both sources at or above `threshold × floor_bps / 10000`; below it Coral stops selling and the owner decides. From 1000 (10% of the line, `min_floor_bps`) to 9999: the floor cannot be turned off | 5000 (half the line: $0.485) |

The script is also parameterised by the wallet's script credential and wallet
token name, so a guard serves one wallet only.

A `PriceSource` is a `primary` feed with an optional `quote` feed whose price
it is multiplied by. This lets a COIN/ADA feed be turned into COIN/USD with an
ADA/USD feed (Orcfax publishes CER pairs against ADA).

### Feed layouts

- **Charli3** (`Charli3 { entry }`): `Constr 0 [ … Constr 2 [ Map {0: price,
  1: created_ms, 2: expiry_ms, 3: precision} ] … ]`. Price is
  `price / 10^precision`. The `entry`-th `Constr 2` item is read. Keys 0–2 are
  required. Precision must be at most 18; when key 3 is absent it is 6, as
  on the Charli3 ADA/USD feed on preprod (last updated December 2025), whose datums omit it. A test
  decodes a real datum from that feed ($0.40774, December 2025).
- **Orcfax** (`Orcfax { feed_id }`): a CER `RationalDatum`:
  `Constr 0 [ Constr 0 [feed_id, created_ms, Constr 0 [num, denom]], context ]`.
  The feed id must match and `denom > 0`. A test decodes a real Orcfax datum
  copied from Orcfax's documentation.

**Finding a feed.** The guard reads the first reference input that carries
the feed's token and holds a datum for this feed. A Charli3 feed is an NFT,
so one UTxO carries it. Orcfax marks all its fact statements with one token
(on preprod: the fact-statement policy `fa0f8722…05f7`, empty name), so facts
for several feeds, and several facts for one feed, can sit in the reference
inputs together: a fact counts only if its statement names the feed id. Among
facts for the same feed, the builder chooses by which ones it carries (the
ledger sorts reference inputs); the freshness rules below bound that choice.
The off-chain `pickFeed` carries the newest. Tests in `guard.test.ak` use
three real facts from the Orcfax preprod fact-statement address (April 2026):
two for `CER/LQ-ADA/3` and one for `CER/ADA-USD/3`, all under the shared
token. The guard reads the ADA/USD fact behind the other two, prices a coin
from two facts under one token, and fails when no fact names the feed.

The guard does not check Orcfax's fact-statement pointer (FSP) itself: the
owner puts the fact-statement policy in the config, so a later Orcfax policy
needs a new config.

A reading is **fresh** at the transaction's upper validity bound `u` when
`created ≤ u ≤ created + max_feed_age` and, for Charli3, `u ≤ expiry`.

Each action holds some readings to a stricter test:

- **Arm:** the watched coin's readings are no older than
  `min(max_feed_age, fill_window)` at `u`, so an old reading from earlier in a
  dip cannot start the clock after the coin has recovered.
- **Disarm:** the watched coin's readings were created after the arm
  (`created > armed_at`), so a healthy reading from before the dip cannot
  stop the clock while the coin is still below its line.
- **Evacuate:** the watched coin's readings were created after the arm and
  are no older than `min(max_feed_age, fill_window)` at `u`. The haven's
  readings are no older than `min(max_feed_age, fill_window)` either, because
  the owner is paid in the haven at that price; they may predate the arm.

### Quorum

Each asset needs exactly two sources, both fresh. Their prices `pa` and `pb`
must agree: `|pa − pb| ≤ tolerance × min(pa, pb)`. The quorum is
`(low, high) = (min, max)`.

- A watched coin is **impaired** when `high ≤ threshold`: even the higher
  source is at or below the line.
- It has **recovered** when `low > threshold`.
- A haven is **healthy** when `threshold ≤ low`.

One forged, stale or lagging source can therefore neither arm nor evacuate.

`config_valid` (checked at registration) also requires the two sources of an
asset to be independent: no feed token, primary or quote, may appear in both.
A shared ADA/USD quote, for example, would let one feed move both prices. Since all Orcfax facts share one token, a coin cannot take both sources from Orcfax: the check refuses it, as it should, since one network would then move both. A coin may appear only once across `watched` and `havens`, and none may be
ADA: the wallet's own ADA pays its minimum-UTxO, so a swap or payout in ADA
would compete with it. The harbor's payment part and `fee_to` must be keys. Each payout
carries the wallet input as its inline datum, and a Plutus script expecting
its own datum type could never spend it.

## State (`WatchState`, per watched coin)

`armed_at` (0 = idle), `window_start`, `window_base`, `filled`.

## Redeemer (`GuardAction`) and rules

Each keeper action requires a finite validity window `[lower, upper]` with
`upper − lower ≤ max_validity`. It may change only its own state entry,
exactly as stated below.

### `OwnerAction`

- The owner credential is authorized (the library's `is_authorized`: a key
  signs, or the script withdraws).
- The next state is well formed: one entry per watched coin.

### `Arm { watch_ix }`

- The entry is idle (`armed_at == 0`), or its arm has expired:
  `lower > armed_at + arm_delay + 2 × auction_len`.
- The coin is impaired, on readings no older than one `fill_window`.
- Zero outflow: the continuation holds exactly the input's value.
- Next `armed_at = upper`. This is the latest time the transaction could be
  valid, so a keeper cannot backdate the clock. The rate-limit fields are kept.

An arm expires so that one left behind after a recovery (nobody is paid to
disarm) cannot be reused for a later dip. Reusing it would skip the arm delay
and open the auction at its largest discount. A coin still impaired after
expiry is re-armed, which restarts the delay and the auction.

### `Disarm { watch_ix }`

- The entry is armed.
- The coin has recovered, on readings made after the arm.
- Zero outflow.
- Next `armed_at = 0`.

### `Evacuate { watch_ix, haven_ix, harbor_out_ix }`

1. The entry is armed, `lower ≥ armed_at + arm_delay`, and the arm has not
   expired: `upper ≤ armed_at + arm_delay + 2 × auction_len`.
2. The watched coin is impaired (`whi = high`) on readings all made after
   the arm and no older than one `fill_window` (see the freshness rules above), and the haven
   is healthy (`hlo = low`) on readings no older than one `fill_window`. Both watched readings are at or
   above the owner's floor: `threshold × floor_bps / 10000 ≤ wlo`. The readings that armed can never price a swap,
   so a swap needs a second oracle publish, and one publish prices at most one
   window.
3. The only value leaving the wallet is `q > 0` of the watched coin. Lovelace
   and all other assets are unchanged.
4. **Rate limit.** If `lower ≥ window_start + fill_window`, a new window
   starts at `upper` (the latest time this transaction could land), its base is the wallet's balance of the coin, and
   `filled = q`. Otherwise `filled += q`. It is required that
   `filled × 10000 ≤ window_base × fill_bps`. Opening at `upper` and testing
   against `lower` means two windows' worth can never leave within one
   `fill_window` of real time, whatever validity ranges a keeper picks.
5. **Price.** `d = discount(lower − (armed_at + arm_delay))` and
      `owed = ceil(q × whi × scale_H × (10000 − d) / (hp × scale_I × 10000))`,
   with `owed > 0` and `hp = min(hlo, 1)`. The impaired coin is priced at its
   higher source and the haven at its lower one, never above $1, so rounding,
   disagreement and an inflated haven price all favour the owner.
6. **Harbor.** Output `harbor_out_ix` pays exactly the `harbor` address,
   payment and stake parts.
   It holds at least `owed` of the haven coin, and its inline datum is the
   wallet input's `OutputReference`. The datum tag stops one payout from
   being counted for two wallets in one transaction.
7. **Protocol fee.** With `fee = ceil(owed × fee_bps / 10000) > 0`, some
   output pays the `fee_to` payment credential at least `fee` of the haven
   coin, with the same inline datum tag. `fee_to` must differ from the harbor's payment part,
   so one output cannot count as both.
8. The entry becomes `{armed_at, window_start, window_base, filled}` as
   computed above.

The keeper keeps the `q` impaired coins and pays the haven coin from its own
wallet: `owed` to the harbor and `fee` to the protocol. Its profit is the
discount less the fee, which is why someone has a reason to run the keeper.
The owner's payout does not change with the fee. Because `fee_bps ≤
discount_min_bps`, the fee is at most the keeper's discount, rounded up to a
whole unit. Rounding up means a swap split into dust still pays the fee.

## Open keeper

The members list must hold verification-key hashes, and the threshold must be
at least 1. So a "permissionless keeper" is a published key: the sha-256 of
`coral/open-keeper/v1`. Its hash is `2879def065a949a3ae94299259f995887469c45a52c87df36f14d441`;
see `OPEN_KEEPER` in `off-chain/src/coral/client.ts`. Because it is a
member, it satisfies the wallet's signature check. Anything else the
transaction does is checked by Coral's withdraw-0 against the rules above.
Never send funds to the open-keeper key's addresses.

## Vetted list (off-chain: `off-chain/src/coral/stables.ts`)

An owner picks the watched coins and havens from a vetted list, not any
token. The list is off-chain policy for the setup step: the guard's
parameters and rules do not change, and it still checks each spend on its own.
`wallet-create` and the web app's wallet setup form refuse coins the list
rejects; the form also refuses a guarded coin as the payout coin.

A coin passes when:

1. **Two sources.** At least two providers publish a live price for it in a
   layout the guard reads (Charli3 or Orcfax today). A provider counts once,
   since its feeds can move together.
2. **Issuer.** Its issuer is still issuing it; a coin being wound down is refused.
3. **Pool.** Its deepest pool a keeper can resell into holds at least
   $250,000. The list also shows what a keeper can resell per swap at the full
   discount: the largest `q` with `(1 − fee)·x/(x + q) ≥ 1 − discount_max`, for
   `x` coins on the coin's side of a constant-product pool. Preprod has no real
   pools; the demo keeper holds the haven coin, so this check is skipped there.

A haven must pass too, come from another issuer than the watched coin, and not
share its ADA collateral: two coins backed by ADA fall together.

On mainnet (checked 17 December 2026) no coin passes. Charli3 no longer
operates oracle feeds, which leaves Orcfax as the only provider in a layout the
guard reads; its mainnet list prices ADA-USDM, ADA-USDA, ADA-iUSD and ADA-DJED
from DEX pools, and has no USDCx feed. USDM and USDA clear the issuer and pool
checks; DJED shuts down on 31 December 2026. A second source needs a provider
whose layout the guard can decode, such as Pyth, which is a validator change.

## Transactions (off-chain: `off-chain/src/coral/client.ts`)

| Transaction | Signers | Notes |
|---|---|---|
| Demo deploy | operator | mint 3 test coins; mint 7 feed NFTs (seed-gated); lock each feed with its datum at the operator's enterprise address |
| Demo add stables | operator | mint test USDC and USDT under the same coin policy; mint 4 feed NFTs under a second, seed-gated feed policy (the first is one-shot); Charli3-style feeds to the operator's feed address, Orcfax-style ones to the second feed key's address; they share the first set's Orcfax ADA/USD feed |
| Feeds split | operator | move the four Orcfax-style feeds to a second key's enterprise address (once) |
| Feed update | operator; second feed key | each key spends and re-creates the feeds it holds with a new datum |
| Setup | owner | launch the members Settings (spends seed A); park the wallet script as a reference script |
| Mint wallet | owner | spend seed B; mint the wallet NFT; stake-register the guard (runs `publish`; the guard script is inline) and the deposit allow-list; wallet output with the idle state and the first deposit |
| Publish guard | owner | park the guard script as a reference script for the keepers' transactions |
| Deposit | anyone | the library's deposit; the deposit allow-list runs as a withdraw-0, no spender runs |
| Arm / Disarm / Evacuate | keeper + open-keeper key | wallet spend (members check), guard withdraw-0, Settings and feed reference inputs |
| Owner withdrawal | owner | `OwnerAction` |

Reference scripts are parked at the `mock_stable` script address. That script
only has a `mint` handler, so nothing there can ever be spent.

## Invariants

1. Arm and Disarm move no value.
2. An evacuation moves only the impaired coin, never more than
   `fill_bps` of the window's base per window.
3. Each evacuated unit is paid for, in the same transaction, at or above
      the guard's conservative price less at most `discount_max_bps`, and only
      while both sources price the coin at or above the owner's floor. The haven
   is valued at no more than $1, so in haven coins the owner receives at least
   `q × floor × (1 − discount_max)` (scaled), whatever the sources say.
4. Nothing happens on one source's word: arming and evacuating need both
   sources fresh, in agreement and impaired, and disarming needs both
   recovered on readings made after the arm. An evacuation also needs the
   haven healthy on both of its sources at most one `fill_window` old, and readings of the watched coin
   made after the arm and no older than one `fill_window`: one publish cannot
   both arm and sell, nor sell for more than one window.
5. The clock cannot be backdated, and the discount cannot be claimed early
   (both use the window bounds against the keeper). An arm cannot outlive
   `arm_delay + 2 × auction_len`.
6. The owner can always leave (`OwnerAction`).
7. Coral cannot be removed from a live wallet; its credential unregisters
   only when the wallet NFT burns in the same transaction.
8. A deposit brings in only ADA and the watched coins.
9. The harbor's payment part and the fee recipient are keys, neither is the wallet
   itself, and the protocol fee is paid by the keeper, never by the owner.

Each invariant has named negative tests in `on-chain/lib/coral/guard.test.ak`
(129 tests, 7 of them property-based, one of them over whole Evacuate
transactions). Ten more, in `on-chain/validators/coral_guard.ak`, go through
the compiled `coral_guard` handlers. With the pricing and feed-policy tests
that makes 149 on-chain tests, plus thirteen refusals in the devnet
end-to-end test.

## Threat model

| Threat | Mitigation | Residual |
|---|---|---|
| A forged or compromised feed | a coin's two sources, which share no feed token with each other, must agree and both show impairment | both sources compromised at once can sell down to the owner's floor (half the line in the demo, never under 10% of the line), one window's share at a time: at the demo's 50% per 10-minute window that is about 98% of the balance in an hour, at the floor price less the discount; the demo's two sources answer to two keys, both held by one person; the feed workflow uses only the operator's |
| Both sources report a collapse that is false, or real but past saving | below `floor_bps` of the line on either source, no swap: the owner decides | between the floor and the line, Coral sells as configured |
| Two haven sources report the haven far above $1, shrinking the payout while the watched coin stays above the floor | the haven is priced at `min(hlo, 1)`: a reading above the peg buys the keeper nothing | colluding haven sources can still call an unhealthy haven healthy |
| A keeper splits a swap into dust so the protocol fee rounds to 0 | the fee rounds up, so a swap with `fee_bps > 0` pays at least one unit | none found |
| Two "sources" share a feed (for example the same ADA/USD quote) | `config_valid` refuses a config whose two sources share any feed token | two feeds run by the same party; the owner picks the sources |
| A stale feed during a fast move | `max_feed_age`, Charli3 expiry, freshness at the upper bound | the feeds' own update latency |
| One oracle publish both arms and feeds the swaps, so the arm delay never forces a second look | a swap's watched-coin readings must be created after `armed_at` | a compromised source that publishes twice |
| A reading from early in a depeg prices swaps long after a recovery | swap readings may be at most `min(max_feed_age, fill_window)` old: one reading prices at most one window | up to one window's allowance on a reading that is out of date |
| A stale haven price overpays or underpays the owner | the haven's readings are held to the same one-window age | the haven's own move within one window |
| The harbor or the fee recipient is the wallet's own address, stranding payouts there | `publish` refuses a config whose `harbor` or `fee_to` is the wallet credential | none found |
| ADA configured as a watched coin or a haven, so swaps compete with the wallet's minimum-UTxO | `config_valid` refuses an empty policy id, and the off-chain setup refuses it first | none found |
| A script harbor or fee recipient that cannot spend an output carrying the wallet-input datum, stranding payouts | `config_valid` requires both to be keys | none found |
| A Charli3 datum without the precision key read as whole units, pricing a coin a million times too high | precision defaults to 6, matching the Charli3 ADA/USD feed on preprod; a test decodes a real preprod datum | a feed that omits key 3 with another precision |
| A keeper counts one output as both the payout and the fee | `config_valid` requires `fee_to` to differ from the harbor's payment part; both outputs carry the wallet input tag | none found |
| A keeper backdates the arm, or claims a later discount | `armed_at = upper`; discount computed from `lower` | none found |
| A keeper drains the wallet | rate limit per window; only the impaired coin; payment enforced | a full drain at fair price over several windows during a true depeg is the intended behaviour |
| A keeper picks validity ranges so two windows fit in one `fill_window` | a new window opens at `upper` and is tested against `lower` | none found |
| A keeper picks a long validity range to push the next window later | `upper − lower ≤ max_validity` (2 minutes in the demo) | a delay of up to `max_validity` per window; keep it short |
| A stale arm, left after a recovery, is used for a later dip at the largest discount | arms expire after `arm_delay + 2 × auction_len`; a fresh arm restarts the delay | an arm can be reused within its lifetime if the coin dips again |
| A griefer stops the clock during a slide with an old reading from before the dip (a feed that keeps several readings, as Orcfax publishes facts), restarting the arm delay and the auction | `Disarm` needs readings made after the arm; `Arm` needs readings no older than one `fill_window` | none found |
| The owner sets no floor, so two colluding sources at a price near zero sell the balance for almost nothing | `config_valid` requires `floor_bps ≥ 1000` (10% of the line) | between the floor and the line, two colluding sources can still sell at their price |
| The admin removes Coral from a live wallet, leaving the open key as a member | `publish` refuses `UnregisterCredential` unless the wallet NFT burns, even with a re-registration in the same transaction | the owner can still change the Settings members (see below) |
| A watcher registers the guard's stake credential first (a legacy certificate runs no script), so the mint's registration fails | the guard's parameters (wallet, owner, harbor, feeds, thresholds) appear on chain first in the mint itself | the parameters are not secret: anyone who guesses them (the demo defaults, say) can compute the hash, and the deposit allow-list's hash follows from the wallet and the watched coins; a front-run costs the attacker a 2 ADA deposit and the owner a new setup with one parameter changed |
| The deployed scripts drift from the code (built from a stale blueprint) | `deployments/preprod.json` records the deployed hashes; a test fails when a fresh build differs, and the CLI refuses to act | none found |
| A stranger deposits junk tokens until `Arm` fails the minimum-UTxO rule | the deposit allow-list admits only ADA and the watched coins | a large deposit of a watched coin raises the next window's allowance |
| A stream of small deposits contends for the wallet UTxO and delays keepers | none on chain; a keeper retries on the new UTxO | a delay, not a loss; the attacker pays a fee per deposit |
| A keeper carries an Orcfax fact for another feed under the shared token, or an older fact for the right feed | a fact counts only if its statement names the feed id; any fact used must be fresh (one window for arms and swaps) | among fresh facts for one feed, the keeper picks; the gap is at most one window of price movement |
| A keeper pays the harbor's payment key under its own stake key, taking the payout's staking rights | the harbor output must match the whole `harbor` address, stake part included | none found |
| A keeper pays one harbor output for two wallets | harbor datum = this wallet's input reference | none found |
| A haven depegs too | haven must be healthy on both sources at evacuation | systemic depeg of all havens |
| No keeper shows up (no liquidity) | discount rises to `discount_max_bps`; anyone can run the bot | a stall, not a loss |
| Owner key lost | out of scope (the library's admin/close flows) | — |
| Another spender blocks evacuation | documented composition hazard | owner's configuration |
| Settings members changed to remove the open key | requires the owner's Settings authority and `apply_delay` | owner's choice |

## Status

This is hackathon code: unaudited, with contracts-library v0.x (pre-release).
Do not hold real value in it.
