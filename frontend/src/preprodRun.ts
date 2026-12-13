// The depeg I ran on preprod on 13 Dec 2026 against the demo wallet (line
// $0.97, 1,000 test USDA), with separate keys for each price source, the
// keeper and the owner. Each row is a real transaction; a feed step has one
// per price source.

export type RunStep = { step: string; detail: string; tx: string; tx2?: string; kind: "feeds" | "keeper" | "owner" };

export const PREPROD_RUN: RunStep[] = [
  { step: "USDA drops to $0.90", detail: "Both sources updated, each by its own key", tx: "26ea7c877454f709a4a35fc6235b09d4f95dcc5488b96d0b67384d77f6943412", tx2: "5a67c0e23e3583f424c94b8f81942ad41bddbf922c94b95bfae983e8fb7c94f6", kind: "feeds" },
  { step: "Arm", detail: "Both sources below the line, on readings under 10 minutes old. Nothing leaves the wallet", tx: "e44bed13604e1a336fea991668273072fcf55d854ff2c452e2d771f1d70c18e9", kind: "keeper" },
  { step: "Readings after the arm", detail: "Both keys republish $0.90 once the arm delay has passed", tx: "ed02978edd762f07fce12d7ca5f46a22345feccbf34a9f6b7ff2422bb63d1ccf", tx2: "3f009cbe9f6ec71fb43aef2078cffefd7cf883156380ff333972ec9a815e08d3", kind: "feeds" },
  { step: "Swap out 500 USDA", detail: "Window 1: at least 446.76 USDM to the owner, discount 0.72%. Protocol fee (paid by the keeper) 0.44676 USDM", tx: "d6d2b954d2e7a2ba34f7bde5cb28b4bfe4d503675f32cfb545a43c9fa04af87c", kind: "keeper" },
  { step: "Swap out 250 USDA", detail: "Window 2: half of what was left, discount 1.75%. Protocol fee (paid by the keeper) 0.221063 USDM", tx: "bd507e01d6a90f1de519ab7a47d656eb86dc8811f216545d884ec8831e41b575", kind: "keeper" },
  { step: "Swap out 125 USDA", detail: "Window 3: half again, discount 2.75%. Protocol fee (paid by the keeper) 0.109407 USDM", tx: "1d35fdbbe2f795f5f5696fc2d9f61ea530228cf9c4fd9d6d080f670edf871664", kind: "keeper" },
  { step: "USDA back to $1", detail: "Both sources back above the line", tx: "e64628c09092ee64fc327e20eb631201573dff2d75940b6141988c476831c531", tx2: "e3cf2cb3f6e52e05d3dc41b24f0b0f704ef3f9c18bea339a7a53e219a69dd5ae", kind: "feeds" },
  { step: "Disarm", detail: "Both sources above the line, on readings made after the arm. Swaps stop", tx: "0e655af13213104aa208e59f0d92b45821bbaa199324e8300e8bfd55d74690ef", kind: "keeper" },
  { step: "Owner withdraws 100 DJED", detail: "The owner's signature alone; the guard steps aside", tx: "00f99aae9a07fa6522df76f8d919bda79418c971fdd6513e6d9b25ee3fb61760", kind: "owner" },
  { step: "USDA crashes to $0.40", detail: "A second crash, with 125 USDA left. Both sources updated", tx: "010adb860d1099c7f3a09941877ec9343398fe21fa2e8994cd8c34792f53054e", tx2: "c34d28f4980bccf3108b50c5d82fac6f60a41e7c0f0584cb796f7cf637ea9fad", kind: "feeds" },
  { step: "Arm", detail: "Both sources below the line. Nothing leaves the wallet", tx: "30db2511dbe9b5d55ff31368559718010dc553c82655e7d092f4e2fc97029569", kind: "keeper" },
  { step: "Readings after the arm, below the owner's floor", detail: "Under the $0.485 floor: the keeper waits and sells nothing", tx: "a42864a9381b1b01979fcc40afcf15a94f9fa7ad988c3a58481ae5343ce245e6", tx2: "205f20dd912cf14b1da5c58be461950ace5949ddda443208415b372c6c9db7ba", kind: "feeds" },
  { step: "USDA back to $1", detail: "Both sources back above the line", tx: "d600e2ac3bda74357e2262a32e7e5ed858ca7ae81768efef93107b49b423ac29", tx2: "6686014d325eead2c5cd4a4cf2b2fd9b0dfcad99ad01e2cda3133498553a141f", kind: "feeds" },
  { step: "Disarm", detail: "On readings made after the arm. Swaps stop", tx: "093ea322e76b9697d7f447f88267fc8bfb29cf524559f78550554fcf3563b686", kind: "keeper" },
];
