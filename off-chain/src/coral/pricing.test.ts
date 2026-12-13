import { describe, expect, it } from "vitest";

import { agree, decodeFeed, discountBps, quorumOf, requiredPayout } from "./pricing.js";
import { charli3Datum, guardActionToData, orcfaxDatum, type PricedAsset } from "./data.js";
import { deserializeDatum, serializeData } from "@meshsdk/core";
import { havenPrice, pickFeed, r } from "./client.js";
import type { UTxO } from "@meshsdk/core";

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

  it("picks the Orcfax fact naming its feed among real preprod facts that share one token", () => {
    // Three facts from the Orcfax preprod fact-statement address, April 2026,
    // all carrying the fact-statement token (policy fa0f87…, empty name). The
    // same facts back guard.test.ak's "Real Orcfax facts" tests.
    const policy = "fa0f8722df2372ccbb3649a23e3c541ad7e4f8218b3500d0c0b505f7";
    const tail = "d8799f581ca18585c95cd65367d4d0351e8efaee0b73c10259ac564a75c0e76de5ffff";
    const facts = [
      `d8799fd8799f4c4345522f4c512d4144412f331b0000019dbbe47cf3d8799f1b00000001db38bfb91b00000002540be400ffff${tail}`,
      `d8799fd8799f4c4345522f4c512d4144412f331b0000019dbbfbb64cd8799f1b00000001db38bfb91b00000002540be400ffff${tail}`,
      `d8799fd8799f4d4345522f4144412d5553442f331b0000019dbbb5c60cd8799f1a000789e11a001e8480ffff${tail}`,
    ];
    const utxos = facts.map(
      (plutusData, i) =>
        ({
          input: { txHash: "aa".repeat(32), outputIndex: i },
          output: { address: "", amount: [{ unit: "lovelace", quantity: "2000000" }, { unit: policy, quantity: "1" }], plutusData },
        }) as UTxO,
    );
    const token = { policy, name: "" };
    const adaUsd = pickFeed(utxos, { token, layout: { kind: "orcfax", feedId: "CER/ADA-USD/3" } });
    expect(adaUsd?.reading.price).toEqual(r(494_049, 2_000_000));
    expect(adaUsd?.utxo.input.outputIndex).toBe(2);
    // Two facts for one feed: the newer one, so the transaction carries only it.
    const lq = pickFeed(utxos, { token, layout: { kind: "orcfax", feedId: "CER/LQ-ADA/3" } });
    expect(lq?.reading.created).toBe(1_776_975_328_844);
    expect(lq?.utxo.input.outputIndex).toBe(1);
    expect(pickFeed(utxos, { token, layout: { kind: "orcfax", feedId: "CER/DJED-USD/3" } })).toBeUndefined();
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
