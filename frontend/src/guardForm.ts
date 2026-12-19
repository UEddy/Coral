// The "Guard my wallet" form: what an owner picks, checked against the vetted
// preprod list, and the guard configuration it becomes. Pure, so it is tested
// without a chain (guardForm.test.ts).

import {
  deployedCoins,
  demoCoinIds,
  type DemoCoin,
  type DemoDeployment,
  demoCoin,
  demoGuardConfig,
  demoPricedAsset,
  findListing,
  type GuardConfig,
  havenProblem,
  preprodDemoStables,
  type Rational,
  type StableList,
  walletCoinProblems,
} from "coral-off-chain";

export type GuardForm = {
  /** The coins Coral watches. */
  watched: DemoCoin[];
  /** The coin a swap pays out in. */
  haven: DemoCoin | null;
  /** The depeg line, in dollars ("0.97"). */
  line: string;
  /** Below this price Coral stops selling, in dollars ("0.485"). */
  floor: string;
  /** The most of a coin's balance a keeper may swap out per window, in basis points. */
  share: number;
  /** What to deposit when the wallet is minted, in whole coins ("" for none). */
  deposit: Partial<Record<DemoCoin, string>>;
};

export const DEFAULT_FORM: GuardForm = {
  watched: ["USDA", "DJED"],
  haven: "USDM",
  line: "0.97",
  floor: "0.485",
  share: 5_000,
  deposit: {},
};

export const SHARES = [2_500, 5_000, 10_000] as const;

/** The highest and lowest line the form offers. */
export const LINE_MIN = 0.8;
export const LINE_MAX = 0.995;

/** The price at which the haven counts as healthy: the demo's. */
export const HAVEN_LINE = 0.99;

export const demoList = (d: DemoDeployment): StableList =>
  preprodDemoStables(demoCoinIds(d));

/** The list names coins tUSDA; the app calls them USDA. */
const plain = (s: string) => s.replace(/\bt(USDA|DJED|USDM|USDC|USDT)\b/g, "$1");

const gcd = (a: bigint, b: bigint): bigint => (b === 0n ? a : gcd(b, a % b));

/** "0.97" → 97/100, in lowest terms; null for anything but a plain decimal with at most four places. */
export function parseDollars(s: string): Rational | null {
  const m = /^\s*(\d*)(?:\.(\d{0,4}))?\s*$/.exec(s);
  if (!m || (!m[1] && !m[2])) return null;
  const num = BigInt(m[1] || "0") * 10_000n + BigInt((m[2] ?? "").padEnd(4, "0") || "0");
  const g = num === 0n ? 10_000n : gcd(num, 10_000n);
  return { num: num / g, den: 10_000n / g };
}

const dollars = (r: Rational) => Number(r.num) / Number(r.den);

/** The floor as basis points of the line, as the guard stores it. */
export function floorBps(line: Rational, floor: Rational): number {
  return Math.round((dollars(floor) / dollars(line)) * 10_000);
}

/**
 * Each coin the haven may be, with the reason the vetted list refuses it (if
 * it does) for the coins being watched. A watched coin cannot be the haven.
 */
export function havenOptions(d: DemoDeployment, watched: DemoCoin[]): { coin: DemoCoin; refused?: string }[] {
  const list = demoList(d);
  return deployedCoins(d).map((coin) => {
    if (watched.includes(coin)) return { coin, refused: `${coin} is being guarded` };
    const h = findListing(list, demoCoin(d, coin))!;
    const why = watched
      .map((w) => havenProblem(findListing(list, demoCoin(d, w))!, h, list))
      .find((x) => x !== undefined);
    return why ? { coin, refused: plain(why) } : { coin };
  });
}

/** Whole coins → the on-chain quantity (six decimals); null if not a plain amount. */
export function coinQuantity(s: string): bigint | null {
  const m = /^\s*(\d*)(?:\.(\d{0,6}))?\s*$/.exec(s);
  if (!m || (!m[1] && !m[2])) return null;
  return BigInt(m[1] || "0") * 1_000_000n + BigInt((m[2] ?? "").padEnd(6, "0") || "0");
}

/**
 * What stops the form from becoming a guard, as sentences for the owner.
 * `held` gives the connected wallet's balance of a coin, for the deposit;
 * without it (no wallet connected yet) the deposit is not checked against one.
 */
