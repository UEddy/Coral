// Coral's scripts, from the blueprint bundled at build time
// (scripts/bundle-blueprint.mjs), with their parameters applied.

import {
  applyParamsToScript,
  type PlutusScript,
  resolveScriptHash,
  serializePlutusScript,
  serializeRewardAddress,
} from "@meshsdk/core";

import { bundledBlueprint } from "../blueprint.generated.js";
import { findValidator } from "../blueprint.js";
import { credentialToData, type GuardConfig, guardConfigToData } from "./data.js";

const VERSION = "V3" as const;

function code(suffix: string): string {
  if (!bundledBlueprint) {
    throw new Error("No blueprint bundled: run `just build` (on-chain first) before using Coral.");
  }
  return findValidator(bundledBlueprint, suffix);
}

const applied = (suffix: string, params: Parameters<typeof applyParamsToScript>[1]): PlutusScript => ({
  code: applyParamsToScript(code(suffix), params, "Mesh"),
  version: VERSION,
});

export const scriptHash = (s: PlutusScript) => resolveScriptHash(s.code, s.version);

export const scriptAddress = (s: PlutusScript, networkId: number) =>
  serializePlutusScript(s, undefined, networkId).address;

export const rewardAddress = (s: PlutusScript, networkId: 0 | 1) => serializeRewardAddress(scriptHash(s), true, networkId);

/** The Coral guard for one wallet (its script hash and wallet token name). */
export function coralGuardScript(p: {
  walletHash: string;
  walletTokenName: string;
  config: GuardConfig;
}): PlutusScript {
  return applied("coral_guard.withdraw", [
    credentialToData({ kind: "script", hash: p.walletHash }),
    p.walletTokenName,
    guardConfigToData(p.config),
  ]);
}

/** One-shot feed NFT policy (devnet / preprod demo feeds): all feed tokens minted in one transaction. */
export function coralFeedScript(seed: { txHash: string; outputIndex: number }): PlutusScript {
  return applied("coral_feed.mint", [{ alternative: 0, fields: [seed.txHash, seed.outputIndex] }]);
}

/** Operator-minted test stablecoins. */
export function mockStableScript(operatorKeyHash: string): PlutusScript {
  return applied("mock_stable.mint", [operatorKeyHash]);
}

/**
 * Where reference scripts are parked: the `mock_stable` script address. Its
 * only handler is `mint`, so nothing at this address can ever be spent and a
 * reference script placed there stays available forever.
 */
export function referenceVaultAddress(operatorKeyHash: string, networkId: number): string {
  return scriptAddress(mockStableScript(operatorKeyHash), networkId);
}
