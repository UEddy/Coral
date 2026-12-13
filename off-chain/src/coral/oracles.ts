// Read the real Charli3 and Orcfax outputs on preprod, as the guard would see
// them. The demo runs on mock feeds because neither has a fresh reading on
// preprod; this shows what is there and whether the guard would arm on it.

import { deserializeDatum, type UTxO } from "@meshsdk/core";

import type { PlutusJson } from "./data.js";
import { decodeFeed, type Reading } from "./pricing.js";

/** Addresses and policies on preprod (Orcfax: docs.orcfax.io/deployments, v1). */
export const PREPROD_ORACLES = {
  charli3AdaUsd: "addr_test1wzn5ee2qaqvly3hx7e0nk3vhm240n5muq3plhjcnvx9ppjgf62u6a",
  orcfaxFspAddress: "addr_test1wr6vdhxhea9dxuwmzh3gswq36jyuf0vzc4dq69h2wd5gutsvz7557",
  orcfaxFspPolicy: "f4c6dcd7cf4ad371db15e2883811d489c4bd82c55a0d16ea73688e2e",
  orcfaxFsAddress: "addr_test1wraqlpezmu3h9n9mxey6y03u2sdd0e8cyx9n2qxscz6staczrlnuj",
} as const;

export type OracleReading = { source: "Charli3" | "Orcfax"; feed: string; reading: Reading; utxo: string };

export type OracleReport = {
  readings: OracleReading[];
  /** The fact-statement policy the Orcfax pointer names, if found. */
  orcfaxFsPolicy?: string;
  notes: string[];
};

type Fetch = (address: string) => Promise<UTxO[]>;

const ref = (u: UTxO) => `${u.input.txHash}#${u.input.outputIndex}`;
const json = (u: UTxO) => (u.output.plutusData ? deserializeDatum<PlutusJson>(u.output.plutusData) : undefined);
const text = (hex: string) =>
  new TextDecoder().decode(Uint8Array.from((hex.match(/../g) ?? []).map((h) => parseInt(h, 16))));

/** The newest Charli3 ADA/USD reading, and per feed id the newest Orcfax fact. */
export async function readPreprodOracles(fetch: Fetch): Promise<OracleReport> {
  const notes: string[] = [];
  const readings: OracleReading[] = [];

  let best: OracleReading | undefined;
  for (const u of await fetch(PREPROD_ORACLES.charli3AdaUsd)) {
    const d = json(u);
    if (!d) continue;
    try {
      const reading = decodeFeed(d, { kind: "charli3", entry: 0 });
      if (!best || reading.created > best.reading.created) best = { source: "Charli3", feed: "ADA/USD", reading, utxo: ref(u) };
    } catch {
      // another kind of output at the oracle address
    }
  }
  if (best) readings.push(best);
  else notes.push("Charli3: no ADA/USD reading found at the feed address.");

  // Orcfax: the fact-statement pointer (FSP) names the fact-statement script;
  // all facts carry that script's token, with an empty name.
  const fsp = (await fetch(PREPROD_ORACLES.orcfaxFspAddress)).find((u) =>
    u.output.amount.some((a) => a.unit.startsWith(PREPROD_ORACLES.orcfaxFspPolicy)),
  );
  const fsPolicy = fsp && json(fsp)?.bytes;
  if (!fsPolicy) {
    notes.push("Orcfax: the fact-statement pointer was not found.");
    return { readings, notes };
  }
  const newest = new Map<string, OracleReading>();
  let facts = 0;
  for (const u of await fetch(PREPROD_ORACLES.orcfaxFsAddress)) {
    if (!u.output.amount.some((a) => a.unit === fsPolicy)) continue;
    const d = json(u);
    const id = d?.fields?.[0]?.fields?.[0]?.bytes;
    if (!d || !id) continue;
    const feed = text(id);
    try {
      const reading = decodeFeed(d, { kind: "orcfax", feedId: feed });
      facts++;
      const old = newest.get(feed);
      if (!old || reading.created > old.reading.created) newest.set(feed, { source: "Orcfax", feed, reading, utxo: ref(u) });
    } catch {
      // not a CER fact statement
    }
  }
  readings.push(...[...newest.values()].sort((a, b) => a.feed.localeCompare(b.feed)));
  if (facts === 0) notes.push("Orcfax: no fact statements at the fact-statement address.");
  return { readings, orcfaxFsPolicy: fsPolicy, notes };
}

/** Whether a reading is young enough for the guard to arm or price a swap on. */
export function armVerdict(r: Reading, now: number, maxAge: number): string {
  const age = now - r.created;
  const days = `${Math.round(age / 86_400_000)} days old`;
  if (r.expiry !== undefined && now > r.expiry) return `expired, ${days}: too old to arm`;
  return age <= maxAge ? "fresh enough to arm" : `too old to arm (${days})`;
}
