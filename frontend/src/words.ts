// What the app says about a keeper decision or a gauge. Pure, so it is tested
// without a chain (words.test.ts).

import type { KeeperDecision, Quorum } from "coral-off-chain";

export type Names = {
  watched: (ix: number) => string;
  haven: (ix: number) => string;
  amount: (q: bigint) => string;
  time: (t: number) => string;
};

/** One sentence: what a keeper would do next, and when. */
export function decisionText(d: KeeperDecision, n: Names): string {
  switch (d.kind) {
    case "arm":
      return `Arm ${n.watched(d.watchIx)}: start the clock on it`;
    case "disarm":
      return `Disarm ${n.watched(d.watchIx)}: it is back above the line`;
    case "evacuate":
      return (
        `Swap ${n.amount(d.quote.take)} ${n.watched(d.watchIx)} out of the wallet, paying ${n.amount(d.quote.owed)} ${n.haven(d.havenIx)} to its owner` +
        (d.quote.fee > 0n ? `. The keeper also pays a ${n.amount(d.quote.fee)} ${n.haven(d.havenIx)} protocol fee` : "")
      );
    case "wait":
      if (d.reason === "arm delay") return `${n.watched(d.watchIx)} is armed. Swaps open at ${n.time(d.until)}`;
      if (d.reason === "a reading newer than the arm")
        return `${n.watched(d.watchIx)} is armed. A swap waits for a price reading made after the arm`;
            if (d.reason === "below the owner's floor")
        return `${n.watched(d.watchIx)} is below the owner's floor on a price source. Coral will not sell it; the owner decides`;
      if (d.reason === "arm expiring")
        return `${n.watched(d.watchIx)}'s arm is about to expire. It can be armed again at ${n.time(d.until)}`;
      return `This window's swap allowance for ${n.watched(d.watchIx)} is used. The next window opens at ${n.time(d.until)}`;
    default:
      if (/too old|out of date/.test(d.reason)) return "The demo feeds are out of date, so no keeper may act";
      return "Nothing to do: the watched coins are calm, or already settled";
  }
}

/** The command that does the same from a terminal, for visitors without a wallet. */
export function decisionCommand(d: KeeperDecision): string | null {
  return d.kind === "arm" || d.kind === "disarm" || d.kind === "evacuate" ? "just -f off-chain/Justfile keeper" : null;
}

export type Verdict = { text: string; tone: "" | "healthy" | "below" };

/** What a gauge says about a coin, from its two-source quorum. */
export function gaugeVerdict(role: "watched" | "haven", q: Quorum): Verdict {
  if (!q.fresh) return { text: "A feed is out of date, so Coral waits", tone: "" };
  if (!q.agree) return { text: "The sources disagree, so Coral waits", tone: "" };
  if (role === "haven")
    return q.healthy
      ? { text: "Healthy: Coral pays out in it", tone: "healthy" }
      : { text: "Below its line: Coral will not pay out in it", tone: "below" };
  if (q.impaired) return { text: "Below your line on both sources", tone: "below" };
  if (q.recovered) return { text: "Above your line on both sources", tone: "" };
  return { text: "One source is at or below your line", tone: "" };
}
