Holding 100,000 coins, line $0.97. Value at the end of the series, and the lowest value along the way.

| Incident | Low | End price | Hold: end (lowest) | Stop-loss at line: end (lowest) | Coral: end (lowest) | Coral evacuated, avg price |
|---|---|---|---|---|---|---|
| UST (TerraUSD) collapse, May 2022 | $0.050 | $0.157 | $15,707 ($5,000) | $93,400 ($93,400) | $85,652 ($85,208) | 100,000 at $0.857 |
| USDC depeg after the SVB failure, March 2023 | $0.805 | $1.000 | $100,003 ($86,267) | $93,300 ($93,300) | $87,918 ($86,011) | 99,999 at $0.879 |
| USDA (Anzens) depeg, January 2026 | $0.945 | $1.000 | $99,973 ($94,479) | $95,548 ($95,548) | $94,189 ($94,189) | 100,000 at $0.942 |
| DJED depeg, November 2026 | $0.967 | $1.084 | $108,357 ($96,667) | $96,839 ($96,839) | $108,357 ($96,667) | 0 at $0.000 |
| USDA (Anzens) dip, December 2026 (to 12 Dec) | $0.962 | $1.002 | $100,157 ($96,205) | $96,687 ($96,687) | $100,157 ($96,205) | 0 at $0.000 |

Coral's end value by depeg line (hold shown for reference):

| Incident | Hold | Line $0.97 | Line $0.95 | Line $0.9 | Line $0.85 |
|---|---|---|---|---|---|
| UST (TerraUSD) collapse, May 2022 | $15,707 | $85,652 | $85,652 | $77,217 | $77,096 |
| USDC depeg after the SVB failure, March 2023 | $100,003 | $87,918 | $88,043 | $100,003 | $100,003 |
| USDA (Anzens) depeg, January 2026 | $99,973 | $94,189 | $99,973 | $99,973 | $99,973 |
| DJED depeg, November 2026 | $108,357 | $108,357 | $108,357 | $108,357 | $108,357 |
| USDA (Anzens) dip, December 2026 (to 12 Dec) | $100,157 | $100,157 | $100,157 | $100,157 | $100,157 |

Assumptions: both oracle sources report the series price; a keeper takes all allowed trades;
the haven holds $1; the stop-loss fills its whole position at the first close at or below the
line, with no slippage. Sources and URLs are in each file under src/coral/incidents.
