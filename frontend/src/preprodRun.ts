// The depeg we ran on preprod on 12 Dec 2026 against the demo wallet (line
// $0.97, 1,000 test USDA), with separate operator, keeper and owner keys.
// Each row is a real transaction.

export type RunStep = { step: string; detail: string; tx: string; kind: "operator" | "keeper" | "owner" };

export const PREPROD_RUN: RunStep[] = [
  { step: "USDA falls to $0.90", detail: "Both demo sources updated by the operator", tx: "8846912eae62a4faeee30fa7038ad73f6c10da4c5d439f107581d6328cdf740e", kind: "operator" },
  { step: "Arm", detail: "Both sources below the line. Nothing leaves the wallet", tx: "3a9c25393c0fa1321e67db95886e5641e9761d61a43cf7d6bf4c69285912f893", kind: "keeper" },
  { step: "Swap out 500 USDA", detail: "Window 1: at least 447.66 USDM paid to the owner, discount 0.52%", tx: "2d78041ed250379aba5c89e7ce37ef829e37c17b5a0fb34296a05d6841c6a967", kind: "keeper" },
  { step: "Swap out 250 USDA", detail: "Window 2: half of what was left, discount 1.85%", tx: "7b6d1687e6d8638118bc56cae0fcb43981f78ee317f84d964735417cf80b444a", kind: "keeper" },
  { step: "Swap out 125 USDA", detail: "Window 3: half again, discount at its 3% cap", tx: "cc2bce08153f7f3374471405175971d41ff852e2424e4df93c55b2c28d89a9fc", kind: "keeper" },
  { step: "USDA back to $1", detail: "Both sources back above the line", tx: "f5a92ba4865450c5fd270a649775063570d578038683a468e96b616a74a6070d", kind: "operator" },
  { step: "Disarm", detail: "Both sources above the line. Swaps stop", tx: "1319fec60b5e11489b7aa0b3bf7eff929306394a0548b92601335c5c72c2033b", kind: "keeper" },
  { step: "Owner withdraws 100 DJED", detail: "The owner's signature alone; the guard steps aside", tx: "13f3ca54a3ebac4c1801109da5b7f35ad318ae2a2e3929d75f1c6a688b2b17bd", kind: "owner" },
];
