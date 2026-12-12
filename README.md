<p><img src="brand/coral-lockup.png" alt="Coral" width="260"></p>

# Coral

[![ci](https://github.com/UEddy/Coral/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/UEddy/Coral/actions/workflows/ci.yml)

Automatic depeg protection for Cardano stablecoins.

![Your stablecoins step aside when they lose their peg.](brand/social-card.png)

Coral is a spender for the [contracts-library](https://github.com/input-output-hk/contracts-library-aiken) smart wallet. You set a depeg line for each stablecoin you hold. When two independent price sources both put a coin at or below that line, anyone can swap it out of your wallet for a healthy stablecoin, in limited amounts, at a price the wallet's own contract checks. The healthy coin is paid to you in the same transaction. You can still withdraw at any time.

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

Selling in a hurry costs money too. In November 2025 a holder swapped into USDA through a pool of about $1.9 million and lost more than $6 million to slippage. With about $57 million in Cardano stablecoins in total, one large exit can do more damage than the depeg. Coral leaves early, in slices, at a price two sources agree on.

The name comes from reefs, which break waves before they reach the shore. The full story is in [STORY.md](STORY.md).

## How Coral works

A guarded wallet is a contracts-library smart wallet with `coral_guard` registered in its `spenders`. The wallet runs the guard (as a withdraw-0 script) on each spend. Its owner signs as normal and the guard steps aside. Anyone else can do only four things, and only on these terms:

1. **Arm.** Both price sources are fresh, agree within 1%, and put the coin at or below the owner's line. Nothing leaves the wallet. The arm time is recorded as the latest time the transaction could land.
2. **Wait.** The arm delay must pass, and the oracles must publish again: a swap is priced only from readings made after the arm and no older than one window. The reading that armed can never sell, and one reading can price at most one window's share.
3. **Swap out.** Only the armed coin leaves, up to a set share of the balance per window. The owner's harbor address receives a healthy stablecoin, priced at the cautious rate (the coin going out at the higher of the two sources, the coin coming in at the lower), less a discount for the keeper that starts at 0.5% and grows to 3% the longer the depeg lasts.
4. **Disarm.** Both sources show the coin above the line again, and swaps stop.

Keepers earn that discount, so they have a reason to watch. On each swap the keeper also pays a protocol fee, a share of the payout (0.1% in the demo) sent to the operator in the same transaction. The contract enforces it and caps it at the minimum discount, so the owner's payout does not change and keepers stay in profit. The demo uses an **open keeper**: a member key whose signing key is published in the code, so anyone can run the keeper and the contract alone decides what it may do.

The full rules, invariants and threat model are in [`spec/coral.md`](spec/coral.md).

## Five real depegs, replayed

`just -f off-chain/Justfile replay` runs the guard's own arithmetic over hourly price history for five incidents, holding 100,000 coins. Results with the depeg line at $0.90:

| Incident | Low | Hold | Coral |
|---|---|---|---|
| UST collapse, May 2022 | $0.050 | $15,707 | $76,116 |
| USDC after SVB, March 2023 | $0.805 | $100,003 | $100,003 |
| USDA, January 2026 | $0.945 | $99,973 | $99,973 |
| DJED, November 2026 | $0.967 | $108,357 | $108,357 |
| USDA, December 2026 | $0.962 | $100,157 | $100,157 |

A higher line protects more in a collapse and costs more when the coin recovers. At $0.97 Coral keeps $85,975 through UST but gives up $5,515 in the January USDA depeg and $11,642 in the USDC depeg, because it swapped out before the recovery.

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

Requirements: [just](https://just.systems), Node.js 22+, [Aiken](https://aiken-lang.org) 1.1.x, and Docker for the devnet test.

```bash
just build    # validators → blueprint → off-chain library → web app
just test     # Aiken tests, off-chain tests, web app tests, devnet end-to-end
```

The devnet test starts Yaci DevKit, deploys Coral, creates a guarded wallet, then arms, waits, evacuates, disarms and withdraws, and checks that eight forbidden transactions are refused: seven by the guard (among them a swap priced from the readings that armed, and a swap that skips the protocol fee), and a deposit of a coin Coral does not watch by the wallet's deposit allow-list. CI runs the same test on a fresh devnet for each push.

### The web app (preprod)

```bash
just frontend    # http://localhost:5173, against preprod
```

It reads preprod through Koios with no key. To use your own provider, copy `frontend/.env.example` to `frontend/.env.local` and set `VITE_PROVIDER` (`koios` or `blockfrost`) and `VITE_PROVIDER_API_KEY`. Connect a CIP-30 wallet set to preprod to run the keeper or withdraw from the demo wallet.

### The command line

Copy `off-chain/.env.example` to `off-chain/.env.local`, add a test wallet's mnemonic, and fund it from the [preprod faucet](https://docs.cardano.org/cardano-testnets/tools/faucet).

```bash
just -f off-chain/Justfile status
just -f off-chain/Justfile demo-deploy              # demo coins, price feeds, reference scripts
just -f off-chain/Justfile wallet-create 1000 1000  # a guarded wallet holding demo USDA and DJED
just -f off-chain/Justfile market 0.90 1 1          # move the demo feeds: USDA to $0.90
just -f off-chain/Justfile keeper                   # arm, wait, swap out or disarm, as the guard allows
just -f off-chain/Justfile withdraw DJED 100        # owner withdrawal
```

## Preprod deployment

Deployed on 12 Dec 2026. The record is [`off-chain/src/deployments/preprod.json`](off-chain/src/deployments/preprod.json); `just -f off-chain/Justfile addresses` prints this table from it.

| Script | Hash / policy ID | Address |
|---|---|---|
| `coral_guard`: withdraw-0 spender (script hash, reward address) | `2680c35706151c1329e1578630e122c16cde9aad6df9d1a0e8898233` | `stake_test17qngps6hqc23cyefu9tcvv8pytqkeh5644kln5dqazycyvc8kv3m9` |
| Smart wallet (contracts-library): script hash and wallet NFT policy | `43e8369a1d94cc9fad9688b00b05972397f66728cb848a7c3fb52125` | `addr_test1wpp7sd56rk2ve8adj6ytqzc9ju3e0an89r9cfznu876jzfgtxp77y` |
| Members Settings (contracts-library): policy | `21d459eb73cbaef3e4050cb5dcff189c4fa2215a184b7b7ccb29c7c6` | `addr_test1wqsagk0tw096aulyq5xtth8lrzwylg3ptgvyk7muev5u03syastp9` |
| Deposit allow-list (contracts-library `asset_deposit_allow_list`): depositor (script hash, reward address) | `1e97002d73dcb9d4f9a632bf336f50011dbeca86c68f43a08d3ea426` | `stake_test17q0fwqpdw0wtn48e5cet7vm02qq3m0k2smrg7saq35l2gfsqe7kpk` |
| `mock_stable`: demo USDA, DJED, USDM (policy; its address holds the reference scripts) | `460d917b532cef5c560e9dced4f9db0f17b35a5ad4f3c4feb9663973` | `addr_test1wprqmytm2vkw7hzkp6wua48emv830v66tt208387h9nrjucxps6m5` |
| `coral_feed`: demo price feed NFTs (policy; the feeds sit at the operator's address) | `a560e6fcc3c190fe0d4a35b21bfc6f097ab08821eacb0b40a31f8423` | `addr_test1vqr098q37rysdwu8qa7qxsrue4rmy569n6rwfq8v2fm2uwc5v5l2q` |

Three separate test keys play the three roles:

| Role | Key hash | Address |
|---|---|---|
| Operator: deploys the demo coins and feeds, publishes prices, receives the protocol fee | `06f29c11f0c906bb87077c03407ccd47b253459e86e480ec5276ae3b` | `addr_test1qqr098q37rysdwu8qa7qxsrue4rmy569n6rwfq8v2fm2uwlu7gst0yqkc9zxa7ed73eca9w5xz9g9fm92j7rlcgw8a0s8arkjw` |
| Owner: owns the guarded wallet and receives each payout | `541826a665e646f13a870613ad8f331328cad11862d1fc57e10d1190` | `addr_test1qp2psf4xvhnyduf6surp8tv0xvfj3jk3rp3drlzhuyx3rypxh6w7evqjg28p420htmavzf4se4g3jv34d4v8rhczguws5lh4yq` |
| Keeper: pays the haven coin and fees, co-signs with the public open-keeper key | `2c6d04f8261f78e8a93332b42931e74d910c45190caeb30b5dafb1f6` | `addr_test1qqkx6p8cyc0h369fxvetg2f3uaxezrz9ryx2avcttkhmra364g4hewzyxvpz686khmphcwytjml95csesq0du3k40djqcerlkt` |

Earlier wallets are recorded in [`preprod-v1.json`](off-chain/src/deployments/preprod-v1.json), [`preprod-v2.json`](off-chain/src/deployments/preprod-v2.json), [`preprod-v3.json`](off-chain/src/deployments/preprod-v3.json) and [`preprod-v4.json`](off-chain/src/deployments/preprod-v4.json). The v3 wallet was deployed from a stale local build, so its guard missed the latest fixes. The v4 guard let one oracle publish both arm and price the swaps; v5 requires readings made after the arm and adds the protocol fee. `preprod.json` now records the deployed script hashes, and a test (run in CI) fails when a fresh build of this commit differs from them.

### A depeg, run on preprod

The demo wallet held 1,000 test USDA and 500 test DJED, with its depeg line at $0.97. The operator moved the demo USDA feeds to $0.90, and the keeper key (co-signing with the public open-keeper key) did the rest. Each payout went to the owner's address.

| Step | What the guard allowed | Transaction |
|---|---|---|
| USDA falls to $0.90 | operator update of both sources | [`6cc07a8748…`](https://preprod.cardanoscan.io/transaction/6cc07a87483d0256ae55bf73c5c549d14e6e38d0c6198506a01e083b6ef7e7e4) |
| Arm | both sources below the line; nothing leaves | [`a67a4cfd10…`](https://preprod.cardanoscan.io/transaction/a67a4cfd10554a7a29962f2a4a051d3c5095a93c8d5e63e66bd9662fc0e50962) |
| A reading made after the arm | operator update; the readings that armed can never price a swap | [`7a6587f790…`](https://preprod.cardanoscan.io/transaction/7a6587f79022c858b3ef1e744150b9c2fb08df04368b4eb671ce5627e252561f) |
| Swap out 500 USDA | at least 447.525 USDM to the owner, 0.447525 USDM protocol fee to the operator (discount 0.55%) | [`3b2cbc7a78…`](https://preprod.cardanoscan.io/transaction/3b2cbc7a780ce31223bce9756bbcb6c6b8c445923122e760467eccdbb985a806) |
| Swap out 250 USDA | half of what was left, at least 220.95 USDM to the owner, 0.22095 USDM protocol fee to the operator (discount 1.8%) | [`f6badd1f94…`](https://preprod.cardanoscan.io/transaction/f6badd1f942a9f6bd18f27e4b4f3b6f2c508aa3ce8db6e530004d3b88569ad74) |
| Swap out 125 USDA | half again, at least 109.125 USDM to the owner, 0.109125 USDM protocol fee to the operator (discount 3%) | [`f5c7408304…`](https://preprod.cardanoscan.io/transaction/f5c74083045ae7bdc993c18bfb4330d3067b5bb7b265655e38b8eb7bc9279ced) |
| USDA back to $1 | operator update | [`bca41daf83…`](https://preprod.cardanoscan.io/transaction/bca41daf83c012bdbb17282ae2aeede1021ad7e79a58c6707877c2f255604606) |
| Disarm | both sources above the line | [`3a87565c04…`](https://preprod.cardanoscan.io/transaction/3a87565c04e47e5e0ff1da43d9d10b956c03c05eb50323fa0bb690405b6ee4c4) |
| Owner withdraws 100 DJED | owner signature; the guard steps aside | [`77296a979c…`](https://preprod.cardanoscan.io/transaction/77296a979cb2e0560564d67d9cf2290a14117cf18c355cd19dfb38adbe712ad7) |

The arm delay was 2 minutes and each window 10 minutes. Each swap was priced from a reading made after the arm and no more than 10 minutes old, so the operator republished the $0.90 price 6 more times between swaps. Each new window opened at the previous swap's upper validity bound, and the discount rose from 0.55% to 3% over the 30-minute auction. The keeper paid 0.1% of each payout to the operator as the protocol fee.

Setup: owner funded by the operator [`ce344824a1…`](https://preprod.cardanoscan.io/transaction/ce344824a1f18af3d6deb1e3d6bef1ac917114b8686b6067ba021ec8b9495d77) (the keeper in [`e107b6ccf8…`](https://preprod.cardanoscan.io/transaction/e107b6ccf86238864faf41f51b085151b556e4483a298bb22eb0018be408ae09)), Settings and wallet reference script [`b587913abd…`](https://preprod.cardanoscan.io/transaction/b587913abdda925495c9f9a6ff7b2943ad385958b9bbab432f0bd1f1bda5bd94), wallet mint with the guard (inline) and the deposit allow-list registered [`e6f15a58d0…`](https://preprod.cardanoscan.io/transaction/e6f15a58d00901db665d684abb7f8d9f5b401f5d25f807fa06c29516f2aad9b3), then the guard reference script [`88fabf7f73…`](https://preprod.cardanoscan.io/transaction/88fabf7f738b950742464164ed68c6ba5281abd9d4f4007f2d5ce70ac1a63fbc). The demo coins and feeds were deployed earlier in [`db5589cefa…`](https://preprod.cardanoscan.io/transaction/db5589cefa8432daecc9773ece33a781de6daa7e399f892342a464948f4e9df5).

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
- The demo feeds are operator-controlled mocks. A mainnet version must read real Charli3 and Orcfax outputs.
- A systemic depeg of all the havens at once leaves nothing to swap into.
- See the threat model in [`spec/coral.md`](spec/coral.md) for the rest.

## License

Apache-2.0: see [`LICENSE`](LICENSE). The on-chain package declares the same in `on-chain/aiken.toml`.
