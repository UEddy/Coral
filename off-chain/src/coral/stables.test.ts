import { describe, expect, it } from "vitest";

import { demoCoin, demoCoinIds, demoFeed, demoPricedAsset, demoScripts, deployedCoins, r } from "./client.js";

import {
  LISTING_RULES,
  MAINNET_STABLES,
  exitPerSwapUsd,
  havenChoices,
  havenProblem,
  preprodDemoStables,
  readableProviders,
  vet,
  vetAll,
  walletCoinProblems,
  type StableList,
  type StableListing,
} from "./stables.js";

const coin = (list: StableList, symbol: string) => list.coins.find((c) => c.symbol === symbol)!;
const demo = preprodDemoStables({
  USDA: { policy: "aa".repeat(28), name: "7455534441" },
  DJED: { policy: "aa".repeat(28), name: "74444a4544" },
  USDM: { policy: "aa".repeat(28), name: "745553444d" },
});

/** A mainnet-like coin that passes: two readable providers and a deep pool. */
const healthy = (symbol: string, issuer: string, backing: StableListing["backing"] = "dollar reserves"): StableListing => ({
  symbol,
  asset: { policy: "bb".repeat(28), name: Buffer.from(symbol).toString("hex") },
  decimals: 6,
  issuer,
  backing,
  kind: "test",
  status: "active",
  feeds: [
    { provider: "Orcfax", pair: `ADA-${symbol}`, basis: "DEX pools", live: true, guardReads: true },
    { provider: "Pyth", pair: `${symbol}-USD`, basis: "exchanges", live: true, guardReads: true },
  ],
  pools: [{ dex: "Minswap", pair: `ADA-${symbol}`, tvlUsd: 1_000_000, feeBps: 30 }],
});

describe("vetted stablecoin list", () => {
  it("asset ids are well formed and unique", () => {
    for (const list of [MAINNET_STABLES, demo]) {
      const ids = list.coins.map((c) => `${c.asset.policy}.${c.asset.name}`);
      expect(new Set(ids).size).toBe(ids.length);
      for (const c of list.coins) {
        expect(c.asset.policy).toMatch(/^[0-9a-f]{56}$/);
        expect(c.asset.name).toMatch(/^([0-9a-f]{2})+$/);
      }
    }
  });

  it("counts a provider once, and only live feeds the guard can read", () => {
    const c = healthy("TST", "x");
    c.feeds.push({ provider: "Orcfax", pair: "TST-USD", basis: "exchanges", live: true, guardReads: true });
    expect(readableProviders(c)).toEqual(["Orcfax", "Pyth"]);
    c.feeds[1].guardReads = false;
    expect(readableProviders(c)).toEqual(["Orcfax"]);
    expect(vet(c, MAINNET_STABLES).checks.find((k) => k.rule === "sources")!.pass).toBe(false);
  });

  it("no mainnet coin passes today: Charli3 stopped, so none has two sources the guard can read", () => {
    const vs = vetAll(MAINNET_STABLES);
    expect(vs.filter((v) => v.ok)).toEqual([]);
    for (const v of vs) expect(v.checks.find((k) => k.rule === "sources")!.pass).toBe(false);
    // USDM and USDA clear the issuer and pool checks; the second oracle is all they lack.
    for (const s of ["USDM", "USDA"]) {
      const v = vet(coin(MAINNET_STABLES, s), MAINNET_STABLES);
      expect(v.checks.filter((k) => !k.pass).map((k) => k.rule)).toEqual(["sources"]);
    }
  });

  it("refuses a coin whose issuer is winding it down", () => {
    const v = vet(coin(MAINNET_STABLES, "DJED"), MAINNET_STABLES);
    expect(v.checks.find((k) => k.rule === "issuer")).toMatchObject({ pass: false, detail: expect.stringContaining("31 December 2026") });
  });

  it("refuses a coin whose deepest pool is under the bar", () => {
    const c = healthy("TST", "x");
    c.pools[0].tvlUsd = LISTING_RULES.minPoolUsd - 1;
    expect(vet(c, MAINNET_STABLES).ok).toBe(false);
    c.pools[0].tvlUsd = LISTING_RULES.minPoolUsd;
    expect(vet(c, MAINNET_STABLES).ok).toBe(true);
  });

  it("exit per swap grows with pool depth and the discount", () => {
    const pool = { dex: "Minswap", pair: "ADA-USDM", tvlUsd: 1_000_000, feeBps: 30 };
    // (1 − 0.3%)/(1 − 3%) − 1 ≈ 2.78% of the coin side, $500,000 at the peg.
    expect(exitPerSwapUsd(pool)).toBeCloseTo(500_000 * (0.997 / 0.97 - 1), 0);
    expect(exitPerSwapUsd({ ...pool, tvlUsd: 2_000_000 })).toBeCloseTo(2 * exitPerSwapUsd(pool), 0);
    expect(exitPerSwapUsd(pool, 50)).toBeLessThan(exitPerSwapUsd(pool));
    // Below the pool fee, a keeper cannot resell at all.
    expect(exitPerSwapUsd(pool, 20)).toBe(0);
  });

  it("havens must pass, come from another issuer, and not share ADA collateral", () => {
    const a = healthy("AAA", "issuer 1");
    const b = healthy("BBB", "issuer 2");
    const sameIssuer = healthy("CCC", "issuer 1");
    const adaW = healthy("ADW", "issuer 3", "ADA collateral");
    const adaH = healthy("ADH", "issuer 4", "ADA collateral");
    const list: StableList = { ...MAINNET_STABLES, coins: [a, b, sameIssuer, adaW, adaH] };
    expect(havenProblem(a, b, list)).toBeUndefined();
    expect(havenProblem(a, a, list)).toMatch(/own haven/);
    expect(havenProblem(a, sameIssuer, list)).toMatch(/same issuer/);
    expect(havenProblem(adaW, adaH, list)).toMatch(/fall together/);
    expect(havenProblem(adaW, b, list)).toBeUndefined();
    expect(havenChoices(adaW, list).map((c) => c.symbol)).toEqual(["AAA", "BBB", "CCC"]);
  });

  it("the preprod demo wallet's coins pass: tUSDA and tDJED watched, tUSDM as haven", () => {
    expect(vetAll(demo).every((v) => v.ok)).toBe(true);
    expect(walletCoinProblems(demo, [coin(demo, "tUSDA").asset, coin(demo, "tDJED").asset], [coin(demo, "tUSDM").asset])).toEqual([]);
  });

  it("names the problems with a wallet's coins", () => {
    const usdm = coin(MAINNET_STABLES, "USDM").asset;
    const usdcx = coin(MAINNET_STABLES, "USDCx").asset;
    const problems = walletCoinProblems(MAINNET_STABLES, [usdm, { policy: "cc".repeat(28), name: "00" }], [usdcx]);
    expect(problems.some((p) => p.includes("not on the mainnet list"))).toBe(true);
    expect(problems.some((p) => p.startsWith("USDM: one source"))).toBe(true);
    expect(problems).toContain("USDCx does not pass the listing checks");
    expect(walletCoinProblems(demo, [coin(demo, "tUSDA").asset], [coin(demo, "tUSDA").asset])).toEqual(["tUSDA cannot be its own haven"]);
  });
});

