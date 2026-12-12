// The depeg we ran on preprod on 12 Dec 2026 against the demo wallet (line
// $0.97, 1,000 test USDA), with separate operator, keeper and owner keys.
// Each row is a real transaction.

export type RunStep = { step: string; detail: string; tx: string; kind: "operator" | "keeper" | "owner" };

export const PREPROD_RUN: RunStep[] = [
  { step: "USDA falls to $0.90", detail: "Both demo sources updated by the operator", tx: "75ad2583c39437a13481fbc2870465c6ab08eb858b8c65bda9d019593f7aca1b", kind: "operator" },
  { step: "Arm", detail: "Both sources below the line. Nothing leaves the wallet", tx: "37e9023489849e11908f93e13c12a813f7130ce95c03eefc58a08c41c4fcf76a", kind: "keeper" },
  { step: "Swap out 500 USDA", detail: "Window 1: at least 447.66 USDM paid to the owner, discount 0.52%", tx: "9799f29b4494fb8a885156bd320ef86b0e39fabb557b956ee1d9640f8322b354", kind: "keeper" },
  { step: "Swap out 250 USDA", detail: "Window 2: half of what was left, discount 1.81%", tx: "2ccdd358ab8731cb0b3bd85b61798ef05e2326a35c193d66c69ec3d34b7dc35d", kind: "keeper" },
  { step: "Swap out 125 USDA", detail: "Window 3: half again, discount at its 3% cap", tx: "15c8e06510b1191ce11ad329998cb1a083d681ab5e4cb3d423f35777649f4cdb", kind: "keeper" },
  { step: "USDA back to $1", detail: "Both sources back above the line", tx: "495fa0412071df3653fd1e18552041eae717048b44bec77c07c1d5fbe663e6a8", kind: "operator" },
  { step: "Disarm", detail: "Both sources above the line. Swaps stop", tx: "b706e5a2d85a3232cccdbd246d1fded3f03d9146a14a72e0913609b494377d6f", kind: "keeper" },
  { step: "Owner withdraws 100 DJED", detail: "The owner's signature alone; the guard steps aside", tx: "10d2cf9df73b1e394bf6d77b8f6907171f6f52529f603e1f3d45794e033c9f10", kind: "owner" },
];
