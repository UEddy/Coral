import { deserializeDatum, mConStr0, mConStr1, serializeData } from "@meshsdk/core";
import { walletDatumToData } from "@contracts-library/meshjs";
import { describe, expect, it } from "vitest";

import { depositAllowList, r, walletDatum } from "./client.js";
import {
  addressToData,
  decodeGuardState,
  type GuardConfig,
  guardActionToData,
  guardStateToData,
  IDLE,
  outputReferenceToData,
  type PlutusJson,
  type PricedAsset,
  type WatchState,
} from "./data.js";

// The encoders write what the guard reads, and the decoders read back what the
// chain holds. A drift here would only show up as a refused transaction, so
// each shape is checked through real CBOR.

const roundTrip = (d: Parameters<typeof serializeData>[0]) => deserializeDatum<PlutusJson>(serializeData(d));

const asset = (policy: string, name: string): PricedAsset => ({
  asset: { policy, name },
  scale: 1_000_000n,
  sources: [] as unknown as PricedAsset["sources"],
  threshold: r(97, 100),
});

const config = (watched: PricedAsset[], havens: PricedAsset[]): GuardConfig => ({
  owner: { kind: "key", hash: "00".repeat(28) },
  harbor: "addr_test1vqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqd9tg5t",
  watched,
  havens,
  armDelay: 0,
  maxValidity: 0,
  maxFeedAge: 0,
  toleranceBps: 0,
  fillBps: 0,
  fillWindow: 0,
  discountMinBps: 0,
  discountMaxBps: 0,
  auctionLen: 0,
  feeBps: 0,
  feeTo: { kind: "key", hash: "00".repeat(28) },
  floorBps: 0,
});

describe("Coral's data round-trips through CBOR", () => {
  it("reads back the guard state it wrote, large integers included", () => {
    const state: WatchState[] = [
      IDLE,
      { armedAt: 1_797_078_909_000n, windowStart: 1_797_079_000_000n, windowBase: 10n ** 15n, filled: 2n ** 63n + 1n },
    ];
    expect(decodeGuardState(roundTrip(guardStateToData(state)))).toEqual(state);
  });

  it("refuses a guard state that is not a list", () => {
    expect(() => decodeGuardState(roundTrip(guardActionToData({ kind: "owner" })))).toThrow(/not a list/);
  });

  it("numbers the redeemer constructors as the validator does", () => {
    const tag = (d: PlutusJson) => Number(d.constructor);
    expect(tag(roundTrip(guardActionToData({ kind: "owner" })))).toBe(0);
    expect(tag(roundTrip(guardActionToData({ kind: "arm", watchIx: 1 })))).toBe(1);
    expect(tag(roundTrip(guardActionToData({ kind: "disarm", watchIx: 1 })))).toBe(2);
    const ev = roundTrip(guardActionToData({ kind: "evacuate", watchIx: 1, havenIx: 0, harborOutIx: 2 }));
    expect(tag(ev)).toBe(3);
    expect(ev.fields?.map((f) => Number(f.int))).toEqual([1, 0, 2]);
  });

  it("encodes the harbor as a full address, stake part included", () => {
    const base = "addr_test1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zygsvy259m";
    expect(roundTrip(addressToData(base))).toEqual(
      roundTrip(mConStr0([mConStr0(["00".repeat(28)]), mConStr0([mConStr0([mConStr0(["11".repeat(28)])])])])),
    );
    expect(roundTrip(addressToData(config([], []).harbor))).toEqual(roundTrip(mConStr0([mConStr0(["00".repeat(28)]), mConStr1([])])));
  });

  it("tags the harbor output with the wallet input it settles", () => {
    const tx = "ab".repeat(32);
    const d = roundTrip(outputReferenceToData(tx, 3));
    expect(d.fields?.[0]?.bytes).toBe(tx);
    expect(Number(d.fields?.[1]?.int)).toBe(3);
  });

  it("puts the guard in spenders and the deposit allow-list in depositors", () => {
    const d = roundTrip(walletDatumToData(walletDatum("11".repeat(28), [IDLE], "22".repeat(28))));
    const [spenders, depositors] = d.fields ?? [];
    expect(spenders?.map?.map((e) => e.k.bytes)).toEqual(["11".repeat(28)]);
    expect(decodeGuardState(spenders!.map![0].v)).toEqual([IDLE]);
    expect(depositors?.map?.map((e) => e.k.bytes)).toEqual(["22".repeat(28)]);
    // The library's stateless scripts keep the integer 0 as their data.
    expect(Number(depositors?.map?.[0]?.v.int)).toBe(0);
  });
});

describe("the deposit allow-list", () => {
  const P = "aa".repeat(28);
  const Q = "bb".repeat(28);

  it("admits the watched coins, grouped by policy, and not the havens", () => {
    const c = config([asset(P, "5553444d"), asset(Q, "444a4544"), asset(P, "55534441")], [asset(Q, "55534443")]);
    expect(depositAllowList(c)).toEqual([
      [P, ["55534441", "5553444d"]],
      [Q, ["444a4544"]],
    ]);
  });

  it("leaves ada out (the library's check always lets ada through)", () => {
    expect(depositAllowList(config([asset("", ""), asset(P, "01")], []))).toEqual([[P, ["01"]]]);
  });
});
