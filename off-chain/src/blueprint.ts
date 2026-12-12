// The CIP-57 blueprint the on-chain component writes to ../blueprint/plutus.json,
// inlined into the library at build time by scripts/bundle-blueprint.mjs (so a
// frontend or backend importing this package needs no plutus.json of its own).

import { bundledBlueprint } from "./blueprint.generated.js";

/** The fields of a CIP-57 blueprint this library reads. */
export type Blueprint = {
  validators: { title: string; compiledCode: string; [key: string]: unknown }[];
  [key: string]: unknown;
};

export { bundledBlueprint };

/** Whether a blueprint was bundled into this build (it is absent before an on-chain build). */
export function hasBundledBlueprint(): boolean {
  return bundledBlueprint !== null;
}

/**
 * A validator's compiled code by its "<validator>.<purpose>" suffix (Aiken
 * prefixes titles with the module name, e.g. "coral_guard.coral_guard.withdraw").
 */
export function findValidator(blueprint: Blueprint, suffix: string): string {
  const validator = blueprint.validators.find((v) => v.title === suffix || v.title.endsWith(`.${suffix}`));
  if (!validator) {
    const known = blueprint.validators.map((v) => v.title).join(", ");
    throw new Error(`Validator "${suffix}" not found in blueprint. Available: ${known}`);
  }
  return validator.compiledCode;
}
