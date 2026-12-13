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

1. **Arm.** Both price sources are fresh, agree within 1%, and put the coin at or below the owner's line. Nothing leaves the wallet. The arm time is recorded as the latest time the transaction could land.
2. **Wait.** The arm delay must pass, and the oracles must publish again: a swap is priced only from readings made after the arm and no older than one window. The haven coin's readings may be no older than one window either. The reading that armed can never sell, and one reading can price at most one window's share.
3. **Swap out** (`Evacuate` in the spec). Only the armed coin leaves, up to a set share of the balance per window, and only while both sources price it at or above the owner's floor (half the line in the demo). Below the floor, Coral stops selling and the owner decides. The owner's harbor address receives a healthy stablecoin, priced at the cautious rate (the coin going out at the higher of the two sources, the coin coming in at the lower, and never above $1), less a discount for the keeper that starts at 0.5% and grows to 3% the longer the depeg lasts.
4. **Disarm.** Both sources show the coin above the line again, and swaps stop.

Keepers earn that discount, so they have a reason to watch. On each swap the keeper also pays a protocol fee, a share of the payout (0.1% in the demo) sent to the operator in the same transaction. The contract enforces it, rounds it up so a swap split into dust still pays it, and caps its rate at the minimum discount, so the owner's payout does not change and the fee never exceeds the keeper's discount (by more than one unit of rounding). The demo uses an **open keeper**: a member key whose signing key is published in the code, so anyone can run the keeper and the contract alone decides what it may do.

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

**Choosing your line.** On these five incidents, a line at $0.90 ended level with holding in each depeg that recovered and kept 76% through UST. A line at $0.97 kept 86% through UST but gave up 5.5% in the January USDA depeg and 11.6% in the USDC one. A higher line buys earlier protection with losses on false alarms; a lower one waits longer. The floor (half the line in the demo) is the price below which you would rather decide yourself than sell.

**Against a stop-loss, slippage decides.** A stop-loss that sells the whole balance at the first close at or below $0.97 with no slippage keeps more than Coral in UST, USDC and the January USDA depeg. On Cardano, no slippage is not on offer. Put both through one constant-product pool holding $1.9 million at $1 (the size of the USDA pool in the November 2025 swap, 0.3% fee). The stop-loss sells in one swap; Coral's keeper takes only what it can resell there within its discount. End value as a share of the start, stop-loss / Coral:

| Incident | 100,000 coins | 1,000,000 coins |
|---|---|---|
| UST collapse, May 2022 | 84.5% / 82.1% | 46.2% / **71.7%** |
| USDC after SVB, March 2023 | 84.4% / **89.3%** | 46.1% / **95.4%** |
| USDA, January 2026 | 86.4% / **94.2%** | 47.0% / **95.4%** |
| DJED, November 2026 | 87.5% / **108.4%** (no swap) | 47.4% / **108.4%** (no swap) |
| USDA, December 2026 | 87.4% / **100.2%** (no swap) | 47.4% / **100.2%** (no swap) |

A thin pool slows Coral down instead of costing the owner. In the DJED and December USDA dips the stop-loss sold near the bottom; Coral's arm delay waited them out. The model returns the pool's price to the market between hourly points, which favours Coral's slices, and ignores other venues a keeper could sell on, which also favours Coral. Coral's other advantage is that it needs no exchange, no custody and no one awake.

The replay assumes both oracle sources report the same price and a keeper takes each allowed swap. Full tables: [`off-chain/replay/RESULTS.md`](off-chain/replay/RESULTS.md). Sources (Coinbase, Bitstamp, CoinGecko) and URLs sit in each file under [`off-chain/src/coral/incidents/`](off-chain/src/coral/incidents/).

## Run it

