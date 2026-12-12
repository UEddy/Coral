import { describe, expect, it } from "vitest";

import { INCIDENTS } from "./incidents.js";
import { REPLAY_PROFILE, SLIPPAGE_POOL, keeperCapacity, replay, sellIntoPool } from "./replay.js";

const load = (name: string) => INCIDENTS.find((s) => s.name === name)!;

describe("incident replay", () => {
  it("keeps most of the value through the UST collapse", () => {
    const r = replay(load("ust-2022"));
    expect(r.coral.final).toBeGreaterThan(4 * r.hold.final);
    // Each evacuation respected the window's allowance.
    for (const a of r.coral.actions.filter((x) => x.kind === "evacuate")) {
      expect(a.take!).toBeLessThanOrEqual(100_000 * (REPLAY_PROFILE.fillBps / 10_000) + 1e-6);
    }
  });

  it("does nothing in a dip that never reaches the line", () => {
    const r = replay(load("usda-2026-12"));
    expect(r.coral.actions.filter((a) => a.kind === "evacuate")).toHaveLength(0);
    expect(r.coral.final).toBeCloseTo(r.hold.final, 6);
  });

  it("never evacuates before the arm delay has passed", () => {
    const r = replay(load("usdc-2023"));
    const first = r.coral.actions.find((a) => a.kind === "evacuate")!;
    expect(first.t - r.coral.firstArm!).toBeGreaterThanOrEqual(REPLAY_PROFILE.armDelay);
  });

  describe("with a thin pool", () => {
    it("charges a large sale more than a small one", () => {
      expect(sellIntoPool(SLIPPAGE_POOL, 1, 1_000) / 1_000).toBeGreaterThan(0.99);
      expect(sellIntoPool(SLIPPAGE_POOL, 1, 1_000_000) / 1_000_000).toBeLessThan(0.7);
    });

    it("lets a keeper resell what it buys within its discount", () => {
      for (const d of [50, 150, 300]) {
        const q = keeperCapacity(SLIPPAGE_POOL, 0.95, d);
        // Reselling q at 0.95 returns at least the price paid: 0.95 x q x (1 - d).
        expect(sellIntoPool(SLIPPAGE_POOL, 0.95, q)).toBeGreaterThanOrEqual(0.95 * q * (1 - d / 10_000) - 1e-6);
      }
      expect(keeperCapacity(SLIPPAGE_POOL, 0.95, 20)).toBe(0);
    });

    it("beats a one-swap stop-loss for a $1M holding in each incident that triggers", () => {
      for (const s of INCIDENTS) {
        const r = replay(s, 1_000_000, { ...REPLAY_PROFILE, pool: SLIPPAGE_POOL });
        if (r.stopLoss.soldAt === null) continue;
        expect(r.coral.final).toBeGreaterThan(r.stopLoss.final);
      }
    });

    it("still respects each window's allowance", () => {
      const r = replay(load("ust-2022"), 6_000_000, { ...REPLAY_PROFILE, pool: SLIPPAGE_POOL });
      for (const a of r.coral.actions.filter((x) => x.kind === "evacuate")) {
        expect(a.take!).toBeLessThanOrEqual(6_000_000 * (REPLAY_PROFILE.fillBps / 10_000) + 1e-6);
      }
    });
  });
});
