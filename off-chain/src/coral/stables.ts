// The vetted list: the stablecoins an owner may pick when guarding a wallet,
// and the checks each one has to pass. This is off-chain policy for the setup
// step; the guard itself is unchanged and still enforces its own rules (two
// sources that share no feed, the arm delay, the floor) on each spend.
// Browser-safe.

import type { AssetId } from "./data.js";
import { keeperCapacity, type Pool } from "./replay.js";

export type OracleProvider = "Orcfax" | "Charli3" | "Pyth" | "Demo Charli3" | "Demo Orcfax";

/** One price feed for a coin, as a provider publishes it. */
export type FeedListing = {
  provider: OracleProvider;
  /** The provider's own name for the pair, e.g. "ADA-USDM". */
  pair: string;
  /** Where the provider takes the price from. */
  basis: "DEX pools" | "exchanges" | "demo key";
  /** The provider publishes it today. */
  live: boolean;
  /** The guard can decode this provider's on-chain layout. */
  guardReads: boolean;
  note?: string;
};

/** A pool a keeper can resell the depegged coin into. */
export type PoolListing = { dex: string; pair: string; tvlUsd: number; feeBps: number };

/** What stands behind the coin. Two coins backed by ADA fall together when ADA falls. */
export type Backing = "dollar reserves" | "ADA collateral";

export type StableListing = {
  symbol: string;
  asset: AssetId;
  decimals: number;
  issuer: string;
  backing: Backing;
  /** How the issuer describes it. */
  kind: string;
  status: "active" | "winding down";
  note?: string;
  feeds: FeedListing[];
  pools: PoolListing[];
};

export type StableList = {
  network: "mainnet" | "preprod";
  /** The day the facts below were checked. */
  asOf: string;
  sources: string[];
  coins: StableListing[];
  /** Preprod has no real pools: the demo keeper holds the haven coin itself. */
  poolsChecked: boolean;
};

/** Coral's bar for listing a coin. */
export const LISTING_RULES = {
  /** Independent providers whose live feed the guard can read. */
  minProviders: 2,
  /** Value of the deepest pool a keeper can resell into. */
  minPoolUsd: 250_000,
  /** The keeper's largest discount, which bounds what it can resell without a loss. */
  maxDiscountBps: 300,
} as const;

export type Check = { rule: "sources" | "issuer" | "pool"; pass: boolean; detail: string };
export type Vetting = { coin: StableListing; ok: boolean; checks: Check[] };

/** Providers with a live feed for the coin that the guard can read (a provider counts once). */
export const readableProviders = (c: StableListing): OracleProvider[] => [
  ...new Set(c.feeds.filter((f) => f.live && f.guardReads).map((f) => f.provider)),
];

export const deepestPool = (c: StableListing): PoolListing | undefined =>
  [...c.pools].sort((a, b) => b.tvlUsd - a.tvlUsd)[0];

/**
 * Dollars of the coin a keeper can buy at the full discount and resell into
 * `pool` without a loss, in one swap near the peg. The pool's price returns
 * to the market between windows, so this is a per-window figure.
 */
export function exitPerSwapUsd(pool: PoolListing, discountBps: number = LISTING_RULES.maxDiscountBps): number {
  const p: Pool = { tvlUsd: pool.tvlUsd, feeBps: pool.feeBps };
  return keeperCapacity(p, 1, discountBps);
}

const usd = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;

/** Run the listing checks on one coin. */
export function vet(coin: StableListing, list: Pick<StableList, "poolsChecked">): Vetting {
  const providers = readableProviders(coin);
  const pool = deepestPool(coin);
  const checks: Check[] = [
    {
      rule: "sources",
      pass: providers.length >= LISTING_RULES.minProviders,
      detail:
        providers.length === 0
          ? "no live feed the guard can read"
          : providers.length < LISTING_RULES.minProviders
            ? `one source the guard can read (${providers[0]}); the guard needs two that share no feed`
            : `two sources: ${providers.slice(0, 2).join(" and ")}`,
    },
    {
      rule: "issuer",
      pass: coin.status === "active",
      detail: coin.status === "active" ? `${coin.issuer} is issuing it` : (coin.note ?? `${coin.issuer} is winding it down`),
    },
    list.poolsChecked
      ? {
          rule: "pool",
          pass: !!pool && pool.tvlUsd >= LISTING_RULES.minPoolUsd,
          detail: pool
            ? `deepest pool ${pool.pair} on ${pool.dex}, ${usd(pool.tvlUsd)}: a keeper resells about ${usd(exitPerSwapUsd(pool))} per swap at the full discount`
            : "no pool to resell into",
        }
      : { rule: "pool", pass: true, detail: "no real pools on preprod; the demo keeper holds the haven coin" },
  ];
  return { coin, ok: checks.every((c) => c.pass), checks };
}

