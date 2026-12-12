# Why we built Coral

## A stablecoin is a promise about one number

Holding a stablecoin is a bet that one price stays at $1. On most days it does. On the days it doesn't, the holder who acts first loses the least, and the holder who is asleep, travelling or simply not watching takes the full drop.

That has happened on Cardano more than once. USDA fell to $0.945 in January 2026. DJED fell to $0.967 in November, and its unminting has frozen before when its reserve ratio dropped. USDA dipped again this month, to $0.962. None of these were collapses, and all of them recovered. They were still days when a holder with real money had to decide, quickly and alone, whether to sell.

Elsewhere the same thing went much further. USDC traded at $0.87 the weekend Silicon Valley Bank failed in March 2023. UST, which held tens of billions of dollars, went to a few cents in May 2022.

## Selling in a hurry is its own loss

In November 2025 a holder swapped ADA into USDA through a pool that held about $1.9 million. The trade was far larger than the pool, and the holder lost more than $6 million to slippage. Anzens pointed out that the coin itself was fine; the pool was too thin.

That one trade explains most of Coral's design. Cardano's stablecoin market is small, about $56 to 59 million in total in November 2026, so a big exit made all at once can do more damage than the depeg it was meant to escape. The right response to a falling coin is to leave early, in limited amounts, at a price someone has checked.

We tested that against five real depegs. In a pool the size of that USDA pool, selling 1 million coins in one swap at a $0.97 line kept 46 to 47% of their value. Coral, which lets a keeper take only what it can resell there within its discount, kept 72% through the UST collapse and 95% or more in the depegs that recovered. The tables are in [`off-chain/replay/RESULTS.md`](off-chain/replay/RESULTS.md).

## What we looked for and didn't find

Before writing code we went through what other teams in this hackathon were building (vesting, escrow, savings circles and AI-agent wallets were already crowded) and through Cardano's own failures: exploits, oracle questions, thin liquidity and the depegs above. We searched for an automatic depeg exit for Cardano stablecoin holders and found none on chain. The options were to watch the price yourself, hand your keys to a bot, or move your coins to an exchange.

ContractsLibrary's smart wallet made a fourth option possible. A wallet can register spender scripts that run on each spend, so a rule can live inside the wallet itself, where the owner's funds already are.

## The rules, and why each one is there

- **Two price sources must agree.** One wrong oracle reading should never move money. Coral reads a Charli3-style feed and an Orcfax-style feed, both must be fresh, and they must agree within 1%.
- **Arm first, then wait.** A dip has to last through the arm delay before anything leaves, so a single bad block cannot trigger a sale.
- **Leave in slices.** Each window lets only part of the balance go. That is the lesson of the $6 million trade.
- **Get paid in the same transaction.** The healthy coin lands at the owner's harbor address in the transaction that takes the depegged one, at the cautious price: the falling coin valued at the higher source, the healthy coin at the lower.
- **A discount that rises with time.** The keeper earns a discount that starts at 0.5% and climbs to 3% as the depeg goes on, so the owner pays the going price for urgency and keepers have a reason to show up.
- **Arms expire.** Nobody is paid to disarm, so an arm left behind after a recovery expires after the arm delay plus two auction lengths. A later dip has to be armed again and wait again.
- **Anyone can be the keeper.** The keeper key is public on purpose. The contract, not the key, decides what a keeper may do: it cannot touch other coins, cannot take ADA and cannot reach the owner's branch. The owner can withdraw at any time.

## Why "Coral"

A coral reef sits offshore and breaks waves before they reach the coast; studies of reefs worldwide find they take out most of a wave's energy (Ferrario et al., *Nature Communications*, 2014, put it at 97% on average). Coral does the same job for a wallet. It doesn't stop the storm. It takes the force out of it before it reaches your balance.

The mark is a branch of staghorn coral with a wave breaking across its crown.

## Where it stands

Coral runs on preprod today. A full depeg ran on chain on 12 December 2026: arm, three swaps with the discount rising from 0.52% to its 3% cap, disarm and an owner withdrawal, with the operator, the keeper and the owner each on their own key. The transactions are listed in the [README](README.md#a-depeg-run-on-preprod). The demo price feeds are mocks that follow the real oracle layouts, and the code is unaudited.

The path to mainnet is to read live Charli3 and Orcfax outputs, have the contracts reviewed, and start with treasuries that hold stablecoins and cannot watch a screen all weekend.
