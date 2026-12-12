<p><img src="brand/coral-lockup.png" alt="Coral" width="260"></p>

# Coral

[![ci](https://github.com/UEddy/Coral/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/UEddy/Coral/actions/workflows/ci.yml)

Automatic depeg protection for Cardano stablecoins.

![Your stablecoins step aside when they lose their peg.](brand/social-card.png)

Coral is a spender for the [contracts-library](https://github.com/input-output-hk/contracts-library-aiken) smart wallet. You set a depeg line for each stablecoin you hold. When two independent price sources both put a coin at or below that line, anyone can swap it out of your wallet for a healthy stablecoin, in limited amounts, at a price the wallet's own contract checks. The healthy coin is paid to you in the same transaction. You can still withdraw at any time.

Built for the Cardano DevX Hackathon 2026. This is unaudited hackathon code running on preprod. Do not use it with real funds.

**Pitch:** [`pitch/coral-pitch.pdf`](pitch/coral-pitch.pdf) (source `pitch/deck.html`, render with `node pitch/render.cjs`).

## Team

Team name: **Eddy**

| Member | GitHub |
|---|---|
| UEddy | [github.com/UEddy](https://github.com/UEddy) |

## Why we built it

Cardano stablecoins have depegged several times. USDA fell to $0.945 in January 2026, DJED to $0.967 in November 2026, and USDA dipped again to $0.962 this month. Holders find out after the fact. A stop-loss order needs a centralised exchange, a bot with your keys, or someone awake at the right hour.

Selling in a hurry costs money too. In November 2025 a holder swapped into USDA through a pool of about $1.9 million and lost more than $6 million to slippage. With about $57 million in Cardano stablecoins in total, one large exit can do more damage than the depeg. Coral leaves early, in slices, at a price two sources agree on.

The name comes from reefs, which break waves before they reach the shore. The full story, including how we chose the idea, is in [STORY.md](STORY.md).

## How Coral works

A guarded wallet is a contracts-library smart wallet with `coral_guard` registered in its `spenders`. The wallet runs the guard (as a withdraw-0 script) on each spend. Its owner signs as normal and the guard steps aside. Anyone else can do only four things, and only on these terms:

1. **Arm.** Both price sources are fresh, agree within 1%, and put the coin at or below the owner's line. Nothing leaves the wallet. The arm time is recorded as the latest time the transaction could land.
2. **Wait.** The arm delay must pass before a swap, so a single bad reading cannot drain the wallet.
3. **Swap out.** Only the armed coin leaves, up to a set share of the balance per window. The owner's harbor address receives a healthy stablecoin, priced at the cautious rate (the coin going out at the higher of the two sources, the coin coming in at the lower), less a discount for the keeper that starts at 0.5% and grows to 3% the longer the depeg lasts.
4. **Disarm.** Both sources show the coin above the line again, and swaps stop.

Keepers earn that discount, so they have a reason to watch. The demo uses an **open keeper**: a member key whose signing key is published in the code, so anyone can run the keeper and the contract alone decides what it may do.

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

The devnet test starts Yaci DevKit, deploys Coral, creates a guarded wallet, then arms, waits, evacuates, disarms and withdraws, and checks that six forbidden transactions are refused: five by the guard, and a deposit of a coin Coral does not watch by the wallet's deposit allow-list. CI runs the same test on a fresh devnet for each push.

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
| `coral_guard`: withdraw-0 spender (script hash, reward address) | `2f0b7ad66b9101504d92e0278da5fc57b37e5b828a80b21601274550` | `stake_test17qhsk7kkdwgsz5zdjtsz0rd9l3tmxljms29gpvskqyn525qdw6kes` |
| Smart wallet (contracts-library): script hash and wallet NFT policy | `91733719cb19e88d7b0c92128ed4ee987dec774f1c32e30cd19f4f0f` | `addr_test1wzghxdceevv73rtmpjfp9rk5a6v8mmrhfuwr9ccv6x057rc7krw65` |
| Members Settings (contracts-library): policy | `09290bc2f891a57b8389aac523ccb4f92cb22c470d9b5f8e78a2b69d` | `addr_test1wqyjjz7zlzg627ur3x4v2g7vknujev3vguxekhuw0z3td8gxasdct` |
| Deposit allow-list (contracts-library `asset_deposit_allow_list`): depositor (script hash, reward address) | `99021733706984d42a4f4ad1bcec85726c293924073c9ca28ce28642` | `stake_test17zvsy9enwp5cf4p2fa9dr08vs4exc2feysrne89z3n3gvssz3ckyv` |
| `mock_stable`: demo USDA, DJED, USDM (policy; its address holds the reference scripts) | `460d917b532cef5c560e9dced4f9db0f17b35a5ad4f3c4feb9663973` | `addr_test1wprqmytm2vkw7hzkp6wua48emv830v66tt208387h9nrjucxps6m5` |
| `coral_feed`: demo price feed NFTs (policy; the feeds sit at the operator's address) | `a560e6fcc3c190fe0d4a35b21bfc6f097ab08821eacb0b40a31f8423` | `addr_test1vqr098q37rysdwu8qa7qxsrue4rmy569n6rwfq8v2fm2uwc5v5l2q` |

Three separate test keys play the three roles:

| Role | Key hash | Address |
|---|---|---|
| Operator: deploys the demo coins and feeds, publishes prices | `06f29c11f0c906bb87077c03407ccd47b253459e86e480ec5276ae3b` | `addr_test1qqr098q37rysdwu8qa7qxsrue4rmy569n6rwfq8v2fm2uwlu7gst0yqkc9zxa7ed73eca9w5xz9g9fm92j7rlcgw8a0s8arkjw` |
| Owner: owns the guarded wallet and receives each payout | `541826a665e646f13a870613ad8f331328cad11862d1fc57e10d1190` | `addr_test1qp2psf4xvhnyduf6surp8tv0xvfj3jk3rp3drlzhuyx3rypxh6w7evqjg28p420htmavzf4se4g3jv34d4v8rhczguws5lh4yq` |
| Keeper: pays the haven coin and fees, co-signs with the public open-keeper key | `2c6d04f8261f78e8a93332b42931e74d910c45190caeb30b5dafb1f6` | `addr_test1qqkx6p8cyc0h369fxvetg2f3uaxezrz9ryx2avcttkhmra364g4hewzyxvpz686khmphcwytjml95csesq0du3k40djqcerlkt` |

Earlier wallets are recorded in [`preprod-v1.json`](off-chain/src/deployments/preprod-v1.json), [`preprod-v2.json`](off-chain/src/deployments/preprod-v2.json) and [`preprod-v3.json`](off-chain/src/deployments/preprod-v3.json). The v3 wallet was deployed from a stale local build, so its guard missed the latest fixes. `preprod.json` now records the deployed script hashes, and a test (run in CI) fails when a fresh build of this commit differs from them.

### A depeg, run on preprod

The demo wallet held 1,000 test USDA and 500 test DJED, with its depeg line at $0.97. The operator moved the demo USDA feeds to $0.90, and the keeper key (co-signing with the public open-keeper key) did the rest. Each payout went to the owner's address.

| Step | What the guard allowed | Transaction |
|---|---|---|
| USDA falls to $0.90 | operator update of both sources | [`8846912eae…`](https://preprod.cardanoscan.io/transaction/8846912eae62a4faeee30fa7038ad73f6c10da4c5d439f107581d6328cdf740e) |
| Arm | both sources below the line; nothing leaves | [`3a9c25393c…`](https://preprod.cardanoscan.io/transaction/3a9c25393c0fa1321e67db95886e5641e9761d61a43cf7d6bf4c69285912f893) |
| Swap out 500 USDA | 500 USDA out, at least 447.66 USDM to the owner (discount 0.52%) | [`2d78041ed2…`](https://preprod.cardanoscan.io/transaction/2d78041ed250379aba5c89e7ce37ef829e37c17b5a0fb34296a05d6841c6a967) |
| Swap out 250 USDA | 250 USDA out, half of what was left, at least 220.8375 USDM (discount 1.85%) | [`7b6d1687e6…`](https://preprod.cardanoscan.io/transaction/7b6d1687e6d8638118bc56cae0fcb43981f78ee317f84d964735417cf80b444a) |
| Swap out 125 USDA | 125 USDA out, at least 109.125 USDM (discount 3%, the cap) | [`cc2bce0815…`](https://preprod.cardanoscan.io/transaction/cc2bce08153f7f3374471405175971d41ff852e2424e4df93c55b2c28d89a9fc) |
| USDA back to $1 | operator update | [`f5a92ba486…`](https://preprod.cardanoscan.io/transaction/f5a92ba4865450c5fd270a649775063570d578038683a468e96b616a74a6070d) |
| Disarm | both sources above the line | [`1319fec60b…`](https://preprod.cardanoscan.io/transaction/1319fec60b5e11489b7aa0b3bf7eff929306394a0548b92601335c5c72c2033b) |
| Owner withdraws 100 DJED | owner signature; the guard steps aside | [`13f3ca54a3…`](https://preprod.cardanoscan.io/transaction/13f3ca54a3ebac4c1801109da5b7f35ad318ae2a2e3929d75f1c6a688b2b17bd) |

The arm delay was 2 minutes and each window 10 minutes. Each new window opened at the previous swap's upper validity bound, and the discount rose from 0.52% to its 3% cap over the 30-minute auction.

Setup: owner and keeper funded by the operator [`89760f51bb…`](https://preprod.cardanoscan.io/transaction/89760f51bb48bc03798602a548292f6eb7978d5d84cd0f8f6b358b8a023b6683) and [`e0afb0c4a4…`](https://preprod.cardanoscan.io/transaction/e0afb0c4a4eaf246cc7c4dc5cea0b71364998e36458618deb650c38a9078fd47), Settings and wallet reference script [`b3851619d3…`](https://preprod.cardanoscan.io/transaction/b3851619d391e6d0b1dd269d95dfe4f8c233a37fd906c22f4b22115083a23fc6), guard reference script [`af7621054c…`](https://preprod.cardanoscan.io/transaction/af7621054c69117f50ee4e272dc1bf5c326fb311024eb15bdb0b2a6ba731e9a6), wallet mint with the guard and the deposit allow-list registered [`49513d3544…`](https://preprod.cardanoscan.io/transaction/49513d35447cda6aebbf9b210dffac8b71a89bd6575c2e64de2f6e7e24316187). The demo coins and feeds were deployed earlier in [`db5589cefa…`](https://preprod.cardanoscan.io/transaction/db5589cefa8432daecc9773ece33a781de6daa7e399f892342a464948f4e9df5).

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