export const vetAll = (list: StableList): Vetting[] => list.coins.map((c) => vet(c, list));

/**
 * Why `haven` cannot pay out for `watched`, or undefined when it can. A haven
 * must pass the listing checks itself, come from another issuer, and not share
 * the watched coin's ADA collateral: fleeing into a coin that falls with it
 * protects nothing.
 */
export function havenProblem(watched: StableListing, haven: StableListing, list: StableList): string | undefined {
  if (haven.symbol === watched.symbol) return `${haven.symbol} cannot be its own haven`;
  if (!vet(haven, list).ok) return `${haven.symbol} does not pass the listing checks`;
  if (haven.issuer === watched.issuer) return `${haven.symbol} has the same issuer as ${watched.symbol}`;
  if (haven.backing === "ADA collateral" && watched.backing === "ADA collateral")
    return `${haven.symbol} and ${watched.symbol} are both backed by ADA, so they fall together`;
  return undefined;
}

/** The havens the list allows for a watched coin. */
export const havenChoices = (watched: StableListing, list: StableList): StableListing[] =>
  list.coins.filter((h) => !havenProblem(watched, h, list));

/** Look a coin up by its asset id. */
export const findListing = (list: StableList, asset: AssetId): StableListing | undefined =>
  list.coins.find((c) => c.asset.policy === asset.policy && c.asset.name === asset.name);

/**
 * Problems with a wallet's coins against the list: each watched coin must pass
 * the checks, and each haven must be allowed for each watched coin.
 */
export function walletCoinProblems(list: StableList, watched: AssetId[], havens: AssetId[]): string[] {
  const problems: string[] = [];
  const look = (a: AssetId, role: string) => {
    const c = findListing(list, a);
    if (!c) problems.push(`${role} ${a.policy}.${a.name} is not on the ${list.network} list`);
    return c;
  };
  const ws = watched.map((a) => look(a, "watched coin"));
  const hs = havens.map((a) => look(a, "haven"));
  for (const w of ws) {
    if (!w) continue;
    const v = vet(w, list);
    for (const c of v.checks) if (!c.pass) problems.push(`${w.symbol}: ${c.detail}`);
    for (const h of hs) {
      const why = h && havenProblem(w, h, list);
      if (why) problems.push(why);
    }
  }
  return [...new Set(problems)];
}

// ── Mainnet ──────────────────────────────────────────────────────────────────
// Asset ids, names and decimals: Koios mainnet asset_info and policy_asset_info.
// Orcfax feeds: github.com/orcfax/cer-feeds, feeds/mainnet/cer-feeds.json,
// version 2026.05.18.0001 (all hourly; ADA-USD from exchanges, 1% deviation;
// the coin pairs from DEX pools, 2% deviation). Charli3: its site says it no
// longer operates oracle feeds (2026). Pools: DefiLlama yields API, Minswap
// pools only, so depth on other DEXes is not counted; fee assumed 0.3%.

const orcfax = (pair: string, note?: string): FeedListing => ({
  provider: "Orcfax",
  pair,
  basis: "DEX pools",
  live: true,
  guardReads: true,
  ...(note ? { note } : {}),
});
const minswap = (pair: string, tvlUsd: number): PoolListing => ({ dex: "Minswap", pair, tvlUsd, feeBps: 30 });

