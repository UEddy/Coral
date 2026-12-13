// Coral's on-chain types as MeshJS `Data`, plus the feed datum layouts.
// Mirrors on-chain/lib/coral/types.ak field for field: records are
// `Constr 0 [fields]`, enum variants `Constr i`, `Option` is
// `Some = Constr 0 [x] | None = Constr 1 []`, byte arrays are hex strings.
// Browser-safe: no Node-only imports.

import { type Data, deserializeAddress, mConStr, mConStr0, mConStr1, mConStr2, mConStr3, stringToHex } from "@meshsdk/core";

/** A key or script credential (the library's `Credential` shape). */
export type Credential = { kind: "key" | "script"; hash: string };

/** An asset by policy id and hex asset name ("" / "" = ADA). */
export type AssetId = { policy: string; name: string };

export type Rational = { num: bigint; den: bigint };

export type FeedLayout =
  | { kind: "charli3"; entry: number }
  | { kind: "orcfax"; feedId: string /* plain text, e.g. "CER/ADA-USD/3" */ };

export type Feed = { token: AssetId; layout: FeedLayout };

export type PriceSource = { primary: Feed; quote?: Feed };

export type PricedAsset = {
  asset: AssetId;
  /** 10^decimals */
  scale: bigint;
  sources: [PriceSource, PriceSource];
  threshold: Rational;
};

export type GuardConfig = {
  owner: Credential;
  /** Bech32 address paid on each evacuation, matched in full (payment and stake parts). */
  harbor: string;
  watched: PricedAsset[];
  havens: PricedAsset[];
  armDelay: number;
  maxValidity: number;
  maxFeedAge: number;
  toleranceBps: number;
  fillBps: number;
  fillWindow: number;
  discountMinBps: number;
  discountMaxBps: number;
  auctionLen: number;
  /** Protocol fee (bps of the haven coin owed), paid by the keeper on top of the harbor payout. */
  feeBps: number;
    /** Receives the protocol fee. */
  feeTo: Credential;
  /** Owner's price floor (bps of each watched coin's line): below it on either source, no swap. From 1000 (10% of the line) to 9999: it cannot be turned off. */
  floorBps: number;
};

export type WatchState = {
  armedAt: bigint;
  windowStart: bigint;
  windowBase: bigint;
  filled: bigint;
};

export type GuardAction =
  | { kind: "owner" }
  | { kind: "arm"; watchIx: number }
  | { kind: "disarm"; watchIx: number }
  | { kind: "evacuate"; watchIx: number; havenIx: number; harborOutIx: number };

export const IDLE: WatchState = { armedAt: 0n, windowStart: 0n, windowBase: 0n, filled: 0n };

// ------------------------------------------------------------ encoders

export const credentialToData = (c: Credential): Data =>
  c.kind === "key" ? mConStr0([c.hash]) : mConStr1([c.hash]);

const assetToData = (a: AssetId): Data => mConStr0([a.policy, a.name]);

const rationalToData = (r: Rational): Data => mConStr0([r.num, r.den]);

const layoutToData = (l: FeedLayout): Data =>
  l.kind === "charli3" ? mConStr0([l.entry]) : mConStr1([stringToHex(l.feedId)]);

const feedToData = (f: Feed): Data => mConStr0([assetToData(f.token), layoutToData(f.layout)]);

const sourceToData = (s: PriceSource): Data =>
  mConStr0([feedToData(s.primary), s.quote ? mConStr0([feedToData(s.quote)]) : mConStr1([])]);

const pricedToData = (p: PricedAsset): Data =>
  mConStr0([assetToData(p.asset), p.scale, p.sources.map(sourceToData), rationalToData(p.threshold)]);

/**
 * A bech32 address as Aiken's `cardano/address.Address`:
 * `Constr 0 [payment_credential, Option<StakeCredential>]`, the stake part
 * inline (`Constr 0 [credential]`) or absent.
 */
