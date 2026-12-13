Holding 100,000 coins, line $0.97. Value at the end of the series, and the lowest value along the way.

| Incident | Low | End price | Hold: end (lowest) | Stop-loss at line: end (lowest) | Coral: end (lowest) | Coral evacuated, avg price |
|---|---|---|---|---|---|---|
| UST (TerraUSD) collapse, May 2022 | $0.050 | $0.157 | $15,707 ($5,000) | $93,400 ($93,400) | $85,975 ($83,690) | 100,000 at $0.860 |
| USDC depeg after the SVB failure, March 2023 | $0.805 | $1.000 | $100,003 ($86,267) | $93,300 ($93,300) | $88,361 ($86,011) | 99,452 at $0.883 |
| USDA (Anzens) depeg, January 2026 | $0.945 | $1.000 | $99,973 ($94,479) | $95,548 ($95,548) | $94,458 ($94,454) | 99,978 at $0.945 |
| DJED depeg, November 2026 | $0.967 | $1.084 | $108,357 ($96,667) | $96,839 ($96,839) | $108,357 ($96,667) | 0 at $0.000 |
| USDA (Anzens) dip, December 2026 (to 12 Dec) | $0.962 | $1.002 | $100,157 ($96,205) | $96,687 ($96,687) | $100,157 ($96,205) | 0 at $0.000 |

Coral's end value by depeg line (hold shown for reference):

| Incident | Hold | Line $0.97 | Line $0.95 | Line $0.9 | Line $0.85 |
|---|---|---|---|---|---|
| UST (TerraUSD) collapse, May 2022 | $15,707 | $85,975 | $85,975 | $76,116 | $74,431 |
| USDC depeg after the SVB failure, March 2023 | $100,003 | $88,361 | $89,168 | $100,003 | $100,003 |
| USDA (Anzens) depeg, January 2026 | $99,973 | $94,458 | $99,973 | $99,973 | $99,973 |
| DJED depeg, November 2026 | $108,357 | $108,357 | $108,357 | $108,357 | $108,357 |
| USDA (Anzens) dip, December 2026 (to 12 Dec) | $100,157 | $100,157 | $100,157 | $100,157 | $100,157 |

With slippage: all three strategies sell into one constant-product pool holding $1.9M at $1 (the size of
the USDA pool in the November 2025 swap), fee 0.3%, line $0.97. The stop-loss sells the whole balance in one swap.
The timed sale uses the same trigger, then sells a third of the starting balance at each of three hourly
closes, with no arm delay, no second source and no stop on a recovery. Coral's keeper takes only what it
can resell into the pool within its discount. End value as a share of the starting holding,
stop-loss / timed sale / Coral (Coral in bold where it swapped and beats both; "held" where it never swapped):

| Incident | $10,000 held | $100,000 held | $1,000,000 held | $6,000,000 held |
|---|---|---|---|---|
| UST (TerraUSD) collapse, May 2022 | 92.2% / 93.0% / 86.0% | 84.5% / 90.3% / 82.1% | 46.2% / 69.7% / **71.7%** | 13.1% / 30.7% / 29.2% |
| USDC depeg after the SVB failure, March 2023 | 92.1% / 88.7% / 88.4% | 84.4% / 86.1% / **89.3%** | 46.1% / 66.8% / **95.4%** | 13.1% / 29.8% / **99.2%** |
| USDA (Anzens) depeg, January 2026 | 94.3% / 96.0% / 94.5% | 86.4% / 93.1% / **94.2%** | 47.0% / 71.6% / **95.4%** | 13.3% / 31.4% / **99.2%** |
| DJED depeg, November 2026 | 95.6% / 96.4% / 108.4% held | 87.5% / 93.5% / 108.4% held | 47.4% / 71.9% / 108.4% held | 13.4% / 31.5% / 108.4% held |
| USDA (Anzens) dip, December 2026 (to 12 Dec) | 95.4% / 96.6% / 100.2% held | 87.4% / 93.7% / 100.2% held | 47.4% / 72.0% / 100.2% held | 13.4% / 31.5% / 100.2% held |

The pool's price is assumed to return to the series price between points (arbitrage), which
favours Coral's slices; a real keeper can also sell elsewhere, which favours Coral too.

Assumptions: both oracle sources report the series price; a keeper takes all allowed trades;
the haven holds $1; outside the slippage table, the stop-loss fills its whole position at the
first close at or below the line, with no slippage. Sources and URLs are in each file under src/coral/incidents.
