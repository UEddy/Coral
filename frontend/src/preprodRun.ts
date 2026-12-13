// The depeg I ran on preprod on 12 Dec 2026 against the demo wallet (line
// $0.97, 1,000 test USDA), with separate operator, keeper and owner keys.
// Each row is a real transaction.

export type RunStep = { step: string; detail: string; tx: string; kind: "operator" | "keeper" | "owner" };

export const PREPROD_RUN: RunStep[] = [
  { step: "USDA collapses to $0.40", detail: "Both sources updated, each by its own key", tx: "c64c124cfef9b6f46f16c1db5ef4fea96f7dbbfbbfcfe4902baefd69ce36c01a", kind: "operator" },
  { step: "Arm", detail: "Both sources below the line. Nothing leaves the wallet", tx: "079260d87b389a3bcd809b796e3c42789c5ff590105258c725fc2f09bed345d7", kind: "keeper" },
  { step: "A fresh reading below the owner's floor", detail: "Under the $0.485 floor: the keeper waits and sells nothing", tx: "719788d5f7b4cf5d6b1649207c5535acf17e109d44f67980709d20fa77b2dd09", kind: "operator" },
  { step: "USDA back up to $0.90", detail: "Above the floor, still below the line. A reading made after the arm", tx: "a57f74f27e35f570c97cc054dcf9063bfdbc36e3c533a3c8392abeb7e5afb761", kind: "operator" },
  { step: "Swap out 500 USDA", detail: "Window 1: at least 446.58 USDM to the owner, discount 0.76%. Protocol fee (paid by the keeper) 0.44658 USDM", tx: "d77276d339d9b776c718d51c157d31d32c57ea5efbc5790c67e960894c6b36d0", kind: "keeper" },
  { step: "Swap out 250 USDA", detail: "Window 2: half of what was left, discount 1.79%. Protocol fee (paid by the keeper) 0.220973 USDM", tx: "40051ef6767d416210fda7669caf47289d12706fd7e13517598f8f5cccc1d6e8", kind: "keeper" },
  { step: "Swap out 125 USDA", detail: "Window 3: half again, discount 2.86%. Protocol fee (paid by the keeper) 0.109283 USDM", tx: "20cd5000f1ea8062983e3a6e717c6d2bdd910abdf8abb1a2c97164e442872871", kind: "keeper" },
  { step: "USDA back to $1", detail: "Both sources back above the line", tx: "05d365198a260c3a0439c1131646b3f06e78dbca66879d680877d6a586632553", kind: "operator" },
  { step: "Disarm", detail: "Both sources above the line. Swaps stop", tx: "d9f22d390389b3916ac10eb559186c76414df596c11f073918197da0881f1de3", kind: "keeper" },
  { step: "Owner withdraws 100 DJED", detail: "The owner's signature alone; the guard steps aside", tx: "196f10e8dbfc4ae388a4854510fdf77a3a401a6baa2f7e13b3d49af83efb5227", kind: "owner" },
];
