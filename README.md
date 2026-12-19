<p><img src="brand/coral-lockup.png" alt="Coral" width="260"></p>

# Coral

[![ci](https://github.com/UEddy/Coral/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/UEddy/Coral/actions/workflows/ci.yml)

Automatic depeg protection for Cardano stablecoins.

![Your stablecoins step aside when they lose their peg.](brand/social-card.png)

Coral is a spender for the [contracts-library](https://github.com/input-output-hk/contracts-library-aiken) smart wallet. You set a depeg line for each stablecoin you hold. When a coin's two price sources, which share no feed with each other, both put it at or below that line, anyone can swap it out of your wallet for a healthy stablecoin, in limited amounts, at a price the wallet's own contract checks. Below a floor you set, it stops selling and leaves the decision to you. The healthy coin is paid to you in the same transaction. You can still withdraw at any time.

Built for the Cardano DevX Hackathon 2026. This is unaudited hackathon code running on preprod. Do not use it with real funds.

**Pitch:** [`pitch/coral-pitch.pdf`](pitch/coral-pitch.pdf) (source `pitch/deck.html`, render with `node pitch/render.cjs`).

**Live app:** [trycoral.vercel.app](https://trycoral.vercel.app), on preprod.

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

**What a keeper earns.** Per swap, a keeper pays the transaction fee (0.72 ADA for the first swap of the preprod run) and hands over the 3 ADA that the payout and fee outputs carry, about 3.7 ADA in all, or roughly $1.50 at $0.40 per ADA. At the opening 0.5% discount, less the 0.1% demo fee, a slice must be worth about $370 before keeping pays; at the full 3%, about $50. Before it can pay, it must hold the haven coin: at the demo's 50% per window, half a guarded balance for the first swap. That inventory is capital rather than cost, and a haven coin's issuer or a market maker already holds it.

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

In this table, Coral loses only through UST at 100,000 coins, where selling sooner paid off: both the stop-loss (84.5%) and the timed sale (90.3%) beat its 82.1%. In the [full results](off-chain/replay/RESULTS.md) the timed sale also keeps more than Coral at 10,000 coins in UST, USDC and the January USDA depeg, where the pool barely moves the price, and through UST at 6 million coins. In the DJED and December USDA rows Coral never swapped, so its figure is simply what holding kept. With no slippage at all, the stop-loss keeps more than Coral in those same three incidents.

A thin pool slows Coral down instead of costing the owner. In the DJED and December USDA dips the stop-loss sold near the bottom; Coral's arm delay waited them out. The model returns the pool's price to the market between hourly points, which favours Coral's slices, and ignores other venues a keeper could sell on, which also favours Coral. Coral's other advantage is that it needs no exchange, no custody and no one awake.

The replay assumes both oracle sources report the same price and a keeper takes each allowed swap. Full tables: [`off-chain/replay/RESULTS.md`](off-chain/replay/RESULTS.md). Sources (Coinbase, Bitstamp, CoinGecko) and URLs sit in each file under [`off-chain/src/coral/incidents/`](off-chain/src/coral/incidents/).

## Run it

Requirements: [just](https://just.systems), Node.js 22+ and [Aiken](https://aiken-lang.org) 1.1.24 (the version the deployed script hashes were built with). `just frontend` alone runs without Aiken: the off-chain library then bundles [`preprod.blueprint.json`](off-chain/src/deployments/preprod.blueprint.json), the blueprint the preprod deployment was built from, and a test checks that it matches a fresh build. The devnet test also needs the Yaci DevKit CLI (`npm install -g @bloxbean/yaci-devkit`) and Java 21; without them `just test` skips it, unless `CARDANO_INIT_REQUIRE_DEVNET=1` is set. The web app test builds the app and drives the bundle in Chromium through Playwright; without a browser it skips, unless `CORAL_REQUIRE_BROWSER=1` is set. CI sets both.

```bash
just build    # validators → blueprint → off-chain library → web app
just test     # Aiken tests, off-chain tests, web app tests, devnet end-to-end
```

The web app test opens the built app with the chain provider blocked, on a desktop and a phone: it checks that the page renders with no provider, that each step of the preprod run links to its transactions, that the real-oracle panel says when the provider does not answer, that the replay recomputes when the line, the incident or the pool changes, and that the wallet setup form offers only the payout coins the vetted list allows.

The devnet test starts Yaci DevKit, deploys Coral, creates a guarded wallet, then arms, waits, evacuates, disarms and withdraws, and checks that thirteen forbidden transactions are refused: twelve by the guard (among them the owner, as the wallet's admin, rewriting its permissions to drop the guard from the live wallet, a disarm on a healthy reading made before the arm, a swap priced from the readings that armed, a swap that skips the protocol fee, a swap that pays the owner's key under another stake key, a swap below the owner's floor, and a withdrawal signed only by the published open-keeper key, which the precompiled wallet itself accepts as a member), and a deposit of a coin Coral does not watch by the wallet's deposit allow-list. CI runs the same test on a fresh devnet for each push.

### The web app (preprod)

```bash
just frontend    # http://localhost:5173, against preprod
```

It reads preprod through Koios with no key, through `/koios` on the same server, because Koios does not reliably send CORS headers. To host it, import the repository on [Vercel](https://vercel.com) with `frontend` as the root directory: [`frontend/vercel.json`](frontend/vercel.json) builds the off-chain library first and forwards `/koios` to Koios. To use your own provider, copy `frontend/.env.example` to `frontend/.env.local` and set `VITE_PROVIDER` (`koios` or `blockfrost`) and `VITE_PROVIDER_API_KEY`. Connect a CIP-30 wallet set to preprod to run the keeper or, with the owner's key, withdraw from the demo wallet. Or set up a guarded wallet of your own under "Guard a wallet of your own": pick the coins to guard, the depeg line, the floor, the coin to be paid in and the share a keeper may swap per window, from the vetted preprod list, then sign the three transactions that `wallet-create` sends (four if your wallet holds a single UTxO). It costs about 82 test ADA, about 69 of it locked for good with the two reference scripts. The wallet's spec stays in the browser's local storage, and the wallet panel then shows it beside the demo wallet, with the keeper and withdrawal actions. On 17 December a wallet set up this way ([settings](https://preprod.cardanoscan.io/transaction/355a954f6da8e230ee4463e466761cc6cee6eaf3fc8b8cfe2fa85cf8426c0c2f), [mint](https://preprod.cardanoscan.io/transaction/c2bfeae1a0380fe699f8d08bf12e77805c5ae0a227fde440c0b1f08bc233d296), [guard script](https://preprod.cardanoscan.io/transaction/8ab60a8ad919dad425e05996a508d21ed2b139ba47037cec947179e7b3269ca0)) took a 50 tUSDA deposit and passed an [owner withdrawal](https://preprod.cardanoscan.io/transaction/066e28e79333c590f39008b80cbdd95ef2ffd48b2fd2d19835629db647b636f0) of 10. The page also reads the real Charli3 ADA/USD output and Orcfax's preprod facts, the way the guard reads a feed, and says whether the guard would arm on them (today it would not: the Charli3 reading is a year old, and Orcfax's preprod address holds no facts). Its last section is the vetted list: which mainnet stablecoins Coral can guard, and what each one lacks.

### The command line

Set `CARDANO_NETWORK=preprod` in the root `.env` and copy `off-chain/.env.example` to `off-chain/.env.local`. To use your own endpoint, such as a Demeter Blockfrost or Koios URL, set `PROVIDER` and `PROVIDER_URL` there (the web app reads `VITE_PROVIDER` and `VITE_PROVIDER_URL`). Each command signs with the wallet in `MNEMONIC`, and each role needs its own test wallet, so set `MNEMONIC` for the role you are playing (for example `MNEMONIC="..." just -f off-chain/Justfile keeper`).

On preprod, against the deployment in this repository, any funded test wallet can read the state and run the keeper:

```bash
just -f off-chain/Justfile status
just -f off-chain/Justfile keeper                   # arm, wait, swap out or disarm, as the guard allows
just -f off-chain/Justfile oracles                  # the real Charli3 and Orcfax outputs on preprod, and whether the guard would arm on them
just -f off-chain/Justfile stables                  # the vetted stablecoins an owner may guard on mainnet, and what each lacks
```

The keeper pays the owner in demo USDM, so its wallet needs some. Only the operator can mint demo coins: to try a swap as the keeper from your own wallet, [open an issue](https://github.com/UEddy/Coral/issues/new) with your preprod address and I will send demo USDM. Arming and disarming need only ADA. Each demo feed moves only with the key that holds it: on preprod the operator holds the Charli3-style feeds and a second key the Orcfax-style ones.

To run the whole flow yourself, start a local devnet (`just -f devnet/Justfile dev`) or delete `off-chain/src/deployments/preprod.json` locally, then:

```bash
just -f off-chain/Justfile demo-deploy              # operator: demo coins, price feeds, reference scripts
just -f off-chain/Justfile fund <owner address> 1000 1000 0 100   # operator: demo USDA and DJED, and 100 ADA for the reference scripts
just -f off-chain/Justfile fund <keeper address> 0 0 1000     # operator: demo USDM to the keeper
just -f off-chain/Justfile feeds-split <second key address>  # operator, optional: hand the Orcfax-style feeds to a second key
just -f off-chain/Justfile demo-add-stables         # operator, optional: add demo USDC and USDT with their own feeds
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
| Second feed key (oracle B in the code): publishes the Orcfax-style demo feeds, which sit at its enterprise address `addr_test1vrj3f8…zue53` | `e5149cd674198f46cd16f94e6ac59621e2334389a996a7c72f819789` | `addr_test1qrj3f8xkwsvc73kdzmu5u6k9jcs7yv6r3x5edf7897qe0zw02vh8wdetsd2tpfzn2ttcx2fpc552lcfd4v6nh8gr5susrrh5ke` |

Earlier wallets are recorded in [`preprod-v1.json`](off-chain/src/deployments/preprod-v1.json), [`preprod-v2.json`](off-chain/src/deployments/preprod-v2.json), [`preprod-v3.json`](off-chain/src/deployments/preprod-v3.json), [`preprod-v4.json`](off-chain/src/deployments/preprod-v4.json), [`preprod-v5.json`](off-chain/src/deployments/preprod-v5.json), [`preprod-v6.json`](off-chain/src/deployments/preprod-v6.json), [`preprod-v7.json`](off-chain/src/deployments/preprod-v7.json), [`preprod-v8.json`](off-chain/src/deployments/preprod-v8.json) and [`preprod-v9.json`](off-chain/src/deployments/preprod-v9.json). The v3 wallet was deployed from a stale local build, so its guard missed the latest fixes. The v4 guard let one oracle publish both arm and price the swaps; v5 required readings made after the arm and added the protocol fee. v6 also required both payees to be keys, refused ADA as a watched coin or haven on chain, held the haven's readings to one window, and read Charli3 datums without a precision key as 6 decimals, as the Charli3 ADA/USD feed on preprod publishes them. v7 added the owner's price floor and rounded the protocol fee up. v8 valued the haven at no more than $1, so an inflated haven price cannot shrink a payout, and its run used a separate key for each price source. v9 armed only on readings no older than one window, disarmed only on readings made after the arm (so an old healthy reading cannot stop the clock mid-slide), and refused an owner's floor under 10% of the line. v10, the current wallet, finds an Orcfax fact by its feed id among facts that share one token, and pays the harbor at its full address, stake part included. `preprod.json` now records the deployed script hashes, and a test (run in CI) fails when a fresh build of this commit differs from them.

### A depeg, run on preprod

The demo wallet held 1,000 test USDA and 500 test DJED, with its depeg line at $0.97 and the owner's floor at half the line, $0.485. Two feed keys, one per price source (the operator for the Charli3-style source, a second key for the Orcfax-style one), moved the demo USDA feeds; the keeper key (co-signing with the public open-keeper key) did the rest. Each payout went to the owner's address. The run had two phases.

**A depeg to $0.90.** Both sources dropped USDA to $0.90 and the keeper armed on those readings.

| Step | What the guard allowed | Transaction |
|---|---|---|
| USDA drops to $0.90 | both sources updated, each by its own key (operator, then the second feed key) | [`26ea7c8774…`](https://preprod.cardanoscan.io/transaction/26ea7c877454f709a4a35fc6235b09d4f95dcc5488b96d0b67384d77f6943412) and [`5a67c0e23e…`](https://preprod.cardanoscan.io/transaction/5a67c0e23e3583f424c94b8f81942ad41bddbf922c94b95bfae983e8fb7c94f6) |
| Arm | both sources below the line, on readings under 10 minutes old; nothing leaves | [`e44bed1360…`](https://preprod.cardanoscan.io/transaction/e44bed13604e1a336fea991668273072fcf55d854ff2c452e2d771f1d70c18e9) |
| Readings after the arm | both keys republish $0.90 after the arm delay (the first of five such pairs) | [`ed02978edd…`](https://preprod.cardanoscan.io/transaction/ed02978edd762f07fce12d7ca5f46a22345feccbf34a9f6b7ff2422bb63d1ccf) and [`3f009cbe9f…`](https://preprod.cardanoscan.io/transaction/3f009cbe9f6ec71fb43aef2078cffefd7cf883156380ff333972ec9a815e08d3) |
| Swap out 500 USDA | at least 446.76 USDM to the owner, 0.44676 USDM protocol fee to the operator (discount 0.72%) | [`d6d2b954d2…`](https://preprod.cardanoscan.io/transaction/d6d2b954d2e7a2ba34f7bde5cb28b4bfe4d503675f32cfb545a43c9fa04af87c) |
| Swap out 250 USDA | half of what was left, at least 221.0625 USDM to the owner, 0.221063 USDM protocol fee to the operator (discount 1.75%) | [`bd507e01d6…`](https://preprod.cardanoscan.io/transaction/bd507e01d6a90f1de519ab7a47d656eb86dc8811f216545d884ec8831e41b575) |
| Swap out 125 USDA | half again, at least 109.40625 USDM to the owner, 0.109407 USDM protocol fee to the operator (discount 2.75%) | [`1d35fdbbe2…`](https://preprod.cardanoscan.io/transaction/1d35fdbbe2f795f5f5696fc2d9f61ea530228cf9c4fd9d6d080f670edf871664) |
| USDA back to $1 | both sources updated after the arm | [`e64628c090…`](https://preprod.cardanoscan.io/transaction/e64628c09092ee64fc327e20eb631201573dff2d75940b6141988c476831c531) and [`e3cf2cb3f6…`](https://preprod.cardanoscan.io/transaction/e3cf2cb3f6e52e05d3dc41b24f0b0f704ef3f9c18bea339a7a53e219a69dd5ae) |
| Disarm | both sources above the line, on readings made after the arm | [`0e655af132…`](https://preprod.cardanoscan.io/transaction/0e655af13213104aa208e59f0d92b45821bbaa199324e8300e8bfd55d74690ef) |
| Owner withdraws 100 DJED | owner signature; the guard steps aside | [`00f99aae9a…`](https://preprod.cardanoscan.io/transaction/00f99aae9a07fa6522df76f8d919bda79418c971fdd6513e6d9b25ee3fb61760) |

The arm delay was 2 minutes and each window 10 minutes. Each swap was priced from a reading made after the arm and no more than 10 minutes old (the haven coin's readings no older either), so each feed key republished the $0.90 price 5 times after the arm. The table links the first of those pairs; the other four are [`b16476a57b…`](https://preprod.cardanoscan.io/transaction/b16476a57b68f62f0ab5410075c621103454642e097730b97f60b8e37fcb651e) and [`572518490e…`](https://preprod.cardanoscan.io/transaction/572518490e9df6e13660ac82196d0e2d3897b952bbc7bdbdf9bc1fdd157ba8cc); [`a5e7d052bd…`](https://preprod.cardanoscan.io/transaction/a5e7d052bd17a2a51aead591aa6b6d967b805184d66966b83a18f5610ecee8a2) and [`4e3f38b1f0…`](https://preprod.cardanoscan.io/transaction/4e3f38b1f02e3490718b44105e7248b983f8dd863dc2237a27a8fab936bf28e7); [`4efa1ce0e4…`](https://preprod.cardanoscan.io/transaction/4efa1ce0e477834b9993eb8f8811828396d297fdf8cc834e30db1aa13f1bf7de) and [`d3bd265a4f…`](https://preprod.cardanoscan.io/transaction/d3bd265a4fafec8a8529334103daf191431900106016920e2fb30d36ce99f81d); [`b938855c44…`](https://preprod.cardanoscan.io/transaction/b938855c44b9c08cd7de6d50e67085aa7544aeb1e50f08db80aca71abaf8e139) and [`df50324132…`](https://preprod.cardanoscan.io/transaction/df5032413273b2a8ba60c0261d7747eec0ce235f1422e04cb223c5f8af4ff270). Each swap opened a new window at its own upper validity bound, and the next could come no sooner than 10 minutes later, while the discount rose from 0.72% to 2.75% over the 30-minute auction. The keeper paid 0.1% of each payout to the operator as the protocol fee, rounded up (0.221063 USDM on a 221.0625 USDM payout).

**A crash below the floor.** With 125 USDA left in the wallet, both sources fell to $0.40. The keeper armed, and after the arm both keys published $0.40 again: fresh readings made after the arm, but under the floor, so the keeper waited and sold nothing. When the price came back to $1, the keeper disarmed on readings made after the arm.

| Step | What the guard allowed | Transaction |
|---|---|---|
| USDA crashes to $0.40 | both sources updated, each by its own key | [`010adb860d…`](https://preprod.cardanoscan.io/transaction/010adb860d1099c7f3a09941877ec9343398fe21fa2e8994cd8c34792f53054e) and [`c34d28f498…`](https://preprod.cardanoscan.io/transaction/c34d28f4980bccf3108b50c5d82fac6f60a41e7c0f0584cb796f7cf637ea9fad) |
| Arm | both sources below the line; nothing leaves | [`30db2511db…`](https://preprod.cardanoscan.io/transaction/30db2511dbe9b5d55ff31368559718010dc553c82655e7d092f4e2fc97029569) |
| Readings after the arm, below the owner's floor | both keys republish $0.40, under the $0.485 floor; the keeper waited and swapped nothing | [`a42864a938…`](https://preprod.cardanoscan.io/transaction/a42864a9381b1b01979fcc40afcf15a94f9fa7ad988c3a58481ae5343ce245e6) and [`205f20dd91…`](https://preprod.cardanoscan.io/transaction/205f20dd912cf14b1da5c58be461950ace5949ddda443208415b372c6c9db7ba) |
| USDA back to $1 | both sources updated after the arm | [`d600e2ac3b…`](https://preprod.cardanoscan.io/transaction/d600e2ac3bda74357e2262a32e7e5ed858ca7ae81768efef93107b49b423ac29) and [`6686014d32…`](https://preprod.cardanoscan.io/transaction/6686014d325eead2c5cd4a4cf2b2fd9b0dfcad99ad01e2cda3133498553a141f) |
| Disarm | both sources above the line, on readings made after the arm | [`093ea322e7…`](https://preprod.cardanoscan.io/transaction/093ea322e76b9697d7f447f88267fc8bfb29cf524559f78550554fcf3563b686) |

Setup: the operator funded the owner with 1,000 test USDA, 500 test DJED and 60 ADA for the wallet deposit and the guard reference script in one transaction [`4b31d9420f…`](https://preprod.cardanoscan.io/transaction/4b31d9420fdb5b42a7c2594c5d76f52a86fd2a0ed411746c8223313b7faf6920), and topped up the second feed key with 40 ADA in [`eb7f5b88a6…`](https://preprod.cardanoscan.io/transaction/eb7f5b88a6c76a61ba8805f91124ada68b3723d5a197e90710948cb8ef976a46); the keeper kept its coins from the v6 run (funded in [`8e1c042652…`](https://preprod.cardanoscan.io/transaction/8e1c042652c16cec6e4fb7645c1e92772eea66a897fcdc024caad40db80dcb79)). The demo feeds were split between the two keys during the v8 setup: the operator funded the second feed key in [`1b6507583d…`](https://preprod.cardanoscan.io/transaction/1b6507583dc4273dfed67ac3a387c962d04d9f9542c3940afa9002c77d85288e) and handed it the Orcfax-style feeds in [`d3698feed9…`](https://preprod.cardanoscan.io/transaction/d3698feed96d31d04f5e801949d09abc9cb778accb00bf37ceab01fb4d07e7a0). Settings and wallet reference script [`bc8c938d53…`](https://preprod.cardanoscan.io/transaction/bc8c938d538a00a36a2b8aae25c263c19a01127657b87d7e92b71145e78958ed), the wallet mint with the guard (inline) and the deposit allow-list registered [`877072a81b…`](https://preprod.cardanoscan.io/transaction/877072a81b160267db902481c82e261996be29476d1826e697eb3d2541122bc0), then the guard reference script [`66bebf52cf…`](https://preprod.cardanoscan.io/transaction/66bebf52cf810b6b8faba100d9c3305b7b03ab3ce5054cec76c0b4251f7056da). The demo coins and feeds were deployed earlier in [`db5589cefa…`](https://preprod.cardanoscan.io/transaction/db5589cefa8432daecc9773ece33a781de6daa7e399f892342a464948f4e9df5).

**What it cost on chain.** Each keeper transaction runs two scripts: the wallet's spend validator and the guard's withdraw-0. Measured on the run above (Koios `tx_info`), against preprod's per-transaction limits of 17.5 million memory units and 10 billion CPU steps:

| Transaction | Guard (memory / CPU) | Wallet (memory / CPU) | Whole transaction | Fee |
|---|---|---|---|---|
| Arm `e44bed1360…` | 1,286,298 / 432,500,029 | 783,586 / 265,563,746 | 11.8% of memory, 7.0% of CPU, 1,341 bytes | 0.62 ADA |
| Swap 1 `d6d2b954d2…` | 2,446,376 / 834,691,628 | 712,613 / 239,095,526 | 18.1% of memory, 10.7% of CPU, 1,641 bytes | 0.72 ADA |
| Swap 3 `1d35fdbbe2…` (the costliest) | 2,697,838 / 910,718,623 | 681,004 / 225,617,637 | 19.3% of memory, 11.4% of CPU, 1,645 bytes | 0.74 ADA |
| Disarm `0e655af132…` | 1,391,152 / 462,256,730 | 585,687 / 186,683,385 | 11.3% of memory, 6.5% of CPU, 1,346 bytes | 0.61 ADA |
| Owner withdrawal `00f99aae9a…` | 290,990 / 89,110,673 | 591,773 / 189,799,893 | 5.0% of memory, 2.8% of CPU, 989 bytes | 0.50 ADA |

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
- The demo feeds are mocks of the Charli3 and Orcfax layouts. Since v8 the two sources answer to two keys: the operator publishes the Charli3-style feeds and a second key the Orcfax-style ones, so moving a coin's price on both takes both keys. Both keys are still mine. The feed workflow uses only the operator's key; the second key publishes by hand, so the workflow alone cannot move a price on both sources. The operator also mints the demo coins, haven included; a real haven's issuer would not run an oracle. The feed workflow is scheduled hourly, but GitHub runs scheduled jobs late or not at all, so the demo feeds can go stale; the web app then shows them as out of date. Two colluding sources could sell down to the owner's floor (half the line in the demo; the guard accepts no floor under 10% of the line), one window's share at a time (at the demo's 50% per 10 minutes, about 98% of the balance in an hour), and no lower: the haven is valued at no more than $1. In production the two sources should come from different providers. Charli3 no longer operates oracle feeds, so on mainnet today only Orcfax publishes stablecoin prices in a layout the guard reads: a mainnet version needs a second provider, such as Pyth, added to the guard's feed layouts. The vetted list (`just -f off-chain/Justfile stables`) shows what each mainnet coin lacks. The guard's config is fixed for the wallet's life, so if a provider moves its feed to a new policy, no keeper can arm, swap or disarm on that feed until the owner withdraws and opens a new wallet that names the new policy. On preprod today neither has a fresh reading (Charli3 ADA/USD last updated in December 2025; Orcfax's preprod fact-statement address has held no facts since April 2026), so the demo cannot use them. The guard does read the real Charli3 ADA/USD datum and three real Orcfax preprod facts (tests use their bytes).
- Feeds are matched by token. Whoever controls a feed's token controls its price. A Charli3 feed is an NFT; Orcfax marks all its facts with one token, so the guard (since v10) reads the fact whose statement names the feed id. Among several fresh facts for one feed the keeper chooses which to carry; the guard's rules (readings no older than one window to arm or swap, made after the arm to disarm or swap) limit what an older one can do.
- A systemic depeg of all the havens at once leaves nothing to swap into.
- A keeper picks each swap's validity range, up to `max_validity` (2 minutes in the demo), and the window that a swap opens starts at that swap's upper bound. A long range can push the next window later, so `max_validity` should stay short.
- Anyone can deposit ADA or a watched coin, so a stream of tiny deposits can contend for the wallet UTxO and delay a keeper. It cannot move funds out.
- See the threat model in [`spec/coral.md`](spec/coral.md) for the rest.

## License

Apache-2.0: see [`LICENSE`](LICENSE). The on-chain package declares the same in `on-chain/aiken.toml`.
