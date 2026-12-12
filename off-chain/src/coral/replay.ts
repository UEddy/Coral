// Replay a real price history through Coral's rules, next to two baselines:
// holding, and a stop-loss that sells the whole balance at the depeg line. Coral is
// simulated with the same evacuation arithmetic the keeper uses
// (`quoteEvacuation`, which mirrors the validator), one keeper action per
// price point. Browser-safe.
//
// Simplifications, stated so the numbers are read correctly:
//   • both oracle sources report the series' price (no disagreement or lag);
//   • a keeper is always there to take the trade (the discount is its pay);
//   • the haven coin holds $1; the stop-loss fills at the observed close with
//     no slippage, which flatters the stop-loss.

import type { GuardConfig, PricedAsset, Rational, WatchState } from "./data.js";
import { IDLE } from "./data.js";
import { armExpiry, mayArm, quoteEvacuation } from "./client.js";
import { lte, type Quorum } from "./pricing.js";

export type PricePoint = { t: number; close: number; low: number };
export type Series = { name: string; title: string; source: string; url: string; points: PricePoint[] };

export type ReplayProfile = Pick<
  GuardConfig,
  "armDelay" | "fillBps" | "fillWindow" | "discountMinBps" | "discountMaxBps" | "auctionLen"
> & { threshold: number };

/** The profile the replay uses: a $0.97 line, 1 h arm delay, a third per hour, 0.5–3% over 6 h. */
export const REPLAY_PROFILE: ReplayProfile = {
  threshold: 0.97,
  armDelay: 3_600_000,
  fillBps: 3_300,
  fillWindow: 3_600_000,
  discountMinBps: 50,
  discountMaxBps: 300,
  auctionLen: 6 * 3_600_000,
};

const SCALE = 1_000_000n;
const rat = (x: number): Rational => ({ num: BigInt(Math.round(x * 1e6)), den: 1_000_000n });
const usd = (q: bigint) => Number(q) / Number(SCALE);

export type StrategyResult = {
  /** Portfolio value at the end of the series, in USD. */
  final: number;
  /** Lowest portfolio value along the way, in USD. */
  trough: number;
};

export type ReplayAction = {
  t: number;
  kind: "arm" | "disarm" | "evacuate";
  price: number;
  take?: number;
  paid?: number;
};

export type ReplayResult = {
  series: string;
  title: string;
  minPrice: number;
  finalPrice: number;
  hold: StrategyResult;
  stopLoss: StrategyResult & { soldAt: number | null };
  coral: StrategyResult & {
    evacuated: number;
    received: number;
    averagePrice: number;
    firstArm: number | null;
    actions: ReplayAction[];
  };
  /** Portfolio values per point, for charts: [t, hold, stopLoss, coral]. */
  curve: [number, number, number, number][];
};

export function replay(series: Series, holding = 100_000, profile: ReplayProfile = REPLAY_PROFILE): ReplayResult {
  const pts = series.points;
  const line = rat(profile.threshold);
  const asset = { scale: SCALE, threshold: line } as PricedAsset;
  const haven = { scale: SCALE, threshold: rat(0.99) } as PricedAsset;
  const config = { ...profile, watched: [asset], havens: [haven] } as unknown as GuardConfig;
  const havenQuorum: Quorum = {
    low: rat(1),
    high: rat(1),
    agree: true,
    fresh: true,
    impaired: false,
    recovered: true,
    healthy: true,
  };

  // Hold
  const holdValues = pts.map((p) => holding * p.close);

  // Stop-loss at the line, all at once
  const sell = pts.findIndex((p) => p.close <= profile.threshold);
  const soldAt = sell >= 0 ? pts[sell].close : null;
  const slValues = pts.map((p, i) => (sell >= 0 && i >= sell ? holding * (soldAt as number) : holding * p.close));

  // Coral
  let balance = BigInt(holding) * SCALE;
  let received = 0n;
  let state: WatchState = { ...IDLE };
  let firstArm: number | null = null;
  const actions: ReplayAction[] = [];
  const coralValues: number[] = [];
  for (const p of pts) {
    const now = p.t;
    const price = rat(p.close);
    const q: Quorum = {
      low: price,
      high: price,
      agree: true,
      fresh: true,
      impaired: lte(price, line),
      recovered: !lte(price, line),
      healthy: false,
    };
    if (state.armedAt !== 0n && q.recovered) {
      state = { ...state, armedAt: 0n };
      actions.push({ t: now, kind: "disarm", price: p.close });
    } else if (mayArm(profile, state, now)) {
      if (q.impaired && balance > 0n) {
        // The clock starts at the arm transaction's upper bound (a minute on).
        state = { ...state, armedAt: BigInt(now + 60_000) };
        firstArm ??= now;
        actions.push({ t: now, kind: "arm", price: p.close });
      }
    } else if (
      now >= Number(state.armedAt) + profile.armDelay &&
      now + 60_000 <= armExpiry(profile, state.armedAt) &&
      balance > 0n
    ) {
      // Each keeper transaction asks for a one-minute validity window.
      const quote = quoteEvacuation(config, state, balance, q, havenQuorum, 0, 0, now, now + 60_000);
      if (quote.take > 0n) {
        balance -= quote.take;
        received += quote.owed;
        state = quote.next;
        actions.push({ t: now, kind: "evacuate", take: usd(quote.take), paid: usd(quote.owed), price: p.close });
      }
    }
    coralValues.push(usd(received) + usd(balance) * p.close);
  }
  const evacuated = holding - usd(balance);
  return {
    series: series.name,
    title: series.title,
    minPrice: Math.min(...pts.map((p) => p.low)),
    finalPrice: pts[pts.length - 1].close,
    hold: { final: holdValues[holdValues.length - 1], trough: Math.min(...holdValues) },
    stopLoss: { final: slValues[slValues.length - 1], trough: Math.min(...slValues), soldAt },
    coral: {
      final: coralValues[coralValues.length - 1],
      trough: Math.min(...coralValues),
      evacuated,
      received: usd(received),
      averagePrice: evacuated > 0 ? usd(received) / evacuated : 0,
      firstArm,
      actions,
    },
    curve: pts.map((p, i) => [p.t, holdValues[i], slValues[i], coralValues[i]]),
  };
}