describe("demo USDC and USDT", () => {
  const d = {
    networkId: 0 as const,
    operatorKeyHash: "06".repeat(28),
    feedAddress: "addr_test1vqr098q37rysdwu8qa7qxsrue4rmy569n6rwfq8v2fm2uwc5v5l2q",
    feedSeed: { txHash: "c6".repeat(32), outputIndex: 0 },
  };
  const added = { ...d, extraFeedSeed: { txHash: "a1".repeat(32), outputIndex: 1 } };

  it("are listed only once a deployment has added them", () => {
    expect(deployedCoins(d)).toEqual(["USDA", "DJED", "USDM"]);
    expect(preprodDemoStables(demoCoinIds(d)).coins.map((c) => c.symbol)).toEqual(["tUSDA", "tDJED", "tUSDM"]);
    expect(deployedCoins(added)).toEqual(["USDA", "DJED", "USDM", "USDC", "USDT"]);
    const list = preprodDemoStables(demoCoinIds(added));
    expect(list.coins.map((c) => c.symbol)).toEqual(["tUSDA", "tDJED", "tUSDM", "tUSDC", "tUSDT"]);
    expect(vetAll(list).every((v) => v.ok)).toBe(true);
  });

  it("read their feeds from a second feed policy, sharing the first set's ADA/USD", () => {
    expect(() => demoFeed(d, "C3-USDC-USD")).toThrow(/demo-add-stables/);
    const s = demoScripts(added);
    expect(s.extraFeedPolicy).toBeDefined();
    expect(s.extraFeedPolicy).not.toBe(s.feedPolicy);
    const usdc = demoPricedAsset(added, "USDC", r(97, 100));
    expect(usdc.sources[0].primary.token.policy).toBe(s.extraFeedPolicy);
    expect(usdc.sources[1].quote!.token.policy).toBe(s.feedPolicy);
    expect(demoCoin(added, "USDT").policy).toBe(s.coinPolicy);
  });
});
