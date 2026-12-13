// The depeg I ran on preprod on 13 Dec 2026 against the demo wallet (line
// $0.97, 1,000 test USDA), with separate keys for each price source, the
// keeper and the owner. Each row is a real transaction; a feed step has one
// per price source.

export type RunStep = { step: string; detail: string; tx: string; tx2?: string; kind: "feeds" | "keeper" | "owner" };

export const PREPROD_RUN: RunStep[] = [
  { step: "USDA moves up to $0.90", detail: "Both sources updated, each by its own key", tx: "715a7b68d4b255194aa22030d137424fac0c602b033f7496d3df067f7210e8d7", tx2: "718ef90a7a53f34b0e711e00e6663fa3978814c297904b120659c8839bebf0d5", kind: "feeds" },
  { step: "Arm", detail: "Both sources below the line, on readings under 10 minutes old. Nothing leaves the wallet", tx: "c7377597d3430307bc5c4d0aaa0c6207fb4b4c9dfa2fd657cb9913624e2a90a0", kind: "keeper" },
  { step: "Readings after the arm", detail: "Both keys republish $0.90 once the arm delay has passed", tx: "aab44115fcc6351adea5350b35a92352b04b90a4d51e0767005647f093f50cb6", tx2: "e87989ec64a45fec05e50891c4efc2eb65cab5e17aa98775bc1d35be7ee4f7d1", kind: "feeds" },
  { step: "Swap out 500 USDA", detail: "Window 1: at least 446.625 USDM to the owner, discount 0.75%. Protocol fee (paid by the keeper) 0.446625 USDM", tx: "b261b908ccb097f75059da2837dfa74453437ace7cb19b8e7f29e734f65cf9a1", kind: "keeper" },
  { step: "Swap out 250 USDA", detail: "Window 2: half of what was left, discount 1.85%. Protocol fee (paid by the keeper) 0.220838 USDM", tx: "ec23a8d68d76bd3b4b632420be7f8c6c5a983d618cd5c7976bbe505f7f9e108f", kind: "keeper" },
  { step: "Swap out 125 USDA", detail: "Window 3: half again, discount 2.87%. Protocol fee (paid by the keeper) 0.109272 USDM", tx: "2411a881e3d15e4bcf70c4dd22c872fd86086f4e47c17a60f949d1a8ba376b78", kind: "keeper" },
  { step: "USDA back to $1", detail: "Both sources back above the line", tx: "266cb3bef1a94f59def728b3931c7340b6491ca354f041a24b4296ff5ebdd443", tx2: "4768d577131a93ce6beab05497cab429637049574ec225c1af85d3d49c2d4899", kind: "feeds" },
  { step: "Disarm", detail: "Both sources above the line, on readings made after the arm. Swaps stop", tx: "cb6753b22108147e5b0422cca533d748548666f4237f0a18d19407010b6e882a", kind: "keeper" },
  { step: "Owner withdraws 100 DJED", detail: "The owner's signature alone; the guard steps aside", tx: "558f926146b90522e2f0db9480266c615adb6d305b24701c8ccea84362d32e0f", kind: "owner" },
  { step: "USDA crashes to $0.40", detail: "A second crash, with 125 USDA left. Both sources updated", tx: "1a88cc0db6fa3fdb04c3af33c9ef54be139f446c76b57a9941f467a5c5a3b8ba", tx2: "3e175ee49d5362477934c3837267d6002ccab5076247c55885f54eac68f4714e", kind: "feeds" },
  { step: "Arm", detail: "Both sources below the line. Nothing leaves the wallet", tx: "b213d88d26ad6e090b30a7f91a38da978c2eb0177275c28bd233ed1136811bb6", kind: "keeper" },
  { step: "Readings after the arm, below the owner's floor", detail: "Under the $0.485 floor: the keeper waits and sells nothing", tx: "075f3cc1ab7bd3217461d2c07ed0b5d02b88ec648a4f8d229f5b960cf1bb8a23", tx2: "2b5bdd9b8ceb49ddd2c3f9bb8f2791e7814e8fbe75ffdc41c0e3d55809fda7b9", kind: "feeds" },
  { step: "USDA back to $1", detail: "Both sources back above the line", tx: "ce84d1b0899e9be36f504e4318388ec8565284a2d2dcd3626ab45dbfbcefbc5e", tx2: "509182163a53f55fcb27bc0a77bf42275245e4da752b2d3941fbf8aa3e864406", kind: "feeds" },
  { step: "Disarm", detail: "On readings made after the arm. Swaps stop", tx: "263cebd266c11400ce39eaa043e0f43829285984254a3a1595e35f77f5782e31", kind: "keeper" },
];
