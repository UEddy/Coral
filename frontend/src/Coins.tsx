import { useState } from "react";

import {
  LISTING_RULES,
  MAINNET_STABLES,
  type StableList,
  type StableListing,
  deepestPool,
  demoCoin,
  exitPerSwapUsd,
  havenChoices,
  preprodDemoStables,
  readableProviders,
  vet,
} from "coral-off-chain";

import { deployment } from "./chain";

// The vetted list: which stablecoins an owner may guard, and why the others
// are not on it yet. Pool depth reads like the gauges' water: the listing bar
// is marked on each coin's depth the way the depeg line is marked on a peg.

const demoList: StableList | null = deployment.demo
  ? preprodDemoStables({
      USDA: demoCoin(deployment.demo, "USDA"),
      DJED: demoCoin(deployment.demo, "DJED"),
      USDM: demoCoin(deployment.demo, "USDM"),
    })
  : null;

const short = (n: number) => (n >= 1_000_000 ? `$${(n / 1e6).toFixed(1)}M` : `$${Math.round(n / 1000)}k`);
const usd = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;

/** The deepest pool on the list, or twice the bar, sets the depth scale. */
const depthScale = (list: StableList) =>
  Math.max(2 * LISTING_RULES.minPoolUsd, ...list.coins.map((c) => deepestPool(c)?.tvlUsd ?? 0));

function Mark({ pass }: { pass: boolean }) {
  return (
    <span className={pass ? "check pass" : "check fail"}>
      <span className="sr-only">{pass ? "Passes: " : "Fails: "}</span>
    </span>
  );
}

function sourcesText(c: StableListing): { head: string; sub?: string } {
  const p = readableProviders(c);
  const stopped = c.feeds.filter((f) => !f.live).map((f) => `${f.provider} stopped its feed`);
  if (p.length >= LISTING_RULES.minProviders) return { head: `${p[0]} and ${p[1]}` };
  if (p.length === 1) return { head: `${p[0]} only`, sub: stopped[0] ?? "a second source is needed" };
  return { head: "No price feed", sub: "no provider the guard can read publishes one" };
}

function CoinRow({ c, list, scale }: { c: StableListing; list: StableList; scale: number }) {
  const v = vet(c, list);
  const pass = (rule: string) => v.checks.find((k) => k.rule === rule)!.pass;
  const src = sourcesText(c);
  const pool = deepestPool(c);
  const havens = v.ok ? havenChoices(c, list) : [];
  return (
    <li className={v.ok ? "coin-row ok" : "coin-row"}>
      <div className="coin-id">
        <b>{c.symbol}</b>
        <span>
          {c.issuer}, {c.kind}
        </span>
      </div>
      <div className="coin-check">
        <Mark pass={pass("sources")} />
        <span>
          <i className="cell-label">Price sources</i>
          {src.head}
          {src.sub && <small>{src.sub}</small>}
        </span>
      </div>
      <div className="coin-check">
        <Mark pass={pass("issuer")} />
        <span>
          <i className="cell-label">Issuer</i>
          {c.status === "active" ? "Being issued" : (c.note ?? "Winding down")}
        </span>
      </div>
      <div className="coin-check depth-cell">
        <Mark pass={pass("pool")} />
        {list.poolsChecked && pool ? (
          <span className="depth-wrap">
            <i className="cell-label">Deepest pool, against the {short(LISTING_RULES.minPoolUsd)} bar</i>
            <span
              className="depth"
              role="img"
              aria-label={`Deepest pool ${short(pool.tvlUsd)}; the listing bar is ${short(LISTING_RULES.minPoolUsd)}`}
            >
              <span className="depth-fill" style={{ width: `${(100 * pool.tvlUsd) / scale}%` }} />
              <span className="depth-bar" style={{ left: `${(100 * LISTING_RULES.minPoolUsd) / scale}%` }} />
            </span>
            <span>
              {short(pool.tvlUsd)} in {pool.pair} on {pool.dex}
              <small>a keeper resells about {usd(exitPerSwapUsd(pool))} per swap</small>
            </span>
          </span>
        ) : list.poolsChecked ? (
          <span>No pool to resell into</span>
        ) : (
          <span>
            No real pools on preprod
            <small>the demo keeper holds the haven coin</small>
          </span>
        )}
      </div>
      {v.ok && (
        <p className="coin-havens">
          Can pay out in {havens.length ? havens.map((h) => h.symbol).join(" or ") : "no coin on the list yet"}
        </p>
      )}
    </li>
  );
}

export function Coins() {
  const [net, setNet] = useState<"mainnet" | "preprod">("mainnet");
  const list = net === "preprod" && demoList ? demoList : MAINNET_STABLES;
  const ready = list.coins.filter((c) => vet(c, list).ok).length;
  const scale = depthScale(MAINNET_STABLES);
  return (
    <div className="coins-wrap">
      <div className="coins-head">
        <p className="coins-count" aria-live="polite">
          <b>
            {ready} of {list.coins.length}
          </b>{" "}
          {list.network === "mainnet" ? "mainnet coins pass today" : "demo coins pass on preprod"}
        </p>
        {demoList && (
          <div className="toggle" role="group" aria-label="Which network's list">
            <button type="button" aria-pressed={net === "mainnet"} onClick={() => setNet("mainnet")}>
              Mainnet
            </button>
            <button type="button" aria-pressed={net === "preprod"} onClick={() => setNet("preprod")}>
              Preprod demo
            </button>
          </div>
        )}
      </div>
      <div className="coins-cols" aria-hidden="true">
        <span>Coin</span>
        <span>Two price sources</span>
        <span>Issuer</span>
        <span>{list.poolsChecked ? `Deepest pool, against the ${short(LISTING_RULES.minPoolUsd)} bar` : "Pool"}</span>
      </div>
      <ul className="coins">
        {list.coins.map((c) => (
          <CoinRow key={c.symbol} c={c} list={list} scale={scale} />
        ))}
      </ul>
      <p className="coins-after">
        {list.network === "mainnet" ? (
          <>
            What mainnet lacks is a second price source the guard can read. Charli3 stopped running its oracle feeds in
            2026, which leaves Orcfax. Pyth is the likely second source; reading it means adding its layout to the guard.
            USDM and USDA clear the other two checks today.
          </>
        ) : (
          <>The demo wallet guards tUSDA and tDJED and pays out in tUSDM, which the list allows for both.</>
        )}
      </p>
      <p className="note">
        A haven must pass too, come from another issuer, and not share ADA collateral with the coin it replaces. Checked{" "}
        {list.asOf}: {list.sources.join("; ")}.{list.poolsChecked && " Pools on other DEXes are not counted."}
      </p>
    </div>
  );
}
