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
});