Requirements: [just](https://just.systems), Node.js 22+ and [Aiken](https://aiken-lang.org) 1.1.24 (the version the deployed script hashes were built with). The devnet test also needs the Yaci DevKit CLI (`npm install -g @bloxbean/yaci-devkit`) and Java 21; without them `just test` skips it, unless `CARDANO_INIT_REQUIRE_DEVNET=1` is set.

```bash
just build    # validators → blueprint → off-chain library → web app
just test     # Aiken tests, off-chain tests, web app tests, devnet end-to-end
```

The devnet test starts Yaci DevKit, deploys Coral, creates a guarded wallet, then arms, waits, evacuates, disarms and withdraws, and checks that ten forbidden transactions are refused: nine by the guard (among them a swap priced from the readings that armed, a swap that skips the protocol fee, a swap below the owner's floor, and a withdrawal signed only by the published open-keeper key, which the precompiled wallet itself accepts as a member), and a deposit of a coin Coral does not watch by the wallet's deposit allow-list. CI runs the same test on a fresh devnet for each push.

### The web app (preprod)

```bash
just frontend    # http://localhost:5173, against preprod
```

It reads preprod through Koios with no key. To use your own provider, copy `frontend/.env.example` to `frontend/.env.local` and set `VITE_PROVIDER` (`koios` or `blockfrost`) and `VITE_PROVIDER_API_KEY`. Connect a CIP-30 wallet set to preprod to run the keeper or, with the owner's key, withdraw from the demo wallet.

### The command line

Set `CARDANO_NETWORK=preprod` in the root `.env` and copy `off-chain/.env.example` to `off-chain/.env.local`. To use your own endpoint, such as a Demeter Blockfrost or Koios URL, set `PROVIDER` and `PROVIDER_URL` there (the web app reads `VITE_PROVIDER` and `VITE_PROVIDER_URL`). Each command signs with the wallet in `MNEMONIC`, and each role needs its own test wallet, so set `MNEMONIC` for the role you are playing (for example `MNEMONIC="..." just -f off-chain/Justfile keeper`).

On preprod, against the deployment in this repository, any funded test wallet can read the state and run the keeper:

```bash
just -f off-chain/Justfile status
just -f off-chain/Justfile keeper                   # arm, wait, swap out or disarm, as the guard allows
```

The keeper pays the owner in demo USDM, so its wallet needs some. Only the operator can mint demo coins. Each demo feed moves only with the key that holds it: on preprod the operator holds the Charli3-style feeds and a second key the Orcfax-style ones.

To run the whole flow yourself, start a local devnet (`just -f devnet/Justfile dev`) or delete `off-chain/src/deployments/preprod.json` locally, then:

```bash
just -f off-chain/Justfile demo-deploy              # operator: demo coins, price feeds, reference scripts
just -f off-chain/Justfile fund <owner address> 1000 1000 0   # operator: demo USDA and DJED to the owner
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

Deployed on 12 Dec 2026. The record is [`off-chain/src/deployments/preprod.json`](off-chain/src/deployments/preprod.json); `just -f off-chain/Justfile addresses` prints this table from it.

| Script | Hash / policy ID | Address |
|---|---|---|
| `coral_guard`: withdraw-0 spender (script hash, reward address) | `19c29c4c1a03bea78286414648be803f016e5a597dca72fd97d2ffbd` | `stake_test17qvu98zvrgpmafuzseq5vj97sqlszmj6t97u5uhajlf0l0gvf4v48` |
| Smart wallet (contracts-library): script hash and wallet NFT policy | `010ff5320f617da7180942b2584785d67c53f09a693e21936e52d87a` | `addr_test1wqqslafjpashmfccp9ptykz8sht8c5lsnf5nugvndefds7s9gf0fr` |
| Members Settings (contracts-library): policy | `a44fba492ca3c1cf0eeeed6f23043be28c6d4a67dc710120ef1b7d8b` | `addr_test1wzjylwjf9j3urncwamkk7gcy803gcm22vlw8zqfqaudhmzc5ap0lm` |
| Deposit allow-list (contracts-library `asset_deposit_allow_list`): depositor (script hash, reward address) | `58230ba17c652d28c3e4ecec7ff1e325bb465b717fa2e051e6dd1ad3` | `stake_test17pvzxzap03jj62xrunkwcll3uvjmk3jmw9l69cz3umw345czgavr8` |
| `mock_stable`: demo USDA, DJED, USDM (policy; its address holds the reference scripts) | `460d917b532cef5c560e9dced4f9db0f17b35a5ad4f3c4feb9663973` | `addr_test1wprqmytm2vkw7hzkp6wua48emv830v66tt208387h9nrjucxps6m5` |
| `coral_feed`: demo price feed NFTs (policy; the Charli3-style feeds sit at the operator's enterprise address) | `a560e6fcc3c190fe0d4a35b21bfc6f097ab08821eacb0b40a31f8423` | `addr_test1vqr098q37rysdwu8qa7qxsrue4rmy569n6rwfq8v2fm2uwc5v5l2q` |

Four separate test keys play four roles:

| Role | Key hash | Address |
|---|---|---|
| Operator: deploys the demo coins and feeds, publishes the Charli3-style prices, receives the protocol fee (at its enterprise address `addr_test1vqr098…5v5l2q`, the same key without a stake part) | `06f29c11f0c906bb87077c03407ccd47b253459e86e480ec5276ae3b` | `addr_test1qqr098q37rysdwu8qa7qxsrue4rmy569n6rwfq8v2fm2uwlu7gst0yqkc9zxa7ed73eca9w5xz9g9fm92j7rlcgw8a0s8arkjw` |
| Owner: owns the guarded wallet and receives each payout | `541826a665e646f13a870613ad8f331328cad11862d1fc57e10d1190` | `addr_test1qp2psf4xvhnyduf6surp8tv0xvfj3jk3rp3drlzhuyx3rypxh6w7evqjg28p420htmavzf4se4g3jv34d4v8rhczguws5lh4yq` |
| Keeper: pays the haven coin and fees, co-signs with the public open-keeper key | `2c6d04f8261f78e8a93332b42931e74d910c45190caeb30b5dafb1f6` | `addr_test1qqkx6p8cyc0h369fxvetg2f3uaxezrz9ryx2avcttkhmra364g4hewzyxvpz686khmphcwytjml95csesq0du3k40djqcerlkt` |
| Second feed key: publishes the Orcfax-style demo feeds, which sit at its enterprise address `addr_test1vrj3f8…zue53` | `e5149cd674198f46cd16f94e6ac59621e2334389a996a7c72f819789` | `addr_test1qrj3f8xkwsvc73kdzmu5u6k9jcs7yv6r3x5edf7897qe0zw02vh8wdetsd2tpfzn2ttcx2fpc552lcfd4v6nh8gr5susrrh5ke` |

Earlier wallets are recorded in [`preprod-v1.json`](off-chain/src/deployments/preprod-v1.json), [`preprod-v2.json`](off-chain/src/deployments/preprod-v2.json), [`preprod-v3.json`](off-chain/src/deployments/preprod-v3.json), [`preprod-v4.json`](off-chain/src/deployments/preprod-v4.json), [`preprod-v5.json`](off-chain/src/deployments/preprod-v5.json), [`preprod-v6.json`](off-chain/src/deployments/preprod-v6.json) and [`preprod-v7.json`](off-chain/src/deployments/preprod-v7.json). The v3 wallet was deployed from a stale local build, so its guard missed the latest fixes. The v4 guard let one oracle publish both arm and price the swaps; v5 required readings made after the arm and added the protocol fee. v6 also required both payees to be keys, refused ADA as a watched coin or haven on chain, held the haven's readings to one window, and read Charli3 datums without a precision key as 6 decimals, as the Charli3 ADA/USD feed on preprod publishes them. v7 added the owner's price floor and rounded the protocol fee up. v8, the current wallet, values the haven at no more than $1, so an inflated haven price cannot shrink a payout, and its run used a separate key for each price source. `preprod.json` now records the deployed script hashes, and a test (run in CI) fails when a fresh build of this commit differs from them.

### A depeg, run on preprod

The demo wallet held 1,000 test USDA and 500 test DJED, with its depeg line at $0.97. The two feed keys (the operator for the Charli3-style source, a second key for the Orcfax-style one) crashed the demo USDA feeds to $0.40, below the owner's floor, then brought them back to $0.90; the keeper key (co-signing with the public open-keeper key) did the rest. Each payout went to the owner's address.

| Step | What the guard allowed | Transaction |
|---|---|---|
| USDA collapses to $0.40 | both sources updated, each by its own key (operator, then the second feed key) | [`c64c124cfe…`](https://preprod.cardanoscan.io/transaction/c64c124cfef9b6f46f16c1db5ef4fea96f7dbbfbbfcfe4902baefd69ce36c01a) and [`748a7d9c0b…`](https://preprod.cardanoscan.io/transaction/748a7d9c0b5b9e5a3810cc46e24471038d28b9b4a1a11f700f887dec5d3ef554) |
| Arm | both sources below the line; nothing leaves | [`079260d87b…`](https://preprod.cardanoscan.io/transaction/079260d87b389a3bcd809b796e3c42789c5ff590105258c725fc2f09bed345d7) |
| A fresh reading below the owner's floor | both keys republish $0.40, under the $0.485 floor; the keeper waited and swapped nothing | [`719788d5f7…`](https://preprod.cardanoscan.io/transaction/719788d5f7b4cf5d6b1649207c5535acf17e109d44f67980709d20fa77b2dd09) and [`2644e77f23…`](https://preprod.cardanoscan.io/transaction/2644e77f23ea2a55355c655a0f48eb917d6d0f54786d3d21e7cd5bdefab8084c) |
| USDA back up to $0.90 | both keys update after the arm; above the floor, still below the line | [`a57f74f27e…`](https://preprod.cardanoscan.io/transaction/a57f74f27e35f570c97cc054dcf9063bfdbc36e3c533a3c8392abeb7e5afb761) and [`85b2ac7e1c…`](https://preprod.cardanoscan.io/transaction/85b2ac7e1c40054749d5480c0672d61f3aa411bfe0779c16153d51a0699b686a) |
| Swap out 500 USDA | at least 446.58 USDM to the owner, 0.44658 USDM protocol fee to the operator (discount 0.76%) | [`d77276d339…`](https://preprod.cardanoscan.io/transaction/d77276d339d9b776c718d51c157d31d32c57ea5efbc5790c67e960894c6b36d0) |
| Swap out 250 USDA | half of what was left, at least 220.9725 USDM to the owner, 0.220973 USDM protocol fee to the operator (discount 1.79%) | [`40051ef676…`](https://preprod.cardanoscan.io/transaction/40051ef6767d416210fda7669caf47289d12706fd7e13517598f8f5cccc1d6e8) |
| Swap out 125 USDA | half again, at least 109.2825 USDM to the owner, 0.109283 USDM protocol fee to the operator (discount 2.86%) | [`20cd5000f1…`](https://preprod.cardanoscan.io/transaction/20cd5000f1ea8062983e3a6e717c6d2bdd910abdf8abb1a2c97164e442872871) |
| USDA back to $1 | both sources updated | [`05d365198a…`](https://preprod.cardanoscan.io/transaction/05d365198a260c3a0439c1131646b3f06e78dbca66879d680877d6a586632553) and [`dee1a4d271…`](https://preprod.cardanoscan.io/transaction/dee1a4d2710ac27edd31e2ba3bef66d6606e1181dab0340abe3853c256e9ccd1) |
| Disarm | both sources above the line | [`d9f22d3903…`](https://preprod.cardanoscan.io/transaction/d9f22d390389b3916ac10eb559186c76414df596c11f073918197da0881f1de3) |
| Owner withdraws 100 DJED | owner signature; the guard steps aside | [`196f10e8db…`](https://preprod.cardanoscan.io/transaction/196f10e8dbfc4ae388a4854510fdf77a3a401a6baa2f7e13b3d49af83efb5227) |

The arm delay was 2 minutes and each window 10 minutes. Each swap was priced from a reading made after the arm and no more than 10 minutes old (the haven coin's readings no older either), so the two feed keys republished the $0.90 price 6 more times between swaps. The owner's floor was half the line, $0.485: while both sources read $0.40 the keeper armed but could not sell, and it started swapping only once the price came back above the floor. Each new window opened at the previous swap's upper validity bound, and the discount rose from 0.76% to 2.86% over the 30-minute auction. The keeper paid 0.1% of each payout to the operator as the protocol fee, rounded up (0.220973 USDM on a 220.9725 USDM payout).

Setup: the owner funded by the operator with 1,000 test USDA [`ad2ab7d2de…`](https://preprod.cardanoscan.io/transaction/ad2ab7d2de448332f82f1196f58db7b5da6faa6b7050449cbf09627fd0051d4a) and 400 test DJED [`30ce46de65…`](https://preprod.cardanoscan.io/transaction/30ce46de65a6e1f843d375ce55502cc5b5b8ca6e09f22867cac94f9d2aa1a810), and topped up with ADA for the reference scripts ([`bf27995524…`](https://preprod.cardanoscan.io/transaction/bf27995524c88d92d2330ea49b51f07317506e1f6dce7a47c5ebe51ebc82a70a), [`64165de041…`](https://preprod.cardanoscan.io/transaction/64165de0413a9acb4ca4d89fdac22624f58de56adb9425937565e10c7786b3c6), [`623d747e06…`](https://preprod.cardanoscan.io/transaction/623d747e06dc236ccfff9dbe835687ec99c2408ba3b706d849f8e2a394af9243), [`b20f821f4b…`](https://preprod.cardanoscan.io/transaction/b20f821f4b831dc7fd8e26d6a6c0a1f364589f0512ef6c342d48b6c7d759a359), [`cc384a12f5…`](https://preprod.cardanoscan.io/transaction/cc384a12f5d515688c6f9c9aa45f81cb892b62c012a075129ebdfeac4053b5c2), [`1165b5daa3…`](https://preprod.cardanoscan.io/transaction/1165b5daa362f89d1db5e3d1d7684af77977587fa7c2370997493bc461bfc0b9), [`6fa0c1239e…`](https://preprod.cardanoscan.io/transaction/6fa0c1239ed92d8722fd6ef633a70e9e1429392f6e87381d9aabfd82e728a400)); the keeper kept its coins from the v6 run (funded in [`8e1c042652…`](https://preprod.cardanoscan.io/transaction/8e1c042652c16cec6e4fb7645c1e92772eea66a897fcdc024caad40db80dcb79)). The second feed key funded [`1b6507583d…`](https://preprod.cardanoscan.io/transaction/1b6507583dc4273dfed67ac3a387c962d04d9f9542c3940afa9002c77d85288e) and handed the Orcfax-style feeds [`d3698feed9…`](https://preprod.cardanoscan.io/transaction/d3698feed96d31d04f5e801949d09abc9cb778accb00bf37ceab01fb4d07e7a0). Settings and wallet reference script [`caef3d6988…`](https://preprod.cardanoscan.io/transaction/caef3d6988dc88ca1b978ea473a973897684531aa92fa5a15eae6283e60d10d5), the guard reference script [`ab03c233bc…`](https://preprod.cardanoscan.io/transaction/ab03c233bc6a9543e0bcc353a2dfc850197a44b604c36afc801b2f3c62576d58), then the wallet mint with the guard (inline) and the deposit allow-list registered [`70cf83fb43…`](https://preprod.cardanoscan.io/transaction/70cf83fb4397de190f9e0392c74216209e85c60d75b539e97ba7c5bb00bf4cfb). The guard script went out before the mint because a resumed setup skipped a failed mint; `wallet-create` now mints first when it resumes, which keeps the guard's parameters private until its stake credential is registered. The demo coins and feeds were deployed earlier in [`db5589cefa…`](https://preprod.cardanoscan.io/transaction/db5589cefa8432daecc9773ece33a781de6daa7e399f892342a464948f4e9df5).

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
- The demo feeds are mocks of the Charli3 and Orcfax layouts. Since v8 the two sources answer to two keys: the operator publishes the Charli3-style feeds and a second key the Orcfax-style ones, so moving a coin's price on both takes both keys. Both keys are still mine, and the operator also mints the demo coins, haven included; a real haven's issuer would not run an oracle. Two colluding sources could sell down to the owner's floor (half the line), one window's share at a time, and no lower: the haven is valued at no more than $1. In production the two sources should come from different providers. A mainnet version must read real Charli3 and Orcfax outputs. On preprod today, those feeds are stale (Charli3 ADA/USD last updated in December 2025, Orcfax in June 2024), so the demo cannot use them. The guard does decode the real Charli3 ADA/USD datum (a test uses its bytes).
- Feeds are matched by their NFT alone. Whoever controls a feed's NFT controls its price.
- A systemic depeg of all the havens at once leaves nothing to swap into.
- A keeper picks each swap's validity range, up to `max_validity` (2 minutes in the demo), and the window that a swap opens starts at that swap's upper bound. A long range can push the next window later, so `max_validity` should stay short.
- Anyone can deposit ADA or a watched coin, so a stream of tiny deposits can contend for the wallet UTxO and delay a keeper. It cannot move funds out.
- See the threat model in [`spec/coral.md`](spec/coral.md) for the rest.

## License

Apache-2.0: see [`LICENSE`](LICENSE). The on-chain package declares the same in `on-chain/aiken.toml`.