export function addressToData(bech32: string): Data {
  const a = deserializeAddress(bech32);
  const payment: Credential = a.pubKeyHash ? { kind: "key", hash: a.pubKeyHash } : { kind: "script", hash: a.scriptHash };
  const stake: Credential | null = a.stakeCredentialHash
    ? { kind: "key", hash: a.stakeCredentialHash }
    : a.stakeScriptCredentialHash
      ? { kind: "script", hash: a.stakeScriptCredentialHash }
      : null;
  return mConStr0([credentialToData(payment), stake ? mConStr0([mConStr0([credentialToData(stake)])]) : mConStr1([])]);
}

export function guardConfigToData(c: GuardConfig): Data {
  return mConStr0([
    credentialToData(c.owner),
    addressToData(c.harbor),
    c.watched.map(pricedToData),
    c.havens.map(pricedToData),
    c.armDelay,
    c.maxValidity,
    c.maxFeedAge,
    c.toleranceBps,
    c.fillBps,
    c.fillWindow,
    c.discountMinBps,
    c.discountMaxBps,
    c.auctionLen,
        c.feeBps,
    credentialToData(c.feeTo),
    c.floorBps,
  ]);
}

export const watchStateToData = (s: WatchState): Data =>
  mConStr0([s.armedAt, s.windowStart, s.windowBase, s.filled]);

export const guardStateToData = (s: WatchState[]): Data => s.map(watchStateToData);

export function guardActionToData(a: GuardAction): Data {
  switch (a.kind) {
    case "owner":
      return mConStr0([]);
    case "arm":
      return mConStr1([a.watchIx]);
    case "disarm":
      return mConStr2([a.watchIx]);
    case "evacuate":
      return mConStr3([a.watchIx, a.havenIx, a.harborOutIx]);
  }
}

/** The harbor output's inline datum: the wallet input's OutputReference. */
export const outputReferenceToData = (txHash: string, outputIndex: number): Data =>
  mConStr0([txHash, outputIndex]);

// ------------------------------------------------------------ feed datums

/**
 * A Charli3 datum-standard feed: `#6.121([ #6.123([{0: price, 1: created,
 * 2: expiry, 3: precision}]) ])`. Price is `price / 10^precision`.
 */
export function charli3Datum(p: { price: bigint; precision: number; created: number; expiry: number }): Data {
  const m = new Map<Data, Data>([
    [0, p.price],
    [1, BigInt(p.created)],
    [2, BigInt(p.expiry)],
    [3, p.precision],
  ]);
  return mConStr0([mConStr2([m])]);
}

/** An Orcfax CER fact statement: `{ statement: { feed_id, created_at, body: { num, denom } }, context }`. */
export function orcfaxDatum(p: { feedId: string; num: bigint; denom: bigint; created: number }): Data {
  return mConStr0([mConStr0([stringToHex(p.feedId), BigInt(p.created), mConStr0([p.num, p.denom])]), mConStr0([])]);
}

// ------------------------------------------------------------ decoding

/** Mesh's JSON form of Plutus data (what `deserializeDatum` returns). */
export type PlutusJson = {
  constructor?: number | bigint;
  fields?: PlutusJson[];
  int?: number | bigint;
  bytes?: string;
  list?: PlutusJson[];
  map?: { k: PlutusJson; v: PlutusJson }[];
};

const big = (j: PlutusJson | undefined): bigint => {
  if (j?.int === undefined) throw new Error("expected an integer in Plutus data");
  return BigInt(j.int);
};

export function decodeWatchState(j: PlutusJson): WatchState {
  const [a, b, c, d] = j.fields ?? [];
  return { armedAt: big(a), windowStart: big(b), windowBase: big(c), filled: big(d) };
}

export function decodeGuardState(j: PlutusJson): WatchState[] {
  if (!j.list) throw new Error("Coral state is not a list");
  return j.list.map(decodeWatchState);
}

/** Generic constructor helper re-exported for callers building custom datums. */
export { mConStr };
