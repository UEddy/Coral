<p><img src="brand/coral-lockup.png" alt="Coral" width="260"></p>

# Coral

[![ci](https://github.com/UEddy/Coral/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/UEddy/Coral/actions/workflows/ci.yml)

Automatic depeg protection for Cardano stablecoins.

![Your stablecoins step aside when they lose their peg.](brand/social-card.png)

Coral is a spender for the [contracts-library](https://github.com/input-output-hk/contracts-library-aiken) smart wallet. You set a depeg line for each stablecoin you hold. When two price sources that share no feed both put a coin at or below that line, anyone can swap it out of your wallet for a healthy stablecoin, in limited amounts, at a price the wallet's own contract checks. Below a floor you set, it stops selling and leaves the decision to you. The healthy coin is paid to you in the same transaction. You can still withdraw at any time.

Built for the Cardano DevX Hackathon 2026. This is unaudited hackathon code running on preprod. Do not use it with real funds.

**Pitch:** [`pitch/coral-pitch.pdf`](pitch/coral-pitch.pdf) (source `pitch/deck.html`, render with `node pitch/render.cjs`).

## Who it's for

- **DAO and project treasuries, and funds holding stablecoins on Cardano.** They need it first: nobody watches a screen all weekend, and a large exit through a thin pool can lose more than the depeg itself.
- **Keepers.** Anyone who runs the open keeper earns the swap discount, less the protocol fee, for doing the selling.
- **Retail holders, later,** through wallet integrations. Any holder can use it today, but early revenue does not depend on them.

Coral is not an exchange, an insurer or a custodian. Your coins stay in your own smart wallet until a swap pays you for them.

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

1. **Arm.** Both price sources are fresh, agree within 1%, and put the coin at or below the owner's line. Nothing leaves the wallet. The arm time is recorded as the latest time the transaction could land.
2. **Wait.** The arm delay must pass, and the oracles must publish again: a swap is priced only from readings made after the arm and no older than one window. The haven coin's readings may be no older than one window either. The reading that armed can never sell, and one reading can price at most one window's share.
3. **Swap out** (`Evacuate` in the spec). Only the armed coin leaves, up to a set share of the balance per window, and only while both sources price it at or above the owner's floor (half the line in the demo). Below the floor, Coral stops selling and the owner decides. The owner's harbor address receives a healthy stablecoin, priced at the cautious rate (the coin going out at the higher of the two sources, the coin coming in at the lower), less a discount for the keeper that starts at 0.5% and grows to 3% the longer the depeg lasts.
4. **Disarm.** Both sources show the coin above the line again, and swaps stop.

Keepers earn that discount, so they have a reason to watch. On each swap the keeper also pays a protocol fee, a share of the payout (0.1% in the demo) sent to the operator in the same transaction. The contract enforces it, rounds it up so a swap split into dust still pays it, and caps its rate at the minimum discount, so the owner's payout does not change and keepers stay in profit. The demo uses an **open keeper**: a member key whose signing key is published in the code, so anyone can run the keeper and the contract alone decides what it may do.

The full rules, invariants and threat model are in [`spec/coral.md`](spec/coral.md).

## Five real depegs, replayed

`just -f off-chain/Justfile replay` runs the guard's own arithmetic over hourly price history for five incidents, holding 100,000 coins. It uses slower settings than the preprod demo, closer to what a treasury would choose: a 1-hour arm delay, at most 33% of the balance per hour, and a discount that grows from 0.5% to 3% over 6 hours. Results with the depeg line at $0.90:

| Incident | Low | Hold | Coral |
|---|---|---|---|
| UST collapse, May 2022 | $0.050 | $15,707 | $76,116 |
| USDC after SVB, March 2023 | $0.805 | $100,003 | $100,003 |
| USDA, January 2026 | $0.945 | $99,973 | $99,973 |
| DJED, November 2026 | $0.967 | $108,357 | $108,357 |
| USDA, December 2026 | $0.962 | $100,157 | $100,157 |

The replay sets no owner's floor. A floor at half the line would change only the UST rows, for the better: through UST at the $0.90 line Coral would end with $76,304 instead of $76,116. A higher line protects more in a collapse and costs more when the coin recovers. At $0.97 Coral keeps $85,975 through UST but gives up $5,515 in the January USDA depeg and $11,642 in the USDC depeg, because it swapped out before the recovery.

**Against a stop-loss, slippage decides.** A stop-loss that sells the whole balance at the first close below $0.97 with no slippage keeps more than Coral in UST, USDC and the January USDA depeg. On Cardano, no slippage is not on offer. Put both through one constant-product pool holding $1.9 million at $1 (the size of the USDA pool in the November 2025 swap, 0.3% fee). The stop-loss sells in one swap; Coral's keeper takes only what it can resell there within its discount. End value as a share of the start, stop-loss / Coral:

| Incident | 100,000 coins | 1,000,000 coins |
|---|---|---|
| UST collapse, May 2022 | 84.5% / 82.1% | 46.2% / **71.7%** |
| USDC after SVB, March 2023 | 84.4% / **89.3%** | 46.1% / **95.4%** |
| USDA, January 2026 | 86.4% / **94.2%** | 47.0% / **95.4%** |
| DJED, November 2026 | 87.5% / **108.4%** | 47.4% / **108.4%** |
| USDA, December 2026 | 87.4% / **100.2%** | 47.4% / **100.2%** |

A thin pool slows Coral down instead of costing the owner. In the DJED and December USDA dips the stop-loss sold near the bottom; Coral's arm delay waited them out. The model returns the pool's price to the market between hourly points, which favours Coral's slices, and ignores other venues a keeper could sell on, which also favours Coral. Coral's other advantage is that it needs no exchange, no custody and no one awake.

The replay assumes both oracle sources report the same price and a keeper takes each allowed swap. Full tables: [`off-chain/replay/RESULTS.md`](off-chain/replay/RESULTS.md). Sources (Coinbase, Bitstamp, CoinGecko) and URLs sit in each file under [`off-chain/src/coral/incidents/`](off-chain/src/coral/incidents/).

## Run it

Requirements: [just](https://just.systems), Node.js 22+ and [Aiken](https://aiken-lang.org) 1.1.x. The devnet test also needs the Yaci DevKit CLI (`npm install -g @bloxbean/yaci-devkit`) and Java 21; without them `just test` skips it, unless `CARDANO_INIT_REQUIRE_DEVNET=1` is set.

```bash
just build    # validators → blueprint → off-chain library → web app
just test     # Aiken tests, off-chain tests, web app tests, devnet end-to-end
```

The devnet test starts Yaci DevKit, deploys Coral, creates a guarded wallet, then arms, waits, evacuates, disarms and withdraws, and checks that nine forbidden transactions are refused: eight by the guard (among them a swap priced from the readings that armed, a swap that skips the protocol fee, and a swap below the owner's floor), and a deposit of a coin Coral does not watch by the wallet's deposit allow-list. CI runs the same test on a fresh devnet for each push.

### The web app (preprod)

```bash
just frontend    # http://localhost:5173, against preprod
```

It reads preprod through Koios with no key. To use your own provider, copy `frontend/.env.example` to `frontend/.env.local` and set `VITE_PROVIDER` (`koios` or `blockfrost`) and `VITE_PROVIDER_API_KEY`. Connect a CIP-30 wallet set to preprod to run the keeper or withdraw from the demo wallet.

### The command line

Set `CARDANO_NETWORK=preprod` in the root `.env` and copy `off-chain/.env.example` to `off-chain/.env.local`. To use your own endpoint, such as a Demeter Blockfrost or Koios URL, set `PROVIDER` and `PROVIDER_URL` there (the web app reads `VITE_PROVIDER` and `VITE_PROVIDER_URL`). Each command signs with the wallet in `MNEMONIC`, and each role needs its own test wallet, so set `MNEMONIC` for the role you are playing (for example `MNEMONIC="..." just -f off-chain/Justfile keeper`).

On preprod, against the deployment in this repository, any funded test wallet can read the state and run the keeper:

```bash
just -f off-chain/Justfile status
just -f off-chain/Justfile keeper                   # arm, wait, swap out or disarm, as the guard allows
```

The keeper pays the owner in demo USDM, so its wallet needs some. Only the operator can mint demo coins and move the demo feeds.

To run the whole flow yourself, start a local devnet (`just -f devnet/Justfile dev`) or delete `off-chain/src/deployments/preprod.json` locally, then:

```bash
just -f off-chain/Justfile demo-deploy              # operator: demo coins, price feeds, reference scripts
just -f off-chain/Justfile fund <owner address> 1000 1000 0   # operator: demo USDA and DJED to the owner
just -f off-chain/Justfile fund <keeper address> 0 0 1000     # operator: demo USDM to the keeper
just -f off-chain/Justfile wallet-create 1000 1000  # owner: a guarded wallet holding demo USDA and DJED
just -f off-chain/Justfile market 0.90 1 1          # operator: move the demo feeds, USDA to $0.90
just -f off-chain/Justfile keeper                   # keeper
just -f off-chain/Justfile withdraw DJED 100        # owner
```

The owner must differ from the operator: the operator receives the protocol fee, the owner receives the payouts, and the guard refuses a config whose fee recipient is also the harbor. If `wallet-create` stops after the mint (for example, short of ADA for the reference script), top the owner up and run it again: it publishes the missing guard script.

## Preprod deployment

Deployed on 12 Dec 2026. The record is [`off-chain/src/deployments/preprod.json`](off-chain/src/deployments/preprod.json); `just -f off-chain/Justfile addresses` prints this table from it.

| Script | Hash / policy ID | Address |
|---|---|---|
| `coral_guard`: withdraw-0 spender (script hash, reward address) | `b6d7a39211076da0d47751a8614e77b59819b3b05f9ce8cf7d0a4bb9` | `stake_test17zmd0gujzyrkmgx5wag6sc2ww76esxdnkp0ee6x0059yhwgv00xap` |
| Smart wallet (contracts-library): script hash and wallet NFT policy | `10c8f4752c85f2b3d5bc5b961f9b06008fb6b6c8e241ed3dd674e9e2` | `addr_test1wqgv3ar49jzl9v74h3dev8umqcqgld4ker3yrmfa6e6wncsd69msk` |
| Members Settings (contracts-library): policy | `26ce5b31dffb2e5eca830a905fb88ee10e7f9e9fbb06918e6f31db6d` | `addr_test1wqnvuke3mlajuhk2sv9fqhac3mssulu7n7asdyvwducakmgq2ja6a` |
| Deposit allow-list (contracts-library `asset_deposit_allow_list`): depositor (script hash, reward address) | `875e52672861bc9957d7338cbcfe062d7d4ecd6b187e0e011c8c996b` | `stake_test17zr4u5n89psmex2h6uece087qckh6nkddvv8ursprjxfj6c3ra7mn` |
| `mock_stable`: demo USDA, DJED, USDM (policy; its address holds the reference scripts) | `460d917b532cef5c560e9dced4f9db0f17b35a5ad4f3c4feb9663973` | `addr_test1wprqmytm2vkw7hzkp6wua48emv830v66tt208387h9nrjucxps6m5` |
| `coral_feed`: demo price feed NFTs (policy; the feeds sit at the operator's address) | `a560e6fcc3c190fe0d4a35b21bfc6f097ab08821eacb0b40a31f8423` | `addr_test1vqr098q37rysdwu8qa7qxsrue4rmy569n6rwfq8v2fm2uwc5v5l2q` |

Three separate test keys play the three roles:

| Role | Key hash | Address |
|---|---|---|
| Operator: deploys the demo coins and feeds, publishes prices, receives the protocol fee (at its enterprise address `addr_test1vqr098…5v5l2q`, the same key without a stake part) | `06f29c11f0c906bb87077c03407ccd47b253459e86e480ec5276ae3b` | `addr_test1qqr098q37rysdwu8qa7qxsrue4rmy569n6rwfq8v2fm2uwlu7gst0yqkc9zxa7ed73eca9w5xz9g9fm92j7rlcgw8a0s8arkjw` |
| Owner: owns the guarded wallet and receives each payout | `541826a665e646f13a870613ad8f331328cad11862d1fc57e10d1190` | `addr_test1qp2psf4xvhnyduf6surp8tv0xvfj3jk3rp3drlzhuyx3rypxh6w7evqjg28p420htmavzf4se4g3jv34d4v8rhczguws5lh4yq` |
| Keeper: pays the haven coin and fees, co-signs with the public open-keeper key | `2c6d04f8261f78e8a93332b42931e74d910c45190caeb30b5dafb1f6` | `addr_test1qqkx6p8cyc0h369fxvetg2f3uaxezrz9ryx2avcttkhmra364g4hewzyxvpz686khmphcwytjml95csesq0du3k40djqcerlkt` |

Earlier wallets are recorded in [`preprod-v1.json`](off-chain/src/deployments/preprod-v1.json), [`preprod-v2.json`](off-chain/src/deployments/preprod-v2.json), [`preprod-v3.json`](off-chain/src/deployments/preprod-v3.json), [`preprod-v4.json`](off-chain/src/deployments/preprod-v4.json), [`preprod-v5.json`](off-chain/src/deployments/preprod-v5.json) and [`preprod-v6.json`](off-chain/src/deployments/preprod-v6.json). The v3 wallet was deployed from a stale local build, so its guard missed the latest fixes. The v4 guard let one oracle publish both arm and price the swaps; v5 required readings made after the arm and added the protocol fee. v6 also required both payees to be keys, refused ADA as a watched coin or haven on chain, held the haven's readings to one window, and read Charli3 datums without a precision key as 6 decimals, as the Charli3 ADA/USD feed on preprod publishes them. v7, the current wallet, adds the owner's price floor and rounds the protocol fee up. `preprod.json` now records the deployed script hashes, and a test (run in CI) fails when a fresh build of this commit differs from them.

### A depeg, run on preprod

The demo wallet held 1,000 test USDA and 500 test DJED, with its depeg line at $0.97. The operator crashed the demo USDA feeds to $0.40, below the owner's floor, then brought them back to $0.90; the keeper key (co-signing with the public open-keeper key) did the rest. Each payout went to the owner's address.

| Step | What the guard allowed | Transaction |
|---|---|---|
| USDA collapses to $0.40 | operator update of both sources | [`65cdbd1ad1…`](https://preprod.cardanoscan.io/transaction/65cdbd1ad1dd82fafd017e254fecfd18d5577adbbb3e47adc07e15c7bd7dc762) |
| Arm | both sources below the line; nothing leaves | [`4dacec7ba6…`](https://preprod.cardanoscan.io/transaction/4dacec7ba6fd310b206a1d9c80fcd407c7b0dd59afdfe35afd676edfd2a886b9) |
| A fresh reading below the owner's floor | operator update at $0.40, under the $0.485 floor; the keeper waited and swapped nothing | [`81027d1236…`](https://preprod.cardanoscan.io/transaction/81027d123674a381162ba0143043f6910a25668ed8d05a901ba0272a75939d1c) |
| USDA back up to $0.90 | operator update made after the arm; above the floor, still below the line | [`4e9af0250d…`](https://preprod.cardanoscan.io/transaction/4e9af0250dc24958e43e6e9f253ad2a8c89a6d81200d1874d77cdfe4ad5e9330) |
| Swap out 500 USDA | at least 446.805 USDM to the owner, 0.446805 USDM protocol fee to the operator (discount 0.71%) | [`a996adefce…`](https://preprod.cardanoscan.io/transaction/a996adefce255e741d3e6d568664bdb28f15dd0fea854c1d53558448afa4d705) |
| Swap out 250 USDA | half of what was left, at least 220.9275 USDM to the owner, 0.220928 USDM protocol fee to the operator (discount 1.81%) | [`aac14df248…`](https://preprod.cardanoscan.io/transaction/aac14df2487f8c72d56edb4e86ac027f9b1aa9d1a97eab2314c716e561f7893f) |
| Swap out 125 USDA | half again, at least 109.215 USDM to the owner, 0.109215 USDM protocol fee to the operator (discount 2.92%) | [`ca5ae85e1b…`](https://preprod.cardanoscan.io/transaction/ca5ae85e1ba887481b12f155177e914f9934e43d60c26f4d5ae5dfe66b505803) |
| USDA back to $1 | operator update | [`cae7e5afb9…`](https://preprod.cardanoscan.io/transaction/cae7e5afb990d2f68f88a23496ba1877a557b752dad28eae1ac785220f28766b) |
| Disarm | both sources above the line | [`d2502394ef…`](https://preprod.cardanoscan.io/transaction/d2502394ef7d0430221e8f52f67248503f46dbec3d35974a5be5500963556e98) |
| Owner withdraws 100 DJED | owner signature; the guard steps aside | [`b67e8564ec…`](https://preprod.cardanoscan.io/transaction/b67e8564ec2898377987df8aacd4c464aac131e90415295308e510efab978345) |

The arm delay was 2 minutes and each window 10 minutes. Each swap was priced from a reading made after the arm and no more than 10 minutes old (the haven coin's readings no older either), so the operator republished the $0.90 price 6 more times between swaps. The owner's floor was half the line, $0.485: while both sources read $0.40 the keeper armed but could not sell, and it started swapping only once the price came back above the floor. Each new window opened at the previous swap's upper validity bound, and the discount rose from 0.71% to 2.92% over the 30-minute auction. The keeper paid 0.1% of each payout to the operator as the protocol fee, rounded up (0.220928 USDM on a 220.9275 USDM payout).

Setup: owner funded with 1,000 test USDA by the operator [`55b057430d…`](https://preprod.cardanoscan.io/transaction/55b057430d9a96c77e38a27214beb2dd461557144fed674ff565fca2e214f6d0) (the 500 DJED were left from the v6 run) and topped up with ADA for the reference scripts ([`fc199a6d5a…`](https://preprod.cardanoscan.io/transaction/fc199a6d5af6dea4d2eb8c02e83c3aa7e37f9818278a0294ed60f5a6d6c0ba64), [`fdb6cb9da0…`](https://preprod.cardanoscan.io/transaction/fdb6cb9da05270a722f89118c985672bf930799c04a47787f48b9721c426b215), [`3f8425704d…`](https://preprod.cardanoscan.io/transaction/3f8425704d78574dff395740430e88de3fab85f5cbe1e1b0ec128432c5fe1b33), [`c8512f18c6…`](https://preprod.cardanoscan.io/transaction/c8512f18c6de7935b19948db8be16d3501bef1cf845e503d831def4a1aee8f1c), [`6c9bc53622…`](https://preprod.cardanoscan.io/transaction/6c9bc53622967c19f6b41c10a26a06d893e05a8decdf768ef82e6ca6244682fa), [`d02b75e061…`](https://preprod.cardanoscan.io/transaction/d02b75e061b03c1a0b3941c484ddd8d848be8ca32258cb10fb9fc94d5af5da23)); the keeper kept its coins from the v6 run (funded in [`8e1c042652…`](https://preprod.cardanoscan.io/transaction/8e1c042652c16cec6e4fb7645c1e92772eea66a897fcdc024caad40db80dcb79)). Settings and wallet reference script [`fb7b421d2e…`](https://preprod.cardanoscan.io/transaction/fb7b421d2e413135a6628438c52995aace7b92c61935e2b90122afd4e6d53fec), wallet mint with the guard (inline) and the deposit allow-list registered [`48a92cbb82…`](https://preprod.cardanoscan.io/transaction/48a92cbb82dbcd0ebb83ea012cf472ae67fd123ac04583a63016bba8ddbb8f89), then the guard reference script [`65555328b6…`](https://preprod.cardanoscan.io/transaction/65555328b6f8db1e7de3dc7d708c6a8c9f41a3a3aa114e3ca5405597ef6d9949). The demo coins and feeds were deployed earlier in [`db5589cefa…`](https://preprod.cardanoscan.io/transaction/db5589cefa8432daecc9773ece33a781de6daa7e399f892342a464948f4e9df5).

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
- The demo feeds are mocks of the Charli3 and Orcfax layouts, and one operator key runs both. The guard requires two sources that share no feed to agree, but in this demo one key could move both and sell down to the owner's floor (half the line), one window's share at a time. In production the two sources should come from different providers. A mainnet version must read real Charli3 and Orcfax outputs. On preprod today, those feeds are stale (Charli3 ADA/USD last updated in December 2025, Orcfax in June 2024), so the demo cannot use them. The guard does decode the real Charli3 ADA/USD datum (a test uses its bytes).
- Feeds are matched by their NFT alone. Whoever controls a feed's NFT controls its price.
- A systemic depeg of all the havens at once leaves nothing to swap into.
- A keeper picks each swap's validity range, up to `max_validity` (2 minutes in the demo), and the window that a swap opens starts at that swap's upper bound. A long range can push the next window later, so `max_validity` should stay short.
- Anyone can deposit ADA or a watched coin, so a stream of tiny deposits can contend for the wallet UTxO and delay a keeper. It cannot move funds out.
- See the threat model in [`spec/coral.md`](spec/coral.md) for the rest.

## License

Apache-2.0: see [`LICENSE`](LICENSE). The on-chain package declares the same in `on-chain/aiken.toml`.