export function formProblems(d: DemoDeployment, f: GuardForm, held?: (c: DemoCoin) => bigint): string[] {
  const out: string[] = [];
  if (!f.watched.length) out.push("Pick at least one coin to guard.");
  const line = parseDollars(f.line);
  const floor = parseDollars(f.floor);
  if (!line || dollars(line) < LINE_MIN || dollars(line) > LINE_MAX) {
    out.push(`Set the depeg line between $${LINE_MIN.toFixed(2)} and $${LINE_MAX}.`);
  } else if (!floor) {
    out.push("Set the floor as a dollar price, such as 0.485.");
  } else {
    const bps = floorBps(line, floor);
    if (bps >= 10_000) out.push("Set the floor below the depeg line.");
    else if (bps < 1_000) out.push("Set the floor at no less than a tenth of the depeg line.");
  }
  if (!f.haven) out.push("Pick the coin you want to be paid in.");
  else {
    const refused = havenOptions(d, f.watched).find((o) => o.coin === f.haven)?.refused;
    if (refused) out.push(`${f.haven} cannot be the payout coin: ${refused}.`);
  }
  if (!(SHARES as readonly number[]).includes(f.share)) out.push("Pick a share per window.");
  for (const c of f.watched) {
    const s = f.deposit[c] ?? "";
    if (!s.trim()) continue;
    const q = coinQuantity(s);
    if (q === null) out.push(`Enter the ${c} deposit as a number of coins.`);
    else if (held && q > held(c)) out.push(`Your wallet holds less ${c} than the deposit.`);
  }
  // The vetted list has the last word, as it does for the command line.
  if (!out.length) {
    const problems = walletCoinProblems(
      demoList(d),
      f.watched.map((c) => demoCoin(d, c)),
      [demoCoin(d, f.haven!)],
    );
    out.push(...problems.map((p) => `${plain(p)}.`));
  }
  return out;
}

/** The guard configuration the form describes: the demo's, with the owner's choices. */
export function formConfig(d: DemoDeployment, f: GuardForm, ownerKeyHash: string, harborAddress: string): GuardConfig {
  const line = parseDollars(f.line)!;
  const base = demoGuardConfig(d, ownerKeyHash, harborAddress);
  return {
    ...base,
    watched: f.watched.map((c) => demoPricedAsset(d, c, line)),
    havens: [demoPricedAsset(d, f.haven!, parseDollars(String(HAVEN_LINE))!)],
    fillBps: f.share,
    floorBps: floorBps(line, parseDollars(f.floor)!),
  };
}

/** The deposit to make at the mint, as Mesh assets. */
export function formDeposit(d: DemoDeployment, f: GuardForm) {
  return f.watched.flatMap((c) => {
    const q = coinQuantity(f.deposit[c] ?? "");
    if (!q) return [];
    const a = demoCoin(d, c);
    return [{ unit: a.policy + a.name, quantity: q.toString() }];
  });
}

/** Amounts typed on the Add coins screen, by coin, as whole coins. */
export type AddCoinsForm = Partial<Record<DemoCoin, string>>;

/**
 * What stops an Add coins deposit, as sentences for the owner. Only the coins
 * the wallet guards can go in: its deposit allow-list refuses anything else.
 */
export function addCoinsProblems(guarded: DemoCoin[], f: AddCoinsForm, held: (c: DemoCoin) => bigint): string[] {
  const out: string[] = [];
  let any = false;
  for (const c of guarded) {
    const s = f[c] ?? "";
    if (!s.trim()) continue;
    const q = coinQuantity(s);
    if (q === null) out.push(`Enter the ${c} amount as a number of coins.`);
    else if (q > held(c)) out.push(`You hold ${(Number(held(c)) / 1e6).toLocaleString("en-US")} ${c}, less than that.`);
    else if (q > 0n) any = true;
  }
  if (!any && !out.length) out.push("Enter an amount to add.");
  return out;
}

/** The deposit an Add coins form makes, as asset quantities. */
export function addCoinsDeposit(d: DemoDeployment, guarded: DemoCoin[], f: AddCoinsForm) {
  return guarded.flatMap((c) => {
    const q = coinQuantity(f[c] ?? "");
    if (!q) return [];
    const a = demoCoin(d, c);
    return [{ unit: a.policy + a.name, quantity: q.toString() }];
  });
}
