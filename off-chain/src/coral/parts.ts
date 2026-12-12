// Transaction parts for Coral (MeshJS `PartEntry[]`), in the same style as
// @contracts-library/meshjs: each function returns the parts of one
// transaction, and a Mesh `TxBuilder` selects the payer's inputs, collateral
// and change.

import {
  type Asset,
  type Data,
  guard,
  mConStr0,
  mint,
  output,
  type PartEntry,
  type PlutusScript,
  type PlutusScriptInput,
  referenceInput,
  spend,
  type UTxO,
  validity,
  withdrawal,
} from "@meshsdk/core";
import { walletDatumToData, walletSpendRedeemer, type WalletDatum } from "@contracts-library/meshjs";

import { type GuardAction, guardActionToData, guardStateToData, outputReferenceToData, type WatchState } from "./data.js";

/** A script given attached, or held in a reference UTxO (preferred: the wallet and guard are large). */
export type ScriptSource = PlutusScriptInput;

// ------------------------------------------------------------ demo feeds & coins

/**
 * Create feeds: mint all the feed NFTs in one transaction (spending the seed) and
 * lock each in its own UTxO, with its first datum, at the feed address.
 */
export function feedsCreateParts(p: {
  script: PlutusScript;
  policyId: string;
  seed: UTxO;
  feeds: { tokenName: string; datum: Data }[];
  feedAddress: string;
}): PartEntry[] {
  return [
    spend.pubKey({ utxo: p.seed }),
    mint.plutus({
      script: p.script,
      redeemer: { data: mConStr0([]) },
      assets: Object.fromEntries(p.feeds.map((f) => [f.tokenName, 1n])),
    }),
    p.feeds.map((f) =>
      output({
        address: p.feedAddress,
        value: { lovelace: 2_000_000n, [p.policyId + f.tokenName]: 1n },
        datum: { type: "inline", data: f.datum },
      }),
    ),
  ];
}

/** Publish a new observation: spend the feed UTxO and re-create it with a new datum. */
export function feedUpdateParts(p: { feedUtxo: UTxO; datum: Data }): PartEntry[] {
  return [
    spend.pubKey({ utxo: p.feedUtxo }),
    output({
      address: p.feedUtxo.output.address,
      value: p.feedUtxo.output.amount,
      datum: { type: "inline", data: p.datum },
    }),
  ];
}

export function mintStableParts(p: {
  script: PlutusScript;
  policyId: string;
  operatorKeyHash: string;
  tokenName: string;
  quantity: bigint;
  to: string;
}): PartEntry[] {
  return [
    guard.pubKey({ keyHash: p.operatorKeyHash }),
    mint.plutus({ script: p.script, redeemer: { data: mConStr0([]) }, assets: { [p.tokenName]: p.quantity } }),
    output({ address: p.to, value: { lovelace: 2_000_000n, [p.policyId + p.tokenName]: p.quantity } }),
  ];
}

/** Park scripts as reference scripts at an unspendable address. */
export function publishReferenceScriptsParts(p: { scripts: PlutusScript[]; vaultAddress: string }): PartEntry[] {
  return p.scripts.map((script) =>
    output({ address: p.vaultAddress, value: {}, scriptRef: script }),
  );
}

// ------------------------------------------------------------ guard actions

export type GuardSpendParams = {
  /** The smart wallet script (or its reference UTxO). */
  walletScript: ScriptSource;
  /** The Coral guard script (or its reference UTxO). */
  guardScript: ScriptSource;
  walletUtxo: UTxO;
  /** The wallet's members settings UTxO (reference input). */
  settingsUtxo: UTxO;
  /** The wallet datum's `depositors` and other spenders, passed back unchanged. */
  walletDatum: WalletDatum;
  guardHash: string;
  /** Coral's next state (written into the continuation datum). */
  nextState: WatchState[];
  /** The wallet continuation's value (a subset of the wallet UTxO's). */
  continuation: Asset[];
  /** A member key that signs (the open-keeper key, or the owner). */
  signer: string;
  /** Feed UTxOs, as reference inputs. */
  feeds: UTxO[];
  validFrom: number;
  validUntil: number;
};

const WALLET_OUTPUT = "wallet";
const HARBOR_OUTPUT = "harbor";

function guardSpendParts(p: GuardSpendParams, action: GuardAction, extra: PartEntry[] = []): PartEntry[] {
  const datum: WalletDatum = {
    ...p.walletDatum,
    spenders: p.walletDatum.spenders.map((s) =>
      s.scriptHash === p.guardHash ? { ...s, data: guardStateToData(p.nextState) } : s,
    ),
  };
  return [
    guard.pubKey({ keyHash: p.signer }),
    withdrawal.plutus({
      script: p.guardScript,
      amount: 0n,
      redeemer: {
        data:
          action.kind === "evacuate"
            ? (tx) => guardActionToData({ ...action, harborOutIx: tx.output(HARBOR_OUTPUT) })
            : guardActionToData(action),
      },
    }),
    validity({ from: p.validFrom, until: p.validUntil }),
    spend.plutus({ utxo: p.walletUtxo, script: p.walletScript, redeemer: { data: walletSpendRedeemer() } }),
    referenceInput({ utxo: p.settingsUtxo }),
    p.feeds.map((utxo) => referenceInput({ utxo })),
    output({
      label: WALLET_OUTPUT,
      address: p.walletUtxo.output.address,
      value: p.continuation,
      datum: { type: "inline", data: walletDatumToData(datum) },
    }),
    extra,
  ];
}

export const armParts = (p: GuardSpendParams, watchIx: number) => guardSpendParts(p, { kind: "arm", watchIx });

export const disarmParts = (p: GuardSpendParams, watchIx: number) => guardSpendParts(p, { kind: "disarm", watchIx });

export function evacuateParts(
  p: GuardSpendParams & {
    watchIx: number;
    havenIx: number;
    harborAddress: string;
    /** Haven coin paid to the harbor (unit + quantity), at least what the guard demands. */
    payout: Asset;
    /** Protocol fee in the same haven coin; no output when the quantity is 0. */
    fee?: { address: string; quantity: string };
  },
): PartEntry[] {
  const tag = { type: "inline" as const, data: outputReferenceToData(p.walletUtxo.input.txHash, p.walletUtxo.input.outputIndex) };
  const outs = [
    output({
      label: HARBOR_OUTPUT,
      address: p.harborAddress,
      value: [{ unit: "lovelace", quantity: "1500000" }, p.payout],
      datum: tag,
    }),
  ];
  if (p.fee && BigInt(p.fee.quantity) > 0n) {
    outs.push(
      output({
        address: p.fee.address,
        value: [{ unit: "lovelace", quantity: "1500000" }, { unit: p.payout.unit, quantity: p.fee.quantity }],
        datum: tag,
      }),
    );
  }
  return guardSpendParts(p, { kind: "evacuate", watchIx: p.watchIx, havenIx: p.havenIx, harborOutIx: 0 }, outs);
}

/** The owner pays out freely (Coral's `OwnerAction`). */
export function ownerSpendParts(
  p: Omit<GuardSpendParams, "feeds" | "nextState" | "signer"> & {
    ownerKeyHash: string;
    nextState: WatchState[];
    payoutAddress: string;
    payout: Asset[];
  },
): PartEntry[] {
  return guardSpendParts(
    { ...p, feeds: [], signer: p.ownerKeyHash },
    { kind: "owner" },
    [output({ address: p.payoutAddress, value: p.payout })],
  );
}
