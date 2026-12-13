import { describe, expect, it } from "vitest";
import type { KeeperDecision, Quorum } from "coral-off-chain";

import { PREPROD_RUN } from "./preprodRun";
import { decisionCommand, decisionText, gaugeVerdict, type Names } from "./words";

const names: Names = {
  watched: (ix) => ["USDA", "DJED"][ix],
  haven: () => "USDM",
  amount: (q) => (Number(q) / 1e6).toString(),
  time: () => "14:05",
};

const q = (over: Partial<Quorum>): Quorum => ({
  low: { num: 1n, den: 1n },
  high: { num: 1n, den: 1n },
  agree: true,
  fresh: true,
  impaired: false,
  recovered: true,
  healthy: true,
  ...over,
});

describe("keeper decisions in words", () => {
  it("names the coin, the amounts and the haven on a swap", () => {
    const d: KeeperDecision = {
      kind: "evacuate",
      watchIx: 0,
      havenIx: 0,
      quote: {
        take: 500_000_000n,
        owed: 447_705_000n,
        fee: 0n,
        discountBps: 51,
        next: { armedAt: 1n, windowStart: 1n, windowBase: 1n, filled: 1n },
      },
    };
    expect(decisionText(d, names)).toBe("Swap 500 USDA out of the wallet, paying 447.705 USDM to its owner");
    expect(decisionCommand(d)).toBe("just -f off-chain/Justfile keeper");
  });

  it("names the protocol fee the keeper pays on top", () => {
    const d: KeeperDecision = {
      kind: "evacuate",
      watchIx: 0,
      havenIx: 0,
      quote: {
        take: 500_000_000n,
        owed: 447_705_000n,
        fee: 447_705n,
        discountBps: 51,
        next: { armedAt: 1n, windowStart: 1n, windowBase: 1n, filled: 1n },
      },
    };
    expect(decisionText(d, names)).toBe(
      "Swap 500 USDA out of the wallet, paying 447.705 USDM to its owner. The keeper also pays a 0.447705 USDM protocol fee",
    );
  });

  it("says a swap waits for a reading newer than the arm", () => {
    const d: KeeperDecision = { kind: "wait", watchIx: 0, until: 0, reason: "a reading newer than the arm" };
    expect(decisionText(d, names)).toBe("USDA is armed. A swap waits for a price reading made after the arm");
  });

  it("says when a wait ends, for each reason", () => {
    const wait = (reason: string): KeeperDecision => ({ kind: "wait", watchIx: 1, until: 0, reason });
    expect(decisionText(wait("arm delay"), names)).toBe("DJED is armed. Swaps open at 14:05");
        expect(decisionText(wait("arm expiring"), names)).toContain("can be armed again at 14:05");
    expect(decisionText(wait("below the owner's floor"), names)).toBe(
      "DJED is below the owner's floor on a price source. Coral will not sell it; the owner decides",
    );
    expect(decisionText(wait("rate limit"), names)).toContain("next window opens at 14:05");
    expect(decisionCommand(wait("rate limit"))).toBeNull();
  });

  it("explains stale feeds instead of calling the coins calm", () => {
    const stale: KeeperDecision = { kind: "idle", reason: "the feeds are too old to act on: wait for a fresh observation" };
    expect(decisionText(stale, names)).toBe("The demo feeds are out of date, so no keeper may act");
    expect(decisionText({ kind: "idle", reason: "calm" }, names)).toMatch(/^Nothing to do/);
  });
});

describe("gauge verdicts", () => {
  it("waits on a stale or split quorum before judging the price", () => {
    expect(gaugeVerdict("watched", q({ fresh: false, impaired: true })).text).toMatch(/out of date/);
    expect(gaugeVerdict("watched", q({ agree: false, impaired: true })).text).toMatch(/disagree/);
  });

  it("marks a watched coin below its line on both sources", () => {
    expect(gaugeVerdict("watched", q({ impaired: true, recovered: false }))).toEqual({
      text: "Below your line on both sources",
      tone: "below",
    });
    expect(gaugeVerdict("watched", q({ impaired: false, recovered: false })).text).toMatch(/One source/);
  });

  it("refuses a haven below its line", () => {
    expect(gaugeVerdict("haven", q({ healthy: false })).tone).toBe("below");
    expect(gaugeVerdict("haven", q({})).tone).toBe("healthy");
  });
});

describe("the preprod run", () => {
  it("lists real transaction hashes in order: arm, three swaps, disarm", () => {
    for (const s of PREPROD_RUN) expect(s.tx).toMatch(/^[0-9a-f]{64}$/);
    const steps = PREPROD_RUN.map((s) => s.step);
    const swaps = steps.filter((s) => s.startsWith("Swap out"));
    expect(swaps).toHaveLength(3);
    expect(steps.indexOf("Arm")).toBeLessThan(steps.indexOf(swaps[0]));
    expect(steps.indexOf(swaps[2])).toBeLessThan(steps.indexOf("Disarm"));
    // Each swap is half the one before: the rate limit at work.
    expect(swaps.map((s) => Number(s.split(" ")[2]))).toEqual([500, 250, 125]);
  });
});