export const MAINNET_STABLES: StableList = {
  network: "mainnet",
  asOf: "2026-12-17",
  poolsChecked: true,
  sources: [
    "Koios mainnet asset_info (asset ids, decimals)",
    "Orcfax mainnet CER feed list, version 2026.05.18.0001",
    "charli3.io: Charli3 no longer operates oracle feeds",
    "DefiLlama yields API, Minswap pools, 17 Dec 2026",
  ],
  coins: [
    {
      symbol: "USDCx",
      asset: { policy: "1f3aec8bfe7ea4fe14c5f121e2a92e301afe414147860d557cac7e34", name: "5553444378" },
      decimals: 6,
      issuer: "Circle",
      backing: "dollar reserves",
      kind: "USDC held 1:1 in Circle's xReserve",
      status: "active",
      feeds: [],
      pools: [minswap("ADA-USDCx", 112_229), minswap("USDCx-USDM", 48_014)],
    },
    {
      symbol: "USDM",
      asset: { policy: "c48cbb3d5e57ed56e276bc45f99ab39abe94e6cd7ac39fb402da47ad", name: "0014df105553444d" },
      decimals: 6,
      issuer: "Moneta",
      backing: "dollar reserves",
      kind: "fiat-backed",
      status: "active",
      feeds: [
        orcfax("ADA-USDM"),
        { provider: "Charli3", pair: "USDM-USD", basis: "exchanges", live: false, guardReads: true, note: "Charli3 stopped its feeds in 2026" },
      ],
      pools: [minswap("ADA-USDM", 625_937), minswap("USDCx-USDM", 48_014)],
    },
    {
      symbol: "USDA",
      asset: { policy: "fe7c786ab321f41c654ef6c1af7b3250a613c24e4213e0425a7ae456", name: "55534441" },
      decimals: 6,
      issuer: "Anzens",
      backing: "dollar reserves",
      kind: "fiat-backed (US Treasuries)",
      status: "active",
      feeds: [orcfax("ADA-USDA", "listed by Orcfax as a showcase feed")],
      pools: [minswap("ADA-USDA", 557_123)],
    },
    {
      symbol: "iUSD",
      asset: { policy: "f66d78b4a3cb3d37afa0ec36461e51ecbde00f26c8f0a68f94b69880", name: "69555344" },
      decimals: 6,
      issuer: "Indigo",
      backing: "ADA collateral",
      kind: "synthetic, minted against locked ADA",
      status: "active",
      feeds: [orcfax("ADA-iUSD")],
      pools: [minswap("ADA-iUSD", 116_993), minswap("DJED-iUSD", 37_503)],
    },
    {
      symbol: "DJED",
      asset: { policy: "8db269c3ec630e06ae29f74bc39edd1f87c819f1056206e879a1cd61", name: "446a65644d6963726f555344" },
      decimals: 6,
      issuer: "COTI",
      backing: "ADA collateral",
      kind: "overcollateralised by ADA",
      status: "winding down",
      note: "DJED shuts down on 31 December 2026",
      feeds: [orcfax("ADA-DJED")],
      pools: [minswap("ADA-DJED", 121_546), minswap("USDC-DJED", 37_573)],
    },
  ],
};

// ── Preprod demo ─────────────────────────────────────────────────────────────
// The demo coins stand in for USDA, DJED and USDM, and, once added, for USDC
// and USDT. Each has two demo feeds in the real providers' layouts, each
// published by its own key.

export type DemoCoinIds = { USDA: AssetId; DJED: AssetId; USDM: AssetId; USDC?: AssetId; USDT?: AssetId };

export function preprodDemoStables(ids: DemoCoinIds): StableList {
  const feeds = (coin: string): FeedListing[] => [
    { provider: "Demo Charli3", pair: `${coin}-USD`, basis: "demo key", live: true, guardReads: true },
    { provider: "Demo Orcfax", pair: `${coin}-ADA × ADA-USD`, basis: "demo key", live: true, guardReads: true },
  ];
  const coin = (symbol: keyof DemoCoinIds, issuer: string, backing: Backing, kind: string): StableListing => ({
    symbol: `t${symbol}`,
    asset: ids[symbol]!,
    decimals: 6,
    issuer,
    backing,
    kind,
    status: "active",
    feeds: feeds(symbol),
    pools: [],
  });
  return {
    network: "preprod",
    asOf: "2026-12-13",
    poolsChecked: false,
    sources: ["Coral's preprod demo deployment"],
    coins: [
      coin("USDA", "demo issuer A", "dollar reserves", "stands in for USDA"),
      coin("DJED", "demo issuer B", "ADA collateral", "stands in for DJED"),
      coin("USDM", "demo issuer C", "dollar reserves", "stands in for USDM"),
      ...(ids.USDC ? [coin("USDC", "demo issuer D", "dollar reserves", "stands in for USDC (USDCx on Cardano)")] : []),
      ...(ids.USDT ? [coin("USDT", "demo issuer E", "dollar reserves", "stands in for USDT (USDT0 on Cardano)")] : []),
    ],
  };
}
