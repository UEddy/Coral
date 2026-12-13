import type { UTxO } from "@meshsdk/core";
import { describe, expect, it } from "vitest";

import { armVerdict, PREPROD_ORACLES, readPreprodOracles } from "./oracles.js";
import { r } from "./client.js";

// Real bytes from preprod: the Charli3 ADA/USD datum (December 2025), the
// Orcfax fact-statement pointer's datum, and three Orcfax facts (April 2026).
const FS = "fa0f8722df2372ccbb3649a23e3c541ad7e4f8218b3500d0c0b505f7";
const tail = "d8799f581ca18585c95cd65367d4d0351e8efaee0b73c10259ac564a75c0e76de5ffff";
const facts = [
  `d8799fd8799f4c4345522f4c512d4144412f331b0000019dbbe47cf3d8799f1b00000001db38bfb91b00000002540be400ffff${tail}`,
  `d8799fd8799f4c4345522f4c512d4144412f331b0000019dbbfbb64cd8799f1b00000001db38bfb91b00000002540be400ffff${tail}`,
  `d8799fd8799f4d4345522f4144412d5553442f331b0000019dbbb5c60cd8799f1a000789e11a001e8480ffff${tail}`,
];

const utxo = (i: number, units: string[], plutusData?: string) =>
  ({
    input: { txHash: "bb".repeat(32), outputIndex: i },
    output: { address: "", amount: [{ unit: "lovelace", quantity: "2000000" }, ...units.map((unit) => ({ unit, quantity: "1" }))], plutusData },
  }) as UTxO;

const chain: Record<string, UTxO[]> = {
  [PREPROD_ORACLES.charli3AdaUsd]: [utxo(0, [], "d8799fd87b9fa3001a000638bc011b0000019b1c5dabb6021b0000019b1c7922f6ffff")],
  [PREPROD_ORACLES.orcfaxFspAddress]: [utxo(0, [`${PREPROD_ORACLES.orcfaxFspPolicy}000de140`], `581c${FS}`)],
  [PREPROD_ORACLES.orcfaxFsAddress]: [...facts.map((f, i) => utxo(i, [FS], f)), utxo(9, [])],
};

describe("reading the real preprod oracles", () => {
  it("finds the Charli3 reading and, through the Orcfax pointer, the newest fact per feed", async () => {
    const report = await readPreprodOracles(async (a) => chain[a] ?? []);
    expect(report.orcfaxFsPolicy).toBe(FS);
    expect(report.readings.map((x) => [x.source, x.feed])).toEqual([
      ["Charli3", "ADA/USD"],
      ["Orcfax", "CER/ADA-USD/3"],
      ["Orcfax", "CER/LQ-ADA/3"],
    ]);
    expect(report.readings[1].reading.price).toEqual(r(494_049, 2_000_000));
    expect(report.readings[2].reading.created).toBe(1_776_975_328_844);
    expect(report.notes).toEqual([]);
  });

  it("says the guard would not arm on readings that old", async () => {
    const report = await readPreprodOracles(async (a) => chain[a] ?? []);
    const now = Date.UTC(2026, 11, 13);
    expect(armVerdict(report.readings[0].reading, now, 600_000)).toMatch(/^expired, \d+ days old: too old to arm$/);
    expect(armVerdict(report.readings[1].reading, now, 600_000)).toMatch(/^too old to arm/);
    expect(armVerdict(report.readings[1].reading, report.readings[1].reading.created + 60_000, 600_000)).toBe("fresh enough to arm");
  });
});
