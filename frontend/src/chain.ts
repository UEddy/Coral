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
  mulR,
  observe,
  type Observation,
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

export const providerConfig: ProviderConfig =
  kind === "blockfrost" && apiKey
    ? { kind: "blockfrost", network: "preprod", apiKey }
    : // Same-origin: the dev server forwards /koios to preprod.koios.rest (see vite.config.ts).
      { kind: "koios", network: "preprod", apiKey: apiKey || undefined, baseUrl: `${location.origin}/koios` };

export const providerName = providerConfig.kind === "blockfrost" ? "Blockfrost" : "Koios";

export const ctx: CoralContext = { provider: createProvider(providerConfig), network: "preprod", networkId: 0 };

export const deployment = preprodDeployment;

/** The guard configuration the app reads prices with: the demo wallet's, or the demo default. */
export function activeConfig(): GuardConfig | null {
  if (deployment.wallet) return deployment.wallet.config;
  if (deployment.demo) return demoGuardConfig(deployment.demo, "00".repeat(28));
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
    const unit = (f: { token: { policy: string; name: string } }) => f.token.policy + f.token.name;
    const p = obs.get(unit(s.primary))!.reading.price;
    return s.quote ? mulR(p, obs.get(unit(s.quote))!.reading.price) : p;
  };
  return [price(0), price(1)];
}

export async function loadSnapshot(): Promise<Snapshot | null> {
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
  const wallet = deployment.wallet ? await fetchWallet(ctx, deployment.wallet).catch(() => null) : null;
  return { now, gauges, feeds, wallet };
}

export const toNum = (r: Rational) => Number(r.num) / Number(r.den);

export const usd = (x: number, digits = 4) => `$${x.toFixed(digits)}`;

export const units = (q: bigint) =>
  (Number(q) / 1e6).toLocaleString("en-US", { maximumFractionDigits: 2 });

export const clock = (t: number) =>
  new Date(t).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
