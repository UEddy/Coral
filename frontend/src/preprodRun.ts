// The depeg we ran on preprod on 12 Dec 2026 against the demo wallet (line
// $0.97, 1,000 test USDA). Each row is a real transaction.

export type RunStep = { step: string; detail: string; tx: string; kind: "operator" | "keeper" | "owner" };

export const PREPROD_RUN: RunStep[] = [
  { step: "USDA falls to $0.90", detail: "Both demo sources updated by the operator", tx: "91cf539d76455e8482380df2a6e99a663bbe1ea677a3550ee6a0b015b43413fa", kind: "operator" },
  { step: "Arm", detail: "Both sources below the line. Nothing leaves the wallet", tx: "6033a1565d415b700239c5a3fb12964173c11e93f6eba74c25ec47422040e916", kind: "keeper" },
  { step: "Swap out 500 USDA", detail: "At least 447.705 USDM to the owner, discount 0.51%", tx: "89874b5286bfcf663b032c45ee1fefcfd6aa60950545e6694eb0cd32af8fdfdf", kind: "keeper" },
  { step: "Swap out 250 USDA", detail: "Half of what was left, discount 1.40%", tx: "8d0863f90728fc70d6aa9d84dab7578b597bae525a0882a7437ac7523cbe9330", kind: "keeper" },
  { step: "Swap out 125 USDA", detail: "Half again, discount 2.28%", tx: "7907ddb15eb015a97bbfd55415d88a86639807a73f13f3c92420451d20e327a3", kind: "keeper" },
  { step: "USDA back to $1", detail: "Both demo sources updated by the operator", tx: "5c51673942ebf38a8d85bb130cd9ce1a129772bc1d5dc30c74b58fc5b4fb0795", kind: "operator" },
  { step: "Disarm", detail: "Both sources above the line. Swaps stop", tx: "e2510abfb4c4103c3c6b3a54422bac293348b5b72f2504d2aebc96d3b249d6fa", kind: "keeper" },
  { step: "Owner withdraws 100 DJED", detail: "The owner signs and the guard steps aside", tx: "3ccf5bf71fff6c0587b7e7de665d02d8dcd4c8bd2a349931ad1dc7baf541e4b6", kind: "owner" },
];
