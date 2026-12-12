// `just replay`: run every incident in replay/data through Coral and the two
// baselines, write replay/results.json and print a Markdown table.

import { readdirSync, readFileSync, writeFileSync } from "node:fs";

import { REPLAY_PROFILE, replay, type Series } from "./coral/replay.js";

const dir = "replay/data";
const holding = 100_000;
const results = readdirSync(dir)
  .filter((f) => f.endsWith(".json"))
  .sort()
  .map((f) => replay(JSON.parse(readFileSync(`${dir}/${f}`, "utf-8")) as Series, holding));

writeFileSync("replay/results.json", `${JSON.stringify({ profile: REPLAY_PROFILE, holding, results })}\n`);

const money = (x: number) => `$${Math.round(x).toLocaleString("en-US")}`;
const lines = [
  `Holding ${holding.toLocaleString("en-US")} coins, line $${REPLAY_PROFILE.threshold}. Value at the end of the series, and the lowest value along the way.`,
  "",
  "| Incident | Low | End price | Hold: end (lowest) | Stop-loss at line: end (lowest) | Coral: end (lowest) | Coral evacuated, avg price |",
  "|---|---|---|---|---|---|---|",
  ...results.map(
    (r) =>
      `| ${r.title} | $${r.minPrice.toFixed(3)} | $${r.finalPrice.toFixed(3)} | ${money(r.hold.final)} (${money(r.hold.trough)}) | ` +
      `${money(r.stopLoss.final)} (${money(r.stopLoss.trough)}) | ${money(r.coral.final)} (${money(r.coral.trough)}) | ` +
      `${Math.round(r.coral.evacuated).toLocaleString("en-US")} at $${r.coral.averagePrice.toFixed(3)} |`,
  ),
];
// The owner chooses the line: a lower one costs less in depegs that recover
// and saves less in collapses.
const series = readdirSync(dir)
  .filter((f) => f.endsWith(".json"))
  .sort()
  .map((f) => JSON.parse(readFileSync(`${dir}/${f}`, "utf-8")) as Series);
const thresholds = [0.97, 0.95, 0.9, 0.85];
lines.push(
  "",
  "Coral's end value by depeg line (hold shown for reference):",
  "",
  `| Incident | Hold | ${thresholds.map((t) => `Line $${t}`).join(" | ")} |`,
  `|---|---|${thresholds.map(() => "---").join("|")}|`,
  ...series.map((s) => {
    const hold = replay(s, holding).hold.final;
    const cells = thresholds.map((t) => money(replay(s, holding, { ...REPLAY_PROFILE, threshold: t }).coral.final));
    return `| ${s.title} | ${money(hold)} | ${cells.join(" | ")} |`;
  }),
  "",
  "Assumptions: both oracle sources report the series price; a keeper takes every allowed trade;",
  "the haven holds $1; the stop-loss fills its whole position at the first close at or below the",
  "line, with no slippage. Sources and URLs are in each file under replay/data.",
);
writeFileSync("replay/RESULTS.md", `${lines.join("\n")}\n`);
console.log(lines.join("\n"));
