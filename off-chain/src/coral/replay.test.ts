import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { REPLAY_PROFILE, replay, type Series } from "./replay.js";

const load = (name: string) => JSON.parse(readFileSync(`replay/data/${name}.json`, "utf-8")) as Series;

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
});
