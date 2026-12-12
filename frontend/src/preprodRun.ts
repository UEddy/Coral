// The depeg I ran on preprod on 12 Dec 2026 against the demo wallet (line
// $0.97, 1,000 test USDA), with separate operator, keeper and owner keys.
// Each row is a real transaction.

export type RunStep = { step: string; detail: string; tx: string; kind: "operator" | "keeper" | "owner" };

export const PREPROD_RUN: RunStep[] = [
  { step: "USDA collapses to $0.40", detail: "Both demo sources updated by the operator", tx: "65cdbd1ad1dd82fafd017e254fecfd18d5577adbbb3e47adc07e15c7bd7dc762", kind: "operator" },
  { step: "Arm", detail: "Both sources below the line. Nothing leaves the wallet", tx: "4dacec7ba6fd310b206a1d9c80fcd407c7b0dd59afdfe35afd676edfd2a886b9", kind: "keeper" },
  { step: "A fresh reading below the owner's floor", detail: "Under the $0.485 floor: the keeper waits and sells nothing", tx: "81027d123674a381162ba0143043f6910a25668ed8d05a901ba0272a75939d1c", kind: "operator" },
  { step: "USDA back up to $0.90", detail: "Above the floor, still below the line. A reading made after the arm", tx: "4e9af0250dc24958e43e6e9f253ad2a8c89a6d81200d1874d77cdfe4ad5e9330", kind: "operator" },
  { step: "Swap out 500 USDA", detail: "Window 1: at least 446.805 USDM to the owner, discount 0.71%. Protocol fee (paid by the keeper) 0.446805 USDM", tx: "a996adefce255e741d3e6d568664bdb28f15dd0fea854c1d53558448afa4d705", kind: "keeper" },
  { step: "Swap out 250 USDA", detail: "Window 2: half of what was left, discount 1.81%. Protocol fee (paid by the keeper) 0.220928 USDM", tx: "aac14df2487f8c72d56edb4e86ac027f9b1aa9d1a97eab2314c716e561f7893f", kind: "keeper" },
  { step: "Swap out 125 USDA", detail: "Window 3: half again, discount 2.92%. Protocol fee (paid by the keeper) 0.109215 USDM", tx: "ca5ae85e1ba887481b12f155177e914f9934e43d60c26f4d5ae5dfe66b505803", kind: "keeper" },
  { step: "USDA back to $1", detail: "Both sources back above the line", tx: "cae7e5afb990d2f68f88a23496ba1877a557b752dad28eae1ac785220f28766b", kind: "operator" },
  { step: "Disarm", detail: "Both sources above the line. Swaps stop", tx: "d2502394ef7d0430221e8f52f67248503f46dbec3d35974a5be5500963556e98", kind: "keeper" },
  { step: "Owner withdraws 100 DJED", detail: "The owner's signature alone; the guard steps aside", tx: "b67e8564ec2898377987df8aacd4c464aac131e90415295308e510efab978345", kind: "owner" },
];
