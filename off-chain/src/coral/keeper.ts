// The keeper's decision: given the wallet, the feeds and the time, what (if
// anything) should be done now. Anyone can run this: in open-keeper mode the
// transaction is signed with the published open-keeper key, and the guard
// decides whether it is allowed. Browser-safe.

import type { BuiltTx, UTxO } from "@meshsdk/core";

import {
  arm,
  assetQuorum,
  type CoralContext,
  type CoralWallet,
  disarm,
  evacuate,
  type EvacuationQuote,
  fetchWallet,
  type GuardedWalletSpec,
  armExpiry,
  keeperWindow,
  mayArm,
  windowBeforeExpiry,
  observe,
  quoteEvacuation,
  armQuorum,
  readingsAfterArm,
  swapQuorum,
  swapWindow,
  havenQuorum,
  aboveFloor,
} from "./client.js";

export type KeeperDecision =
  | { kind: "idle"; reason: string }
  | { kind: "arm"; watchIx: number }
  | { kind: "disarm"; watchIx: number }
  | { kind: "evacuate"; watchIx: number; havenIx: number; quote: EvacuationQuote }
  | { kind: "wait"; watchIx: number; until: number; reason: string };

/**
 * Decide the next action from chain state. `havenBalance(unit)` is what the
 * keeper holds of a haven coin (it pays the harbor in it).
 */
export async function decide(p: {
  ctx: CoralContext;
  spec: GuardedWalletSpec;
  feedUtxos: UTxO[];
  now: number;
  havenBalance: (unit: string) => bigint;
}): Promise<KeeperDecision> {
  const cfg = p.spec.config;
  const w = await fetchWallet(p.ctx, p.spec);
  const obs = observe(cfg, p.feedUtxos);
  let win;
  try {
    win = keeperWindow(cfg, obs, p.now);
  } catch (e) {
    return { kind: "idle", reason: (e as Error).message };
  }
  let waiting: KeeperDecision | undefined;
  for (const [ix, asset] of cfg.watched.entries()) {
    const q = assetQuorum(cfg, asset, obs, win.validUntil);
    if (!q.fresh || !q.agree) continue;
    const s = w.state[ix];
    // Disarm on readings made after the arm only, as the guard requires.
    if (s.armedAt !== 0n && q.recovered && readingsAfterArm(asset, obs, s)) return { kind: "disarm", watchIx: ix };
    if (mayArm(cfg, s, win.validFrom)) {
      // Idle, or an old arm has expired: (re)arm, which restarts the delay.
      // The guard arms on readings no older than one window.
      const armWin = swapWindow(cfg, asset, obs, win);
      const aq = armWin && armQuorum(cfg, asset, obs, armWin.validUntil);
      if (aq && aq.fresh && aq.agree && aq.impaired && w.balance(asset.asset) > 0n) return { kind: "arm", watchIx: ix };
      continue;
    }
    if (!q.impaired) continue;
    const armWin = windowBeforeExpiry(cfg, s, win);
    if (!armWin) {
      waiting ??= { kind: "wait", watchIx: ix, until: armExpiry(cfg, s.armedAt) + 1000, reason: "arm expiring" };
      continue;
    }
    const startsAt = Number(s.armedAt) + cfg.armDelay;
    if (win.validFrom < startsAt) {
      waiting ??= { kind: "wait", watchIx: ix, until: startsAt, reason: "arm delay" };
      continue;
    }
    // A swap is priced only from readings made after the arm, and no older
    // than one fill window: the reading that armed cannot also sell.
    const evWin = readingsAfterArm(asset, obs, s) ? swapWindow(cfg, asset, obs, armWin) : null;
    if (!evWin) {
      waiting ??= { kind: "wait", watchIx: ix, until: p.now + 60_000, reason: "a reading newer than the arm" };
      continue;
    }
    const sq = swapQuorum(cfg, asset, obs, s, evWin.validUntil);
    if (!sq.fresh || !sq.agree || !sq.impaired) continue;
    if (!aboveFloor(cfg, asset, sq)) {
      // Below the owner's floor the guard refuses any swap: the owner decides.
      waiting ??= { kind: "wait", watchIx: ix, until: p.now + 60_000, reason: "below the owner's floor" };
      continue;
    }
    for (const [hix, haven] of cfg.havens.entries()) {
      // The haven is priced from readings no older than one window, too.
      const hWin = swapWindow(cfg, asset, obs, armWin, haven);
      if (!hWin) continue;
      const hq = havenQuorum(cfg, haven, obs, hWin.validUntil);
      if (!hq.fresh || !hq.agree || !hq.healthy) continue;
      const balance = w.balance(asset.asset);
      let quote = quoteEvacuation(cfg, s, balance, sq, hq, ix, hix, hWin.validFrom, hWin.validUntil);
      if (quote.take <= 0n) {
        waiting ??= {
          kind: "wait",
          watchIx: ix,
          until: Number(s.windowStart) + cfg.fillWindow,
          reason: "rate limit",
        };
        break;
      }
      const have = p.havenBalance(haven.asset.policy + haven.asset.name);
      if (have < quote.owed + quote.fee) {
        // Take only what the keeper can pay for, protocol fee included.
        const want = (quote.take * have) / (quote.owed + quote.fee);
        if (want <= 0n) continue;
        quote = quoteEvacuation(cfg, s, balance, sq, hq, ix, hix, hWin.validFrom, hWin.validUntil, want);
      }
      return { kind: "evacuate", watchIx: ix, havenIx: hix, quote };
    }
  }
  return waiting ?? { kind: "idle", reason: "the watched coins are calm or settled" };
}

/** Build the transaction for a decision (unsigned; sign with the keeper and the open-keeper key). */
export async function act(
  p: { ctx: CoralContext; keeper: CoralWallet; spec: GuardedWalletSpec; feedUtxos: UTxO[]; now: number },
  d: KeeperDecision,
): Promise<BuiltTx | null> {
  const k = { ctx: p.ctx, keeper: p.keeper, spec: p.spec, feedUtxos: p.feedUtxos, now: p.now };
  switch (d.kind) {
    case "arm":
      return arm({ ...k, span: 60_000 }, d.watchIx);
    case "disarm":
      return disarm(k, d.watchIx);
    case "evacuate":
      return (
        await evacuate({ ...k, harborAddress: p.spec.harborAddress, want: d.quote.take }, d.watchIx, d.havenIx)
      ).built;
    default:
      return null;
  }
}
