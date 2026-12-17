// The guarded wallets an owner set up in this browser, kept in localStorage.
// A wallet's scripts and addresses all derive from its spec, so the spec must
// outlive the page: without it the app cannot find the wallet again.

import { fromJson, type GuardedWalletSpec, toJson } from "coral-off-chain";

export type MySetup = {
  spec: GuardedWalletSpec;
  /** What the mint deposits, chosen with the rest of the form. */
  deposit?: { unit: string; quantity: string }[];
  /** The transactions sent so far, by step. */
  txs: { setup?: string; mint?: string; publish?: string };
};

const KEY = "coral.my-wallets.v1";

type Store = { last?: string; byOwner: Record<string, MySetup> };

function read(): Store {
  try {
    const s = localStorage.getItem(KEY);
    return s ? fromJson<Store>(s) : { byOwner: {} };
  } catch {
    return { byOwner: {} };
  }
}

function write(s: Store) {
  try {
    localStorage.setItem(KEY, toJson(s));
  } catch {
    // Private mode or full storage: the setup still runs, but cannot resume.
  }
}

export const loadMine = (ownerKeyHash: string): MySetup | null => read().byOwner[ownerKeyHash] ?? null;

/** The setup this browser touched last, for showing a wallet before a connection. */
export function lastMine(): MySetup | null {
  const s = read();
  return s.last ? (s.byOwner[s.last] ?? null) : null;
}

export function saveMine(m: MySetup) {
  const s = read();
  write({ last: m.spec.ownerKeyHash, byOwner: { ...s.byOwner, [m.spec.ownerKeyHash]: m } });
}

export function forgetMine(ownerKeyHash: string) {
  const s = read();
  const { [ownerKeyHash]: _gone, ...byOwner } = s.byOwner;
  write({ last: s.last === ownerKeyHash ? undefined : s.last, byOwner });
}

/** Set up in full: both reference scripts found. */
export const isComplete = (m: MySetup | null): boolean => !!m?.spec.refs?.wallet && !!m.spec.refs.guard;
