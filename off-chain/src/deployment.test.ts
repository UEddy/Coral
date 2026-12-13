import { existsSync, readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { hasBundledBlueprint } from "./blueprint.js";
import { deploymentDrift } from "./coral/client.js";
import { loadDeployment } from "./node.js";

// The README's addresses, the web app and the keeper all read
// deployments/preprod.json. This checks that the validators built from this
// commit are the ones deployed there: change the guard, and this fails until
// the wallet is deployed again from the new code.

describe("the preprod deployment", () => {
  const dep = loadDeployment("preprod");

  it("records the script hashes it was deployed with", () => {
    expect(dep.wallet?.deployed).toBeDefined();
  });

  (hasBundledBlueprint() ? it : it.skip)("is what this commit builds", () => {
    expect(deploymentDrift(dep.wallet!)).toEqual([]);
  });

  // Without Aiken, the library bundles deployments/preprod.blueprint.json
  // instead of a fresh build (scripts/bundle-blueprint.mjs). Where a fresh
  // build exists, the record must hold the same validators.
  const fresh = new URL("../../blueprint/plutus.json", import.meta.url);
  const recorded = new URL("./deployments/preprod.blueprint.json", import.meta.url);
  (existsSync(fresh) ? it : it.skip)("records the blueprint this commit builds", () => {
    const code = (u: URL) =>
      (JSON.parse(readFileSync(u, "utf-8")) as { validators: { title: string; compiledCode: string; hash: string }[] }).validators.map(
        (v) => [v.title, v.hash, v.compiledCode],
      );
    expect(code(recorded)).toEqual(code(fresh));
  });
});
