// The depeg we ran on preprod on 12 Dec 2026 against the demo wallet (line
// $0.97, 1,000 test USDA), with separate operator, keeper and owner keys.
// Each row is a real transaction.

export type RunStep = { step: string; detail: string; tx: string; kind: "operator" | "keeper" | "owner" };

export const PREPROD_RUN: RunStep[] = [
  { step: "USDA falls to $0.90", detail: "Both demo sources updated by the operator", tx: "6f5054ece38e1e97854868b7cdcd277094330545ddf83a526e775e21639d9a41", kind: "operator" },
  { step: "Arm", detail: "Both sources below the line. Nothing leaves the wallet", tx: "4a934b7e4321b33ba92206406ca32cf612ebccc75ccf739215624ef51ede8a4a", kind: "keeper" },
  { step: "Swap out 500 USDA", detail: "Window 1: at least 447.57 USDM paid to the owner, discount 0.54%", tx: "cb8d5711e6aea3b7cec681203b30a3d8bb4c7a762d78aedd7e78e04a732612e8", kind: "keeper" },
  { step: "Swap out 250 USDA", detail: "Window 2: half of what was left, discount 1.81%", tx: "8d9d2bbac28f6721adc6f9bcb82f37e411c692c56ec89dd26130deed3f4a1cd3", kind: "keeper" },
  { step: "Swap out 125 USDA", detail: "Window 3: half again, discount at its 3% cap", tx: "6d3f9feac5d0f207072b498e7d3e0343f18e3e4eab78cec65c49d05e147b0d3b", kind: "keeper" },
  { step: "USDA back to $1", detail: "Both sources back above the line", tx: "977db47307a64fef0aafe46ac79955fea2f0e780f38db1a1930475399d4cdb28", kind: "operator" },
  { step: "Disarm", detail: "Both sources above the line. Swaps stop", tx: "bc3388e06f00490ca189361c5173ab659b2261de8c25dc55232665ae48baed1d", kind: "keeper" },
  { step: "Owner withdraws 100 DJED", detail: "The owner's signature alone; the guard steps aside", tx: "b2c7303982ba28bb3bc14f8eb95b1c04bebaa4907c26e8a2aa7d231bff51a335", kind: "owner" },
];
