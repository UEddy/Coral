# Coral

Automatic depeg protection for Cardano stablecoins.

Coral is a spender for the [contracts-library](https://github.com/input-output-hk/contracts-library-aiken) smart wallet. You set a depeg line for each stablecoin you hold. When two independent price sources both put a coin at or below that line, anyone can swap it out of your wallet for a healthy stablecoin, in limited amounts, at a price the wallet's own contract checks. The healthy coin is paid to you in the same transaction. You can still withdraw at any time.

Built for the Cardano DevX Hackathon 2026. This is unaudited hackathon code running on preprod. Do not use it with real funds.

## Team

- UEddy ([github.com/UEddy](https://github.com/UEddy))

## The problem

Cardano stablecoins have depegged several times. USDA fell to $0.945 in January 2026, DJED to $0.967 in November 2026, and USDA dipped again to $0.962 this month. Holders find out after the fact. A stop-loss order needs a centralised exchange, a bot with your keys, or someone awake at the right hour.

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
| UST collapse, May 2022 | $0.050 | $15,707 | $77,217 |
| USDC after SVB, March 2023 | $0.805 | $100,003 | $100,003 |
| USDA, January 2026 | $0.945 | $99,973 | $99,973 |
| DJED, November 2026 | $0.967 | $108,357 | $108,357 |
| USDA, December 2026 | $0.962 | $100,157 | $100,157 |

A higher line protects more in a collapse and costs more when the coin recovers. At $0.97 Coral keeps $85,652 through UST but gives up $5,784 in the January USDA depeg and $12,085 in the USDC depeg, because it swapped out before the recovery. An idealised stop-loss that sells the whole balance at the first close below the line, with no slippage, beats Coral in all five; Coral's advantage is that it needs no exchange, no custody and no one awake.

The replay assumes both oracle sources report the same price and a keeper takes each allowed swap. Full tables: [`off-chain/replay/RESULTS.md`](off-chain/replay/RESULTS.md). Sources (Coinbase, Bitstamp, CoinGecko) and URLs sit in each file under [`off-chain/src/coral/incidents/`](off-chain/src/coral/incidents/).

## Run it

Requirements: [just](https://just.systems), Node.js 22+, [Aiken](https://aiken-lang.org) 1.1.x, and Docker for the devnet test.

```bash
just build    # validators → blueprint → off-chain library → web app
just test     # Aiken tests, off-chain tests, web app type-check, devnet end-to-end
```

The devnet test starts Yaci DevKit, deploys Coral, creates a guarded wallet, then arms, waits, evacuates, disarms and withdraws, and checks that five forbidden transactions are refused by the guard.

### The web app (preprod)

```bash
just -f frontend/Justfile dev    # http://localhost:5173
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

The deployment record is [`off-chain/src/deployments/preprod.json`](off-chain/src/deployments/preprod.json).

| Script | Hash / policy ID | Address |
|---|---|---|
| `coral_guard` (withdraw-0 spender) | pending | pending |
| Smart wallet (contracts-library) | pending | pending |
| `coral_feed` (demo feed NFTs) | pending | |
| `mock_stable` (demo USDA, DJED, USDM) | pending | |

## Repository layout

```
on-chain/    Aiken: coral_guard, coral_feed, mock_stable, lib/coral (pricing, oracle, guard) and tests
off-chain/   MeshJS: encoders, a bigint mirror of the on-chain pricing, transaction parts, client, keeper, CLI, replay
frontend/    Vite + React web app on preprod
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

Apache-2.0, as declared in `on-chain/aiken.toml`. There is no LICENSE file yet.
