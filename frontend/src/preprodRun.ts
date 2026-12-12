// The depeg I ran on preprod on 12 Dec 2026 against the demo wallet (line
// $0.97, 1,000 test USDA), with separate operator, keeper and owner keys.
// Each row is a real transaction.

export type RunStep = { step: string; detail: string; tx: string; kind: "operator" | "keeper" | "owner" };

export const PREPROD_RUN: RunStep[] = [
  { step: "USDA falls to $0.90", detail: "Both demo sources updated by the operator", tx: "91e6916c55c7a18def140fb87572a8baa48a1a029086e6cbc679651a5cb72f48", kind: "operator" },
  { step: "Arm", detail: "Both sources below the line. Nothing leaves the wallet", tx: "bbf7095d4150b54df0d69c7edaab09b55da7757f6f3e633e7eae3d2aa49cef07", kind: "keeper" },
  { step: "A reading made after the arm", detail: "The readings that armed can never price a swap", tx: "80c50c8dd9a6f29bb6dccd36a8dba0abfbc4a0becedea61a961466fb51c67a46", kind: "operator" },
  { step: "Swap out 500 USDA", detail: "Window 1: at least 447.705 USDM to the owner, discount 0.51%. Protocol fee (paid by the keeper) 0.447705 USDM", tx: "0aeb1452c756039424a7f443d95f48ed9dbc8fbabb02405f04e6c6fd31d23139", kind: "keeper" },
  { step: "Swap out 250 USDA", detail: "Window 2: half of what was left, discount 1.57%. Protocol fee (paid by the keeper) 0.221467 USDM", tx: "e6a6686e6f720cfb3db3098de43745c0a117dd7107759fa580859952b2e511f8", kind: "keeper" },
  { step: "Swap out 125 USDA", detail: "Window 3: half again, discount 2.59%. Protocol fee (paid by the keeper) 0.109586 USDM", tx: "77e1c415b3b4adc0cb5c8109e47a0546171044d78be2b50564c67ac89296cf2a", kind: "keeper" },
  { step: "USDA back to $1", detail: "Both sources back above the line", tx: "e8f54d146fc3b9cdf27066db7b9960618fb417c4c3c7a598654378d08969d019", kind: "operator" },
  { step: "Disarm", detail: "Both sources above the line. Swaps stop", tx: "7c97cf2083acd196668bd48bf01f41f81cb775a67a297460cca2b1fafda10baa", kind: "keeper" },
  { step: "Owner withdraws 100 DJED", detail: "The owner's signature alone; the guard steps aside", tx: "2fa501b70ba68c74c6d5ca7d8cd5560a023158a172ff8fb3b59ac84ef725b2d7", kind: "owner" },
];
