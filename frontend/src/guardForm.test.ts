import { describe, expect, it } from "vitest";
import { type DemoCoin, demoCoin, demoGuardConfig, preprodDeployment } from "coral-off-chain";

import {
  addCoinsDeposit,
  addCoinsProblems,
  coinQuantity,
  DEFAULT_FORM,
  floorBps,
  formConfig,
  formDeposit,
  formProblems,
  type GuardForm,
  havenOptions,
  parseDollars,
} from "./guardForm";

const d = preprodDeployment.demo!;
const owner = "ab".repeat(28);
const harbor = "addr_test1vqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqd9tg5t";
const form = (over: Partial<GuardForm>): GuardForm => ({ ...DEFAULT_FORM, ...over });

describe("guard form", () => {
  it("reads dollar prices and coin amounts exactly", () => {
    expect(parseDollars("0.97")).toEqual({ num: 97n, den: 100n });
    expect(parseDollars(".9")).toEqual({ num: 9n, den: 10n });
    expect(parseDollars("0.97501")).toBeNull();
    expect(parseDollars("abc")).toBeNull();
    expect(coinQuantity("12.5")).toBe(12_500_000n);
    expect(coinQuantity("1e3")).toBeNull();
    expect(floorBps(parseDollars("0.97")!, parseDollars("0.485")!)).toBe(5_000);
  });

  it("gives the demo wallet's configuration for the default choices", () => {
    expect(formProblems(d, DEFAULT_FORM)).toEqual([]);
    expect(formConfig(d, DEFAULT_FORM, owner, harbor)).toEqual(demoGuardConfig(d, owner, harbor));
  });

  it("offers only havens the vetted list allows", () => {
    // DJED and USDA guarded: USDM, USDC and USDT are left, and all are allowed.
    expect(havenOptions(d, ["USDA", "DJED"]).filter((o) => !o.refused).map((o) => o.coin)).toEqual(["USDM", "USDC", "USDT"]);
    // DJED guarded alone: every other coin is allowed.
    expect(havenOptions(d, ["DJED"]).filter((o) => !o.refused).map((o) => o.coin)).toEqual(["USDA", "USDM", "USDC", "USDT"]);
    expect(havenOptions(d, ["USDA"]).find((o) => o.coin === "USDA")?.refused).toBe("USDA is being guarded");
  });

  it("says what is wrong in plain sentences", () => {
    expect(formProblems(d, form({ watched: [] }))).toContain("Pick at least one coin to guard.");
    expect(formProblems(d, form({ line: "1.2" }))[0]).toMatch(/^Set the depeg line between/);
    expect(formProblems(d, form({ floor: "0.98" }))).toEqual(["Set the floor below the depeg line."]);
    expect(formProblems(d, form({ floor: "0.05" }))).toEqual(["Set the floor at no less than a tenth of the depeg line."]);
    expect(formProblems(d, form({ haven: "DJED" }))).toEqual(["DJED cannot be the payout coin: DJED is being guarded."]);
    expect(formProblems(d, form({ deposit: { USDA: "10" } }), () => 0n)).toEqual(["Your wallet holds less USDA than the deposit."]);
    // With no wallet connected, the deposit is not checked against a balance.
    expect(formProblems(d, form({ deposit: { USDA: "10" } }))).toEqual([]);
    expect(formProblems(d, form({ deposit: { USDA: "10" } }), () => 10_000_000n)).toEqual([]);
  });

  it("builds the owner's choices into the guard", () => {
    const f = form({ watched: ["DJED"], haven: "USDA", line: "0.95", floor: "0.76", share: 2_500, deposit: { DJED: "40" } });
    expect(formProblems(d, f, () => 100_000_000n)).toEqual([]);
    const c = formConfig(d, f, owner, harbor);
    expect(c.watched.map((a) => a.asset)).toEqual([demoCoin(d, "DJED")]);
    expect(c.watched[0].threshold).toEqual({ num: 19n, den: 20n });
    expect(c.havens.map((a) => a.asset)).toEqual([demoCoin(d, "USDA")]);
    expect(c.fillBps).toBe(2_500);
    expect(c.floorBps).toBe(8_000);
    const a = demoCoin(d, "DJED");
    expect(formDeposit(d, f)).toEqual([{ unit: a.policy + a.name, quantity: "40000000" }]);
  });

  it("adds only amounts the owner holds, for the coins the wallet guards", () => {
    const held = (c: DemoCoin) => (c === "DJED" ? 100_000_000n : 0n);
    expect(addCoinsProblems(["DJED", "USDA"], {}, held)).toEqual(["Enter an amount to add."]);
    expect(addCoinsProblems(["DJED", "USDA"], { DJED: "50" }, held)).toEqual([]);
    expect(addCoinsProblems(["DJED"], { DJED: "150" }, held)).toEqual(["You hold 100 DJED, less than that."]);
    expect(addCoinsProblems(["DJED"], { DJED: "abc" }, held)).toEqual(["Enter the DJED amount as a number of coins."]);
    // A coin the wallet does not guard is never deposited, whatever was typed.
    const deposit = addCoinsDeposit(d, ["DJED"], { DJED: "1.5", USDA: "10" });
    expect(deposit).toEqual([{ unit: demoCoin(d, "DJED").policy + demoCoin(d, "DJED").name, quantity: "1500000" }]);
  });
});
