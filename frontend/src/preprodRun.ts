// The depeg I ran on preprod on 12 Dec 2026 against the demo wallet (line
// $0.97, 1,000 test USDA), with separate operator, keeper and owner keys.
// Each row is a real transaction.

export type RunStep = { step: string; detail: string; tx: string; kind: "operator" | "keeper" | "owner" };

export const PREPROD_RUN: RunStep[] = [
  { step: "USDA falls to $0.90", detail: "Both demo sources updated by the operator", tx: "6cc07a87483d0256ae55bf73c5c549d14e6e38d0c6198506a01e083b6ef7e7e4", kind: "operator" },
  { step: "Arm", detail: "Both sources below the line. Nothing leaves the wallet", tx: "a67a4cfd10554a7a29962f2a4a051d3c5095a93c8d5e63e66bd9662fc0e50962", kind: "keeper" },
  { step: "A reading made after the arm", detail: "The readings that armed can never price a swap", tx: "7a6587f79022c858b3ef1e744150b9c2fb08df04368b4eb671ce5627e252561f", kind: "operator" },
  { step: "Swap out 500 USDA", detail: "Window 1: at least 447.525 USDM to the owner, discount 0.55%. Keeper fee 0.447525 USDM", tx: "3b2cbc7a780ce31223bce9756bbcb6c6b8c445923122e760467eccdbb985a806", kind: "keeper" },
  { step: "Swap out 250 USDA", detail: "Window 2: half of what was left, discount 1.8%. Keeper fee 0.22095 USDM", tx: "f6badd1f942a9f6bd18f27e4b4f3b6f2c508aa3ce8db6e530004d3b88569ad74", kind: "keeper" },
  { step: "Swap out 125 USDA", detail: "Window 3: half again, discount 3%. Keeper fee 0.109125 USDM", tx: "f5c74083045ae7bdc993c18bfb4330d3067b5bb7b265655e38b8eb7bc9279ced", kind: "keeper" },
  { step: "USDA back to $1", detail: "Both sources back above the line", tx: "bca41daf83c012bdbb17282ae2aeede1021ad7e79a58c6707877c2f255604606", kind: "operator" },
  { step: "Disarm", detail: "Both sources above the line. Swaps stop", tx: "3a87565c04e47e5e0ff1da43d9d10b956c03c05eb50323fa0bb690405b6ee4c4", kind: "keeper" },
  { step: "Owner withdraws 100 DJED", detail: "The owner's signature alone; the guard steps aside", tx: "77296a979cb2e0560564d67d9cf2290a14117cf18c355cd19dfb38adbe712ad7", kind: "owner" },
];
