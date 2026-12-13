import { describe, expect, it } from "vitest";

import { agree, decodeFeed, discountBps, quorumOf, requiredPayout } from "./pricing.js";
import { charli3Datum, guardActionToData, orcfaxDatum, type PricedAsset } from "./data.js";
import { deserializeDatum, serializeData } from "@meshsdk/core";
import { havenPrice, r } from "./client.js";

// The off-chain pricing must give the validator's numbers exactly, or a keeper
// would build transactions the guard refuses. These mirror the on-chain tests
// in on-chain/lib/coral/pricing.ak and guard.test.ak.

const toJson = (d: Parameters<typeof serializeData>[0]) => deserializeDatum(serializeData(d));

describe("pricing mirrors the validator", () => {
  it("owes 94.525 USDM for 100 USDA at 0.95 against USDM at 1.00 with a 0.5% discount", () => {
    expect(requiredPayout(100_000_000n, r(950, 1000), 1_000_000n, r(1000, 1000), 1_000_000n, 50)).toBe(94_525_000n);
  });

  it("rounds the payout up", () => {
    expect(requiredPayout(1n, r(1, 3), 1n, r(1), 1n, 0)).toBe(1n);
  });

  it("respects decimals", () => {
    // 1 coin of 6 decimals at $1 against a coin of 8 decimals at $1
    expect(requiredPayout(1_000_000n, r(1), 1_000_000n, r(1), 100_000_000n, 0)).toBe(100_000_000n);
  });

  it("raises the discount linearly over the auction and clamps it", () => {
    expect(discountBps(0, 3_600_000, 50, 500)).toBe(50);
    expect(discountBps(1_800_000, 3_600_000, 50, 500)).toBe(275);
    expect(discountBps(10_000_000, 3_600_000, 50, 500)).toBe(500);
    expect(discountBps(-5, 3_600_000, 50, 500)).toBe(50);
  });

  it("checks source agreement symmetrically", () => {
    expect(agree(r(100), r(101), 100)).toBe(true);
    expect(agree(r(101), r(100), 100)).toBe(true);
    expect(agree(r(100), r(103), 100)).toBe(false);
  });
});

describe("feed datums", () => {
  it("round-trips a Charli3 datum", () => {
    const d = toJson(charli3Datum({ price: 970_000n, precision: 6, created: 1_000, expiry: 2_000 }));
    expect(decodeFeed(d, { kind: "charli3", entry: 0 })).toEqual({ price: r(970_000, 1_000_000), created: 1_000, expiry: 2_000 });
  });

  it("reads the live preprod Charli3 ADA/USD datum, which omits the precision key", () => {
    // UTxO datum from the Charli3 ADA/USD feed on preprod, December 2025.
    const d = deserializeDatum("d8799fd87b9fa3001a000638bc011b0000019b1c5dabb6021b0000019b1c7922f6ffff");
    expect(decodeFeed(d, { kind: "charli3", entry: 0 })).toEqual({
      price: r(407_740, 1_000_000),
      created: 1_765_707_459_510,
      expiry: 1_765_709_259_510,
    });
  });

  it("round-trips an Orcfax datum and checks its feed id", () => {
    const d = toJson(orcfaxDatum({ feedId: "CER/USDA-ADA/3", num: 2n, denom: 1n, created: 5 }));
    expect(decodeFeed(d, { kind: "orcfax", feedId: "CER/USDA-ADA/3" }).price).toEqual(r(2));
    expect(() => decodeFeed(d, { kind: "orcfax", feedId: "CER/DJED-ADA/3" })).toThrow(/mismatch/);
  });

  it("composes COIN/ADA × ADA/USD and judges the quorum", () => {
    const asset = { threshold: r(97, 100) } as PricedAsset;
    const direct = [{ price: r(95, 100), created: 0 }];
    const composed = [
      { price: r(2), created: 0 },
      { price: r(48, 100), created: 0 },
    ];
    const q = quorumOf(asset, [direct, composed], 10, 60, 200);
    expect(q.low).toEqual(r(95, 100));
    expect(q.high).toEqual(r(96, 100));
    expect(q.agree).toBe(true);
    expect(q.impaired).toBe(true);
    expect(quorumOf(asset, [direct, composed], 100, 60, 200).fresh).toBe(false);
  });

  it("refuses readings made at or before the arm for a swap", () => {
    const asset = { threshold: r(97, 100) } as PricedAsset;
    const a = [{ price: r(95, 100), created: 5 }];
    const b = [{ price: r(95, 100), created: 7 }];
    expect(quorumOf(asset, [a, b], 10, 60, 200, 4).fresh).toBe(true);
    expect(quorumOf(asset, [a, b], 10, 60, 200, 5).fresh).toBe(false);
    expect(quorumOf(asset, [a, b], 10, 60, 200, 6).fresh).toBe(false);
  });
});

describe("redeemers", () => {
  it("encodes the guard actions as the validator's constructors", () => {
    expect(guardActionToData({ kind: "owner" })).toEqual({ alternative: 0, fields: [] });
    expect(guardActionToData({ kind: "evacuate", watchIx: 1, havenIx: 0, harborOutIx: 2 })).toEqual({
      alternative: 3,
      fields: [1, 0, 2],
    });
  });
});

describe("haven price", () => {
  it("is the lower source, capped at $1 as on chain", () => {
    expect(havenPrice(r(999, 1000))).toEqual(r(999, 1000));
    expect(havenPrice(r(5))).toEqual({ num: 1n, den: 1n });
  });
});
