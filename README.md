<p><img src="brand/coral-lockup.png" alt="Coral" width="260"></p>

# Coral

[![ci](https://github.com/UEddy/Coral/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/UEddy/Coral/actions/workflows/ci.yml)

Automatic depeg protection for Cardano stablecoins.

![Your stablecoins step aside when they lose their peg.](brand/social-card.png)

Coral is a spender for the [contracts-library](https://github.com/input-output-hk/contracts-library-aiken) smart wallet. You set a depeg line for each stablecoin you hold. When a coin's two price sources, which share no feed with each other, both put it at or below that line, anyone can swap it out of your wallet for a healthy stablecoin, in limited amounts, at a price the wallet's own contract checks. Below a floor you set, it stops selling and leaves the decision to you. The healthy coin is paid to you in the same transaction. You can still withdraw at any time.

Built for the Cardano DevX Hackathon 2026. This is unaudited hackathon code running on preprod. Do not use it with real funds.

**Pitch:** [`pitch/coral-pitch.pdf`](pitch/coral-pitch.pdf) (source `pitch/deck.html`, render with `node pitch/render.cjs`).

**Start here:** `just frontend` runs the web app against preprod ([Run it](#run-it)). The deployed addresses are under [Preprod deployment](#preprod-deployment), the depeg I ran on chain under [A depeg, run on preprod](#a-depeg-run-on-preprod), and the rules, invariants and threat model in [`spec/coral.md`](spec/coral.md).

## Who it's for

- **DAO and project treasuries, and funds holding stablecoins on Cardano.** They need it first: nobody watches a screen all weekend, and a large exit through a thin pool can lose more than the depeg itself.
- **Keepers.** Anyone who runs the open keeper earns the swap discount, less the protocol fee, for doing the selling.
- **Retail holders, later,** through wallet integrations. Any holder can use it today, but early revenue does not depend on them.

The business model is a yearly fee (0.30% of the guarded balance in the pitch) that treasuries pay for a keeper that is always online with haven coins ready. The open keeper stays available to anyone; the paid keeper is a service level, not a permission. Coral is not an exchange, an insurer or a custodian. Your coins stay in your own smart wallet until a swap pays you for them.

## Team

Team name: **Eddy**

| Member | GitHub |
|---|---|
| UEddy | [github.com/UEddy](https://github.com/UEddy) |

## Why I built it

Cardano stablecoins have depegged several times. USDA fell to $0.945 in January 2026, DJED to $0.967 in November 2026, and USDA dipped again to $0.962 this month. Holders find out after the fact. A stop-loss order needs a centralised exchange, a bot with your keys, or someone awake at the right hour.

Trading in a hurry costs money too. In November 2025 a holder swapped ADA into USDA through a pool of about $1.9 million and lost more than $6 million to slippage. With about $56 to 59 million in Cardano stablecoins in total, one large exit made all at once can do more damage than the depeg. Coral leaves early, in slices, at a price two sources agree on.

The name comes from reefs, which break waves before they reach the shore. The full story is in [STORY.md](STORY.md).

## How Coral works

A guarded wallet is a contracts-library smart wallet with `coral_guard` registered in its `spenders`. The wallet runs the guard (as a withdraw-0 script) on each spend. Its owner signs as normal and the guard steps aside. Anyone else can act only in this order, and only on these terms:

1. **Arm.** Both price sources, on readings no older than one window, agree within 1% and put the coin at or below the owner's line. Nothing leaves the wallet. The arm time is recorded as the latest time the transaction could land.
2. **Wait.** The arm delay must pass, and the oracles must publish again: a swap is priced only from readings made after the arm and no older than one window. The haven coin's readings may be no older than one window either. The reading that armed can never sell, and one reading can price at most one window's share.
3. **Swap out** (`Evacuate` in the spec). Only the armed coin leaves, up to a set share of the balance per window, and only while both sources price it at or above the owner's floor (half the line in the demo; the guard accepts no floor under 10% of the line). Below the floor, Coral stops selling and the owner decides. The owner's harbor address receives a healthy stablecoin, priced at the cautious rate (the coin going out at the higher of the two sources, the coin coming in at the lower, and never above $1), less a discount for the keeper that starts at 0.5% and grows to 3% the longer the depeg lasts.
4. **Disarm.** Both sources show the coin above the line again, on readings made after the arm, and swaps stop. An old healthy reading cannot stop the clock mid-slide.

Keepers earn that discount, so they have a reason to watch. On each swap the keeper also pays a protocol fee, a share of the payout (0.1% in the demo) sent to the operator in the same transaction. The owner sets that rate in the wallet's config (0 turns the fee off); the contract enforces the rate set, rounds it up so a swap split into dust still pays it, and caps its rate at the minimum discount, so the owner's payout does not change and the fee, in the haven coin, never exceeds the keeper's discount (by more than one unit of rounding). The fee output, like the payout, also carries the 1.5 ADA a ledger output needs, which the keeper provides. The demo uses an **open keeper**: a member key whose signing key is published in the code, so anyone can run the keeper and the contract alone decides what it may do. A keeper needs the haven coin to pay with; on preprod the demo USDM comes only from the operator, while with a real haven coin anyone who holds it can keep.

**Who keeps, and what it risks.** A keeper pays out a healthy coin and takes the depegged one, so it carries that coin until it sells it or the peg returns. The discount is its pay for that risk. A keeper that resells at once earns the discount less the pool's slippage and fee; in the replay's thin-pool comparison below, each swap is capped at what a keeper could resell there within its discount, so those figures assume no keeper holds inventory. A keeper that can wait out the dip, such as a market maker, a treasury that already holds the haven coin, or the coin's issuer, can take larger slices and keep more of the discount.

The full rules, invariants and threat model are in [`spec/coral.md`](spec/coral.md).

## What is new here

Coral turns a wallet's spending rule into a conditional right to trade. The wallet's owner can do anything. A stranger can do one thing: swap out a coin the owner named, for a coin the owner named, in a limited amount, at a price the wallet computes, while two oracles agree that the coin has lost its peg and stays above the owner's floor. The stranger brings the healthy coin, and the owner is paid in the same transaction, or nothing happens. Depeg protection is the first use; the same rule shape could serve a take-profit or a rebalance.

**How this differs from automation on other chains.** On Ethereum, smart-wallet automation (DeFi Saver's, for example, or a Safe module run through Gelato) has an approved bot or an executor network call a strategy contract, which checks a condition and then trades through a DEX or a lending protocol for the wallet. Coral has no executor list and no DEX call. Because a Cardano transaction lists its inputs, outputs and oracle readings (as reference inputs) up front, the guard checks the whole trade, payout included, before any coin leaves. A keeper that loses a race to the wallet's UTxO pays nothing: the ledger rejects a transaction whose input is already spent before any script runs. The open keeper key is public, so the contract, not a list of approved bots, decides who may act.

**What a keeper earns.** Per swap, a keeper pays the transaction fee (0.72 ADA for the first swap of the preprod run) and hands over the 3 ADA that the payout and fee outputs carry, about 3.7 ADA in all, or roughly $1.50 at $0.40 per ADA. At the opening 0.5% discount, less the 0.1% demo fee, a slice must be worth about $370 before keeping pays; at the full 3%, about $50. The keeper also carries the depegged coin until it sells it or the peg returns, and the discount pays for that risk. The replay below caps each swap at what a keeper could resell in its modelled pool within its discount, so its results assume a keeper that holds no inventory.

**How it makes money.** The paid product is the keeper service under [Who it's for](#who-its-for). The protocol fee is opt-in: the owner sets the rate, and 0 turns it off.

## Five real depegs, replayed

`just -f off-chain/Justfile replay` runs the guard's own arithmetic over hourly price history for five incidents, holding 100,000 coins. It uses slower settings than the preprod demo, closer to what a treasury would choose: a 1-hour arm delay, at most 33% of the balance per hour, and a discount that grows from 0.5% to 3% over 6 hours. Results with the depeg line at $0.90:

| Incident | Low | Hold | Coral |
|---|---|---|---|
| UST collapse, May 2022 | $0.050 | $15,707 | $76,116 |
| USDC after SVB, March 2023 | $0.805 | $100,003 | $100,003 |
| USDA, January 2026 | $0.945 | $99,973 | $99,973 |
| DJED, November 2026 | $0.967 | $108,357 | $108,357 |
| USDA, December 2026 | $0.962 | $100,157 | $100,157 |

The replay sets the lowest floor the guard accepts, 10% of the line; it changes one figure, UST at 6 million coins in the thin pool. A floor at half the line would change only the UST rows: most for the better (through UST at the $0.90 line Coral would end with $76,304 instead of $76,116), but at 6 million coins in the thin pool for the worse (27.3% instead of 29.2%). A higher line protects more in a collapse and costs more when the coin recovers. At $0.97 Coral keeps $85,975 through UST but gives up $5,515 in the January USDA depeg and $11,642 in the USDC depeg, because it swapped out before the recovery.

**Choosing your line.** On these five incidents, a line at $0.90 ended level with holding in each depeg that recovered and kept 76% through UST. A line at $0.97 kept 86% through UST but gave up 5.5% in the January USDA depeg and 11.6% in the USDC one. A higher line buys earlier protection with losses on false alarms; a lower one waits longer. The floor (half the line in the demo) is the price below which you would rather decide yourself than sell.

**Against a stop-loss, slippage decides.** A stop-loss that sells the whole balance at the first close at or below $0.97 with no slippage keeps more than Coral in UST, USDC and the January USDA depeg. On Cardano, no slippage is not on offer. Put both through one constant-product pool holding $1.9 million at $1 (the size of the USDA pool in the November 2025 swap, 0.3% fee). The stop-loss sells in one swap. A fairer rival is a timed sale: the same trigger, then a third of the starting balance at each of three hourly closes, with no arm delay, no second source and no stop on a recovery. Coral's keeper takes only what it can resell there within its discount. End value as a share of the start, stop-loss / timed sale / Coral, all at the $0.97 line (Coral in bold where it swapped and beat both):

| Incident | 100,000 coins | 1,000,000 coins |
|---|---|---|
| UST collapse, May 2022 | 84.5% / 90.3% / 82.1% | 46.2% / 69.7% / **71.7%** |
| USDC after SVB, March 2023 | 84.4% / 86.1% / **89.3%** | 46.1% / 66.8% / **95.4%** |
| USDA, January 2026 | 86.4% / 93.1% / **94.2%** | 47.0% / 71.6% / **95.4%** |
| DJED, November 2026 | 87.5% / 93.5% / 108.4% (no swap) | 47.4% / 71.9% / 108.4% (no swap) |
| USDA, December 2026 | 87.4% / 93.7% / 100.2% (no swap) | 47.4% / 72.0% / 100.2% (no swap) |

In this table, Coral loses only through UST at 100,000 coins, where selling sooner paid off: both the stop-loss (84.5%) and the timed sale (90.3%) beat its 82.1%. In the [full results](off-chain/replay/RESULTS.md) it also keeps more at 10,000 coins in UST, USDC and the January USDA depeg, where the pool barely moves the price, and through UST at 6 million coins. In the DJED and December USDA rows Coral never swapped, so its figure is simply what holding kept. With no slippage at all, it keeps more than Coral in the same three incidents as the stop-loss.

A thin pool slows Coral down instead of costing the owner. In the DJED and December USDA dips the stop-loss sold near the bottom; Coral's arm delay waited them out. The model returns the pool's price to the market between hourly points, which favours Coral's slices, and ignores other venues a keeper could sell on, which also favours Coral. Coral's other advantage is that it needs no exchange, no custody and no one awake.

The replay assumes both oracle sources report the same price and a keeper takes each allowed swap. Full tables: [`off-chain/replay/RESULTS.md`](off-chain/replay/RESULTS.md). Sources (Coinbase, Bitstamp, CoinGecko) and URLs sit in each file under [`off-chain/src/coral/incidents/`](off-chain/src/coral/incidents/).

## Run it

Requirements: [just](https://just.systems), Node.js 22+ and [Aiken](https://aiken-lang.org) 1.1.24 (the version the deployed script hashes were built with). The devnet test also needs the Yaci DevKit CLI (`npm install -g @bloxbean/yaci-devkit`) and Java 21; without them `just test` skips it, unless `CARDANO_INIT_REQUIRE_DEVNET=1` is set. The web app test builds the app and drives the bundle in Chromium through Playwright; without a browser it skips, unless `CORAL_REQUIRE_BROWSER=1` is set. CI sets both.

```bash
just build    # validators → blueprint → off-chain library → web app
just test     # Aiken tests, off-chain tests, web app tests, devnet end-to-end
```

The web app test opens the built app with the chain provider blocked, on a desktop and a phone: it checks that the page renders with no provider, that each step of the preprod run links to its transactions, that the real-oracle panel says when the provider does not answer, and that the replay recomputes when the line, the incident or the pool changes.

The devnet test starts Yaci DevKit, deploys Coral, creates a guarded wallet, then arms, waits, evacuates, disarms and withdraws, and checks that thirteen forbidden transactions are refused: twelve by the guard (among them the owner, as the wallet's admin, rewriting its permissions to drop the guard from the live wallet, a disarm on a healthy reading made before the arm, a swap priced from the readings that armed, a swap that skips the protocol fee, a swap that pays the owner's key under another stake key, a swap below the owner's floor, and a withdrawal signed only by the published open-keeper key, which the precompiled wallet itself accepts as a member), and a deposit of a coin Coral does not watch by the wallet's deposit allow-list. CI runs the same test on a fresh devnet for each push.

### The web app (preprod)

```bash
just frontend    # http://localhost:5173, against preprod
```

It reads preprod through Koios with no key. To use your own provider, copy `frontend/.env.example` to `frontend/.env.local` and set `VITE_PROVIDER` (`koios` or `blockfrost`) and `VITE_PROVIDER_API_KEY`. Connect a CIP-30 wallet set to preprod to run the keeper or, with the owner's key, withdraw from the demo wallet. The page also reads the real Charli3 ADA/USD output and Orcfax's preprod facts, the way the guard reads a feed, and says whether the guard would arm on them (today it would not: both are months old).

### The command line

Set `CARDANO_NETWORK=preprod` in the root `.env` and copy `off-chain/.env.example` to `off-chain/.env.local`. To use your own endpoint, such as a Demeter Blockfrost or Koios URL, set `PROVIDER` and `PROVIDER_URL` there (the web app reads `VITE_PROVIDER` and `VITE_PROVIDER_URL`). Each command signs with the wallet in `MNEMONIC`, and each role needs its own test wallet, so set `MNEMONIC` for the role you are playing (for example `MNEMONIC="..." just -f off-chain/Justfile keeper`).

On preprod, against the deployment in this repository, any funded test wallet can read the state and run the keeper:

```bash
just -f off-chain/Justfile status
just -f off-chain/Justfile keeper                   # arm, wait, swap out or disarm, as the guard allows
just -f off-chain/Justfile oracles                  # the real Charli3 and Orcfax outputs on preprod, and whether the guard would arm on them
```

The keeper pays the owner in demo USDM, so its wallet needs some. Only the operator can mint demo coins. Each demo feed moves only with the key that holds it: on preprod the operator holds the Charli3-style feeds and a second key the Orcfax-style ones.

To run the whole flow yourself, start a local devnet (`just -f devnet/Justfile dev`) or delete `off-chain/src/deployments/preprod.json` locally, then:

```bash
just -f off-chain/Justfile demo-deploy              # operator: demo coins, price feeds, reference scripts
just -f off-chain/Justfile fund <owner address> 1000 1000 0 100   # operator: demo USDA and DJED, and 100 ADA for the reference scripts
just -f off-chain/Justfile fund <keeper address> 0 0 1000     # operator: demo USDM to the keeper
just -f off-chain/Justfile feeds-split <second key address>  # operator, optional: hand the Orcfax-style feeds to a second key
just -f off-chain/Justfile wallet-create 1000 1000  # owner: a guarded wallet holding demo USDA and DJED
just -f off-chain/Justfile market 0.90 1 1          # each feed key: move the feeds it holds, USDA to $0.90
just -f off-chain/Justfile keeper                   # keeper: arms USDA
# wait for the arm delay (2 minutes), then publish a reading made after the arm
just -f off-chain/Justfile market 0.90 1 1          # each feed key again
just -f off-chain/Justfile keeper                   # keeper: swaps out one window's share
just -f off-chain/Justfile withdraw DJED 100        # owner
```

The owner must differ from the operator: the operator receives the protocol fee, the owner receives the payouts, and the guard refuses a config whose fee recipient is also the harbor. If `wallet-create` stops partway (for example, short of a coin or of ADA for the reference script), top the owner up and run it again: it mints the wallet if no wallet exists yet and publishes the guard script if that is missing.

## Preprod deployment

Deployed on 13 Dec 2026. The record is [`off-chain/src/deployments/preprod.json`](off-chain/src/deployments/preprod.json); `just -f off-chain/Justfile addresses` prints this table from it, plus the second feed key's row (in the roles table below) and the reference-script outpoints.

| Script | Hash / policy ID | Address |
|---|---|---|
| `coral_guard`: withdraw-0 spender (script hash, reward address) | `c2114dc18634368305723bb727571c8bd70257297f967814df7c2ab8` | `stake_test17rppznwpsc6rdqc9wgamwf6hrj9awqjh99lev7q5ma7z4wqgxan0y` |
| Smart wallet (contracts-library): script hash and wallet NFT policy | `d59c7c238f3cab39dc98f241359e2452db27292060d5279e2d7f35b2` | `addr_test1wr2eclpr3u72kwwunreyzdv7y3fdkfefypsd2fu794lntvsrcxnds` |
| Members Settings (contracts-library): policy | `9c2da8371b0e992e295f237f55b72c7a9497c7f8fb869a636dadd49a` | `addr_test1wzwzm2phrv8fjt3ftu3h74dh93aff978lracdxnrdkkafxstavv8g` |
| Deposit allow-list (contracts-library `asset_deposit_allow_list`): depositor (script hash, reward address) | `c581bf0c7d0f1b96b99f842ba389446b2e1cbeec2f66265100f079ae` | `stake_test17rzcr0cv0583h94en7zzhgufg34ju897ashkvfj3qrc8ntslejxwz` |
| `mock_stable`: demo USDA, DJED, USDM (policy; its address holds the reference scripts) | `460d917b532cef5c560e9dced4f9db0f17b35a5ad4f3c4feb9663973` | `addr_test1wprqmytm2vkw7hzkp6wua48emv830v66tt208387h9nrjucxps6m5` |
| `coral_feed`: demo price feed NFTs (policy; the Charli3-style feeds sit at the operator's enterprise address) | `a560e6fcc3c190fe0d4a35b21bfc6f097ab08821eacb0b40a31f8423` | `addr_test1vqr098q37rysdwu8qa7qxsrue4rmy569n6rwfq8v2fm2uwc5v5l2q` |

Four separate test keys play four roles:

| Role | Key hash | Address |
|---|---|---|
| Operator: deploys the demo coins and feeds, publishes the Charli3-style prices, receives the protocol fee (at its enterprise address `addr_test1vqr098…5v5l2q`, the same key without a stake part) | `06f29c11f0c906bb87077c03407ccd47b253459e86e480ec5276ae3b` | `addr_test1qqr098q37rysdwu8qa7qxsrue4rmy569n6rwfq8v2fm2uwlu7gst0yqkc9zxa7ed73eca9w5xz9g9fm92j7rlcgw8a0s8arkjw` |
| Owner: owns the guarded wallet and receives each payout | `541826a665e646f13a870613ad8f331328cad11862d1fc57e10d1190` | `addr_test1qp2psf4xvhnyduf6surp8tv0xvfj3jk3rp3drlzhuyx3rypxh6w7evqjg28p420htmavzf4se4g3jv34d4v8rhczguws5lh4yq` |
| Keeper: pays the haven coin and fees, co-signs with the public open-keeper key | `2c6d04f8261f78e8a93332b42931e74d910c45190caeb30b5dafb1f6` | `addr_test1qqkx6p8cyc0h369fxvetg2f3uaxezrz9ryx2avcttkhmra364g4hewzyxvpz686khmphcwytjml95csesq0du3k40djqcerlkt` |
| Second feed key (oracle B in the code and the workflow): publishes the Orcfax-style demo feeds, which sit at its enterprise address `addr_test1vrj3f8…zue53` | `e5149cd674198f46cd16f94e6ac59621e2334389a996a7c72f819789` | `addr_test1qrj3f8xkwsvc73kdzmu5u6k9jcs7yv6r3x5edf7897qe0zw02vh8wdetsd2tpfzn2ttcx2fpc552lcfd4v6nh8gr5susrrh5ke` |

Earlier wallets are recorded in [`preprod-v1.json`](off-chain/src/deployments/preprod-v1.json), [`preprod-v2.json`](off-chain/src/deployments/preprod-v2.json), [`preprod-v3.json`](off-chain/src/deployments/preprod-v3.json), [`preprod-v4.json`](off-chain/src/deployments/preprod-v4.json), [`preprod-v5.json`](off-chain/src/deployments/preprod-v5.json), [`preprod-v6.json`](off-chain/src/deployments/preprod-v6.json), [`preprod-v7.json`](off-chain/src/deployments/preprod-v7.json), [`preprod-v8.json`](off-chain/src/deployments/preprod-v8.json) and [`preprod-v9.json`](off-chain/src/deployments/preprod-v9.json). The v3 wallet was deployed from a stale local build, so its guard missed the latest fixes. The v4 guard let one oracle publish both arm and price the swaps; v5 required readings made after the arm and added the protocol fee. v6 also required both payees to be keys, refused ADA as a watched coin or haven on chain, held the haven's readings to one window, and read Charli3 datums without a precision key as 6 decimals, as the Charli3 ADA/USD feed on preprod publishes them. v7 added the owner's price floor and rounded the protocol fee up. v8 valued the haven at no more than $1, so an inflated haven price cannot shrink a payout, and its run used a separate key for each price source. v9 armed only on readings no older than one window, disarmed only on readings made after the arm (so an old healthy reading cannot stop the clock mid-slide), and refused an owner's floor under 10% of the line. v10, the current wallet, finds an Orcfax fact by its feed id among facts that share one token, and pays the harbor at its full address, stake part included. `preprod.json` now records the deployed script hashes, and a test (run in CI) fails when a fresh build of this commit differs from them.

### A depeg, run on preprod

The demo wallet held 1,000 test USDA and 500 test DJED, with its depeg line at $0.97 and the owner's floor at half the line, $0.485. Two feed keys, one per price source (the operator for the Charli3-style source, a second key for the Orcfax-style one), moved the demo USDA feeds; the keeper key (co-signing with the public open-keeper key) did the rest. Each payout went to the owner's address. The run had two phases.

**A depeg to $0.90.** A first crash to $0.40 ([`77efdc938d…`](https://preprod.cardanoscan.io/transaction/77efdc938dc568251d0aaba20eb7966a65f4801f672b5efcc3175e67bb4fb609) and [`5d60ad96fd…`](https://preprod.cardanoscan.io/transaction/5d60ad96fd58534ab417c6f5eb510caa6ec19bee674a64097ebff08197382ece), published again in [`b8bd1b1742…`](https://preprod.cardanoscan.io/transaction/b8bd1b1742b080ed703a2270486fe35f86d4f734e91dd95760242d3d903b21d0) and [`80c3d47d64…`](https://preprod.cardanoscan.io/transaction/80c3d47d64e186feee9dc950b5ce3bd60dc48ff521fcbc445f41025173753331)) armed nothing: the keeper's arm never reached the chain, because the provider timed out. The feeds then moved up to $0.90 and the keeper armed on those readings.

| Step | What the guard allowed | Transaction |
|---|---|---|
| USDA moves up to $0.90 | both sources updated, each by its own key (operator, then the second feed key) | [`715a7b68d4…`](https://preprod.cardanoscan.io/transaction/715a7b68d4b255194aa22030d137424fac0c602b033f7496d3df067f7210e8d7) and [`718ef90a7a…`](https://preprod.cardanoscan.io/transaction/718ef90a7a53f34b0e711e00e6663fa3978814c297904b120659c8839bebf0d5) |
| Arm | both sources below the line, on readings under 10 minutes old; nothing leaves | [`c7377597d3…`](https://preprod.cardanoscan.io/transaction/c7377597d3430307bc5c4d0aaa0c6207fb4b4c9dfa2fd657cb9913624e2a90a0) |
| Readings after the arm | both keys republish $0.90 after the arm delay | [`aab44115fc…`](https://preprod.cardanoscan.io/transaction/aab44115fcc6351adea5350b35a92352b04b90a4d51e0767005647f093f50cb6) and [`e87989ec64…`](https://preprod.cardanoscan.io/transaction/e87989ec64a45fec05e50891c4efc2eb65cab5e17aa98775bc1d35be7ee4f7d1) |
| Swap out 500 USDA | at least 446.625 USDM to the owner, 0.446625 USDM protocol fee to the operator (discount 0.75%) | [`b261b908cc…`](https://preprod.cardanoscan.io/transaction/b261b908ccb097f75059da2837dfa74453437ace7cb19b8e7f29e734f65cf9a1) |
| Swap out 250 USDA | half of what was left, at least 220.8375 USDM to the owner, 0.220838 USDM protocol fee to the operator (discount 1.85%) | [`ec23a8d68d…`](https://preprod.cardanoscan.io/transaction/ec23a8d68d76bd3b4b632420be7f8c6c5a983d618cd5c7976bbe505f7f9e108f) |
| Swap out 125 USDA | half again, at least 109.27125 USDM to the owner, 0.109272 USDM protocol fee to the operator (discount 2.87%) | [`2411a881e3…`](https://preprod.cardanoscan.io/transaction/2411a881e3d15e4bcf70c4dd22c872fd86086f4e47c17a60f949d1a8ba376b78) |
| USDA back to $1 | both sources updated after the arm | [`266cb3bef1…`](https://preprod.cardanoscan.io/transaction/266cb3bef1a94f59def728b3931c7340b6491ca354f041a24b4296ff5ebdd443) and [`4768d57713…`](https://preprod.cardanoscan.io/transaction/4768d577131a93ce6beab05497cab429637049574ec225c1af85d3d49c2d4899) |
| Disarm | both sources above the line, on readings made after the arm | [`cb6753b221…`](https://preprod.cardanoscan.io/transaction/cb6753b22108147e5b0422cca533d748548666f4237f0a18d19407010b6e882a) |
| Owner withdraws 100 DJED | owner signature; the guard steps aside | [`558f926146…`](https://preprod.cardanoscan.io/transaction/558f926146b90522e2f0db9480266c615adb6d305b24701c8ccea84362d32e0f) |

The arm delay was 2 minutes and each window 10 minutes. Each swap was priced from a reading made after the arm and no more than 10 minutes old (the haven coin's readings no older either), so each feed key republished the $0.90 price 7 times after the arm. Each swap opened a new window at its own upper validity bound, and the next could come no sooner than 10 minutes later, while the discount rose from 0.75% to 2.87% over the 30-minute auction. The keeper paid 0.1% of each payout to the operator as the protocol fee, rounded up (0.220838 USDM on a 220.8375 USDM payout).

**A crash below the floor.** With 125 USDA left in the wallet, both sources fell to $0.40. A first try at this phase stalled: both keys published $0.40 at 04:40 ([`1b16708d74…`](https://preprod.cardanoscan.io/transaction/1b16708d74f58b7f6313ff840d82506e9cbc51eba7561950b0d27a442d1b3934) and [`db674ba041…`](https://preprod.cardanoscan.io/transaction/db674ba041a1c8bff0fa6817626e4b0f10ef0ce528a0de386f891f9bea6c25a0)), but the scheduled feed refresh on GitHub set the Charli3-style feed back to $1 a minute later ([`f681b9bff1…`](https://preprod.cardanoscan.io/transaction/f681b9bff1aeb90c8b5a1aa556f40ab1a32210246a0e12d010cd6d1255f8017d)). The sources disagreed, so nothing armed, and by the time the operator published $0.40 again the Orcfax-style reading was more than one window old, so the keeper would not arm on it either. Both keys then published $0.40 once more, as in the table. The keeper armed, and after the arm both keys published $0.40 again: fresh readings made after the arm, but under the floor, so the keeper waited and sold nothing. When the price came back to $1, the keeper disarmed on readings made after the arm.

| Step | What the guard allowed | Transaction |
|---|---|---|
| USDA crashes to $0.40 | both sources updated, each by its own key | [`1a88cc0db6…`](https://preprod.cardanoscan.io/transaction/1a88cc0db6fa3fdb04c3af33c9ef54be139f446c76b57a9941f467a5c5a3b8ba) and [`3e175ee49d…`](https://preprod.cardanoscan.io/transaction/3e175ee49d5362477934c3837267d6002ccab5076247c55885f54eac68f4714e) |
| Arm | both sources below the line; nothing leaves | [`b213d88d26…`](https://preprod.cardanoscan.io/transaction/b213d88d26ad6e090b30a7f91a38da978c2eb0177275c28bd233ed1136811bb6) |
| Readings after the arm, below the owner's floor | both keys republish $0.40, under the $0.485 floor; the keeper waited and swapped nothing | [`075f3cc1ab…`](https://preprod.cardanoscan.io/transaction/075f3cc1ab7bd3217461d2c07ed0b5d02b88ec648a4f8d229f5b960cf1bb8a23) and [`2b5bdd9b8c…`](https://preprod.cardanoscan.io/transaction/2b5bdd9b8ceb49ddd2c3f9bb8f2791e7814e8fbe75ffdc41c0e3d55809fda7b9) |
| USDA back to $1 | both sources updated after the arm | [`ce84d1b089…`](https://preprod.cardanoscan.io/transaction/ce84d1b0899e9be36f504e4318388ec8565284a2d2dcd3626ab45dbfbcefbc5e) and [`509182163a…`](https://preprod.cardanoscan.io/transaction/509182163a53f55fcb27bc0a77bf42275245e4da752b2d3941fbf8aa3e864406) |
| Disarm | both sources above the line, on readings made after the arm | [`263cebd266…`](https://preprod.cardanoscan.io/transaction/263cebd266c11400ce39eaa043e0f43829285984254a3a1595e35f77f5782e31) |

Setup: the operator funded the owner with 1,000 test USDA, 500 test DJED and 150 ADA for the reference scripts in one transaction [`8094baefe9…`](https://preprod.cardanoscan.io/transaction/8094baefe91eb8941b476e4137d5841067598dd919bf2409f13230dfc5b6a4e1); the keeper kept its coins from the v6 run (funded in [`8e1c042652…`](https://preprod.cardanoscan.io/transaction/8e1c042652c16cec6e4fb7645c1e92772eea66a897fcdc024caad40db80dcb79)). The demo feeds were split between the two keys during the v8 setup: the operator funded the second feed key in [`1b6507583d…`](https://preprod.cardanoscan.io/transaction/1b6507583dc4273dfed67ac3a387c962d04d9f9542c3940afa9002c77d85288e) and handed it the Orcfax-style feeds in [`d3698feed9…`](https://preprod.cardanoscan.io/transaction/d3698feed96d31d04f5e801949d09abc9cb778accb00bf37ceab01fb4d07e7a0). Settings and wallet reference script [`9e5dd2da05…`](https://preprod.cardanoscan.io/transaction/9e5dd2da0545d3388e154000be70a4ccd868924ecbaaee7a0d1d754bdb39cffe), the wallet mint with the guard (inline) and the deposit allow-list registered [`e5b0b36a29…`](https://preprod.cardanoscan.io/transaction/e5b0b36a29caca5a933103efbb13ba8b649ba839382af1fb2723d2a33882f05b), then the guard reference script [`43faf14c88…`](https://preprod.cardanoscan.io/transaction/43faf14c8866944d13d1b6caf2619f0513e8de8b31dd5a4bfb87c54695da676c). The demo coins and feeds were deployed earlier in [`db5589cefa…`](https://preprod.cardanoscan.io/transaction/db5589cefa8432daecc9773ece33a781de6daa7e399f892342a464948f4e9df5).

## Repository layout

```
on-chain/    Aiken: coral_guard, coral_feed, mock_stable, lib/coral (pricing, oracle, guard) and tests
off-chain/   MeshJS: encoders, a bigint mirror of the on-chain pricing, transaction parts, client, keeper, CLI, replay
frontend/    Vite + React web app on preprod
brand/       logo mark, lockup and social card
pitch/       pitch deck (PDF and its HTML source)
devnet/      Yaci DevKit local chain and smoke test
blueprint/   CIP-57 blueprint written by the on-chain build (plutus.json)
spec/        Coral specification and threat model
```

## What is new and what is reused

New in this repository: the `coral_guard`, `coral_feed` and `mock_stable` validators and their tests; the off-chain encoders, pricing mirror, transaction builders, keeper, CLI and replay; the incident data set; and the web app.

Reused, all open source:

- [cardano-init](https://github.com/input-output-hk/cardano-init) generated the project skeleton, Justfiles and devnet wiring (first commit).
- [contracts-library-aiken](https://github.com/input-output-hk/contracts-library-aiken) v0.2.0 and [@contracts-library/meshjs](https://www.npmjs.com/package/@contracts-library/meshjs) v0.2.0: the smart wallet, members Settings and withdraw-0 conventions Coral plugs into. These validators ship precompiled and are not in Coral's blueprint.
- [Aiken](https://aiken-lang.org) with [aiken-lang/stdlib](https://github.com/aiken-lang/stdlib) and [aiken-lang/fuzz](https://github.com/aiken-lang/fuzz).
- [MeshJS](https://meshjs.dev) for transaction building.
- [Yaci DevKit](https://devkit.yaci.xyz) for the local devnet.
- [Koios](https://koios.rest) and [Blockfrost](https://blockfrost.io) as chain providers.
- React, Vite, Bricolage Grotesque and Public Sans (via Fontsource) for the web app.

The price feed datums follow the Charli3 and Orcfax layouts; the demo feeds are mock instances of those layouts on preprod, not live oracle feeds.

## Limits

- Unaudited. contracts-library is pre-release, and its script hashes may change between v0.x versions.
- The demo feeds are mocks of the Charli3 and Orcfax layouts. Since v8 the two sources answer to two keys: the operator publishes the Charli3-style feeds and a second key the Orcfax-style ones, so moving a coin's price on both takes both keys. Both keys are still mine, and the hourly feed workflow holds both as repository secrets, and the operator also mints the demo coins, haven included; a real haven's issuer would not run an oracle. Two colluding sources could sell down to the owner's floor (half the line in the demo; the guard accepts no floor under 10% of the line), one window's share at a time (at the demo's 50% per 10 minutes, about 98% of the balance in an hour), and no lower: the haven is valued at no more than $1. In production the two sources should come from different providers. A mainnet version must read real Charli3 and Orcfax outputs. On preprod today neither has a fresh reading (Charli3 ADA/USD last updated in December 2025; Orcfax's preprod fact-statement address has held no facts since April 2026), so the demo cannot use them. The guard does read the real Charli3 ADA/USD datum and three real Orcfax preprod facts (tests use their bytes).
- Feeds are matched by token. Whoever controls a feed's token controls its price. A Charli3 feed is an NFT; Orcfax marks all its facts with one token, so the guard (since v10) reads the fact whose statement names the feed id. Among several fresh facts for one feed the keeper chooses which to carry; the guard's rules (readings no older than one window to arm or swap, made after the arm to disarm or swap) limit what an older one can do.
- A systemic depeg of all the havens at once leaves nothing to swap into.
- A keeper picks each swap's validity range, up to `max_validity` (2 minutes in the demo), and the window that a swap opens starts at that swap's upper bound. A long range can push the next window later, so `max_validity` should stay short.
- Anyone can deposit ADA or a watched coin, so a stream of tiny deposits can contend for the wallet UTxO and delay a keeper. It cannot move funds out.
- See the threat model in [`spec/coral.md`](spec/coral.md) for the rest.

## License

Apache-2.0: see [`LICENSE`](LICENSE). The on-chain package declares the same in `on-chain/aiken.toml`.
