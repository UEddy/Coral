// Off-chain mirror of on-chain/lib/coral/pricing.ak and oracle.ak, in bigint.
// Keepers and the frontend use it to compute exactly what the validator will
// demand, so a transaction is never built that the chain would refuse.

import type { FeedLayout, PlutusJson, PricedAsset, Rational } from "./data.js";

export const BPS = 10_000n;

export const lte = (a: Rational, b: Rational) => a.num * b.den <= b.num * a.den;
export const minR = (a: Rational, b: Rational) => (lte(a, b) ? a : b);
export const maxR = (a: Rational, b: Rational) => (lte(a, b) ? b : a);
export const mulR = (a: Rational, b: Rational): Rational => ({ num: a.num * b.num, den: a.den * b.den });
export const toNumber = (r: Rational) => Number(r.num) / Number(r.den);

export function agree(a: Rational, b: Rational, toleranceBps: number): boolean {
  const lo = minR(a, b);
  const hi = maxR(a, b);
  const diffNum = hi.num * lo.den - lo.num * hi.den;
  const diffDen = hi.den * lo.den;
  return diffNum * BPS * lo.den <= BigInt(toleranceBps) * lo.num * diffDen;
}

export const ceilDiv = (n: bigint, d: bigint) => (n + d - 1n) / d;

export function discountBps(elapsedMs: number, auctionLen: number, minBps: number, maxBps: number): number {
  const t = Math.min(Math.max(elapsedMs, 0), auctionLen);
  // Integer floor, exactly as on-chain.
  return Number(BigInt(minBps) + (BigInt(maxBps - minBps) * BigInt(Math.floor(t))) / BigInt(auctionLen));
}

export function requiredPayout(
  quantity: bigint,
  impairedPrice: Rational,
  impairedScale: bigint,
  havenPrice: Rational,
  havenScale: bigint,
  discount: number,
): bigint {
  const num = quantity * impairedPrice.num * havenPrice.den * havenScale * (BPS - BigInt(discount));
  const den = impairedPrice.den * havenPrice.num * impairedScale * BPS;
  return ceilDiv(num, den);
}

// ------------------------------------------------------------ feed decoding

export type Reading = { price: Rational; created: number; expiry?: number };

const intOf = (j: PlutusJson | undefined) => {
  if (j?.int === undefined) throw new Error("feed datum: expected an integer");
  return BigInt(j.int);
};

const hexToText = (hex: string) =>
  new TextDecoder().decode(Uint8Array.from((hex.match(/../g) ?? []).map((h) => parseInt(h, 16))));

export function decodeFeed(datum: PlutusJson, layout: FeedLayout): Reading {
  if (layout.kind === "orcfax") {
    const statement = datum.fields?.[0];
    const [feedId, createdAt, body] = statement?.fields ?? [];
    if (!feedId?.bytes || hexToText(feedId.bytes) !== layout.feedId) {
      throw new Error(`Orcfax feed id mismatch: wanted ${layout.feedId}`);
    }
    const [num, denom] = body?.fields ?? [];
    return { price: { num: intOf(num), den: intOf(denom) }, created: Number(intOf(createdAt)) };
  }
  const entries = (datum.fields ?? []).filter((f) => Number(f.constructor) === 2);
  const entry = entries[layout.entry];
  const map = entry?.fields?.[0]?.map;
  if (!map) throw new Error("Charli3 feed: price entry not found");
  const get = (k: number) => map.find((e) => e.k.int !== undefined && Number(e.k.int) === k)?.v;
  // The live preprod ADA/USD feed omits key 3; Charli3 prices carry six decimals.
  const precision = get(3) ? Number(intOf(get(3))) : 6;
  return {
    price: { num: intOf(get(0)), den: 10n ** BigInt(precision) },
    created: Number(intOf(get(1))),
    expiry: Number(intOf(get(2))),
  };
}

export function isFresh(r: Reading, upper: number, maxAge: number): boolean {
  return r.created <= upper && r.created + maxAge >= upper && (r.expiry === undefined || upper <= r.expiry);
}

/** The two-source verdict for an asset, as the validator sees it. */
export type Quorum = {
  low: Rational;
  high: Rational;
  agree: boolean;
  fresh: boolean;
  /** Both sources at or below the line (watched) */
  impaired: boolean;
  /** Both sources strictly above the line (watched, for disarm) */
  recovered: boolean;
  /** Both sources at or above the line (haven) */
  healthy: boolean;
};

export function quorumOf(
  asset: PricedAsset,
  readings: [Reading[], Reading[]],
  upper: number,
  maxAge: number,
  toleranceBps: number,
  /** Readings must be created strictly after this (POSIX ms): the guard's arm, for a swap. */
  after = -Infinity,
): Quorum {
  const priceOf = (rs: Reading[]) => (rs.length === 1 ? rs[0].price : mulR(rs[0].price, rs[1].price));
  const pa = priceOf(readings[0]);
  const pb = priceOf(readings[1]);
  const low = minR(pa, pb);
  const high = maxR(pa, pb);
  return {
    low,
    high,
    agree: agree(pa, pb, toleranceBps),
    fresh: readings.every((rs) => rs.every((r) => isFresh(r, upper, maxAge) && r.created > after)),
    impaired: lte(high, asset.threshold),
    recovered: !lte(low, asset.threshold),
    healthy: lte(asset.threshold, low),
  };
}
