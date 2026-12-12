// The demo deployment published on preprod (public chain data), bundled so a
// frontend can find the feeds and the demo wallet without any configuration.
// The CLI writes it (src/deployments/preprod.json) on `demo-deploy` and
// `wallet-create`.

import preprodJson from "./deployments/preprod.json" with { type: "json" };

import type { DemoDeployment, GuardedWalletSpec } from "./coral/client.js";
import { fromJson } from "./coral/client.js";

export type PublishedDeployment = { demo?: DemoDeployment; wallet?: GuardedWalletSpec };

/** What is deployed on preprod; empty until the CLI has deployed there. */
export const preprodDeployment: PublishedDeployment = fromJson<PublishedDeployment>(JSON.stringify(preprodJson));
