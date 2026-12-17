// The app's connection to Cardano preprod, and the live data it shows.

import {
  assetQuorum,
  chainTime,
  type CoralContext,
  createProvider,
  DEMO_COINS,
  type DemoCoin,
  demoCoin,
  demoGuardConfig,
  fetchDemoFeeds,
  fetchWallet,
  type GuardConfig,
  type GuardedWalletSpec,
  mulR,
  observe,
  type Observation,
  feedKey,
  preprodDeployment,
  type PricedAsset,
  type ProviderConfig,
  type Quorum,
  type Rational,
  type UTxO,
  type WalletView,
} from "coral-off-chain";

const kind = (import.meta.env.VITE_PROVIDER ?? "koios").trim().toLowerCase();
const apiKey = (import.meta.env.VITE_PROVIDER_API_KEY ?? "").trim();
// A provider endpoint of your own, such as a Demeter Blockfrost or Koios URL that carries its key.
const baseUrl = (import.meta.env.VITE_PROVIDER_URL ?? "").trim();

export const providerConfig: ProviderConfig =
  kind === "blockfrost" && (apiKey || baseUrl)
    ? { kind: "blockfrost", network: "preprod", apiKey, baseUrl: baseUrl || undefined }
    : // Same-origin by default: the dev server forwards /koios to preprod.koios.rest (see vite.config.ts).
      { kind: "koios", network: "preprod", apiKey: apiKey || undefined, baseUrl: baseUrl || `${location.origin}/koios` };

export const providerName = providerConfig.kind === "blockfrost" ? "Blockfrost" : "Koios";

export const ctx: CoralContext = { provider: createProvider(providerConfig), network: "preprod", networkId: 0 };

export const deployment = preprodDeployment;

/** The guard configuration the app reads prices with: the demo wallet's, or the demo default. */
export function activeConfig(): GuardConfig | null {
  if (deployment.wallet) return deployment.wallet.config;
  if (deployment.demo) return demoGuardConfig(deployment.demo, "00".repeat(28), "addr_test1vqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqd9tg5t");
  return null;
}

export function coinName(a: PricedAsset): DemoCoin {
  return DEMO_COINS.find((c) => demoCoin(deployment.demo!, c).name === a.asset.name) ?? "USDA";
}

export type GaugeData = {
  coin: DemoCoin;
  role: "watched" | "haven";
  asset: PricedAsset;
  quorum: Quorum;
  /** The two sources' USD prices: [Charli3-style, Orcfax-style]. */
  sources: [Rational, Rational];
  updated: number;
};

export type Snapshot = {
  now: number;
  gauges: GaugeData[];
  feeds: UTxO[];
  wallet: WalletView | null;
};

function sourcePrices(asset: PricedAsset, obs: Observation): [Rational, Rational] {
  const price = (i: 0 | 1) => {
    const s = asset.sources[i];
    const p = obs.get(feedKey(s.primary))!.reading.price;
    return s.quote ? mulR(p, obs.get(feedKey(s.quote))!.reading.price) : p;
  };
  return [price(0), price(1)];
}

/** The feeds, the chain time and a guarded wallet: the demo wallet unless another spec is given. */
export async function loadSnapshot(spec: GuardedWalletSpec | undefined = deployment.wallet): Promise<Snapshot | null> {
  const config = activeConfig();
  if (!deployment.demo || !config) return null;
  const [now, feedMap] = await Promise.all([chainTime(ctx.provider), fetchDemoFeeds(ctx, deployment.demo)]);
  const feeds = Object.values(feedMap);
  const obs = observe(config, feeds);
  const updated = Math.max(...[...obs.values()].map((o) => o.reading.created));
  const gauges: GaugeData[] = [
    ...config.watched.map((a) => ({ role: "watched" as const, a })),
    ...config.havens.map((a) => ({ role: "haven" as const, a })),
  ].map(({ role, a }) => ({
    coin: coinName(a),
    role,
    asset: a,
    quorum: assetQuorum(config, a, obs, now),
    sources: sourcePrices(a, obs),
    updated,
  }));
  const wallet = spec ? await fetchWallet(ctx, spec).catch(() => null) : null;
  return { now, gauges, feeds, wallet };
}

export const toNum = (r: Rational) => Number(r.num) / Number(r.den);

export const usd = (x: number, digits = 4) => `$${x.toFixed(digits)}`;

export const units = (q: bigint) =>
  (Number(q) / 1e6).toLocaleString("en-US", { maximumFractionDigits: 2 });

export const clock = (t: number) =>
  new Date(t).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

/**
 * The board as it stood during the depeg I ran on preprod (see preprodRun.ts):
 * USDA at $0.90 on both sources, DJED and USDM at $1. Built from the deployed
 * configuration alone, so it shows without a chain read.
 */
export function recordedDepeg(at: number): GaugeData[] {
  const config = activeConfig();
  if (!config) return [];
  const usd = (x: number): Rational => ({ num: BigInt(Math.round(x * 1e6)), den: 1_000_000n });
  const quorum = (price: number, impaired: boolean): Quorum => ({
    low: usd(price),
    high: usd(price),
    agree: true,
    fresh: true,
    impaired,
    recovered: !impaired,
    healthy: !impaired,
  });
  return [
    ...config.watched.map((a) => ({ role: "watched" as const, a })),
    ...config.havens.map((a) => ({ role: "haven" as const, a })),
  ].map(({ role, a }) => {
    const coin = coinName(a);
    const price = coin === "USDA" ? 0.9 : 1;
    return { coin, role, asset: a, quorum: quorum(price, price < 1), sources: [usd(price), usd(price)], updated: at };
  });
}
