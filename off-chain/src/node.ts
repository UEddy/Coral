// Node-only helpers: configuration from the environment, a signing wallet,
// and the deployment file. Frontends import the package root instead.
//
// Where transactions go is decided by the shared ../.env (the cardano-init
// connection seam): INDEXER_URL set means a local devnet is up and wins.
// Otherwise PROVIDER (koios | blockfrost, default koios) on CARDANO_NETWORK
// (default preprod), with PROVIDER_API_KEY (optional for Koios, required for
// Blockfrost).

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

import { config as loadDotenv } from "dotenv";
import { MeshWallet, YaciProvider } from "@meshsdk/core";

import { type ChainProvider, createProvider, type Network, NETWORK_IDS, type ProviderConfig, resolveNetwork } from "./chain.js";
import type { CoralContext, DemoDeployment, GuardedWalletSpec } from "./coral/client.js";
import { fromJson, toJson } from "./coral/client.js";

export type CoralEnv = {
  network: Network | "devnet";
  networkId: 0 | 1;
  provider: ProviderConfig;
  mnemonic: string[];
};

export type EnvResult = { ok: true; env: CoralEnv } | { ok: false; missing: string[] };

export function loadEnv(envFiles = ["../.env", ".env.local", ".env"]): EnvResult {
  for (const path of envFiles) if (existsSync(path)) loadDotenv({ path, override: false });
  const network = (process.env.CARDANO_NETWORK || "preprod").trim() as Network;
  const indexerUrl = (process.env.INDEXER_URL ?? "").trim();
  const kind = (process.env.PROVIDER || "koios").trim().toLowerCase();
    const apiKey = (process.env.PROVIDER_API_KEY ?? "").trim();
  const baseUrl = (process.env.PROVIDER_URL ?? "").trim();
  const mnemonic = (process.env.MNEMONIC ?? "").trim();

  const missing: string[] = [];
  if (!(network in NETWORK_IDS)) missing.push("CARDANO_NETWORK (preview | preprod | mainnet)");
  let provider: ProviderConfig;
  if (indexerUrl) {
    const adminUrl = (process.env.YACI_ADMIN_URL ?? "").trim();
    provider = { kind: "yaci", url: indexerUrl, adminUrl: adminUrl || undefined };
    } else if (kind === "blockfrost") {
    if (!apiKey && !baseUrl) missing.push("PROVIDER_API_KEY (a Blockfrost project key) or PROVIDER_URL");
    provider = { kind: "blockfrost", network, apiKey, baseUrl: baseUrl || undefined };
  } else if (kind === "koios") {
    provider = { kind: "koios", network, apiKey: apiKey || undefined, baseUrl: baseUrl || undefined };
  } else {
    missing.push("PROVIDER (koios | blockfrost)");
    provider = { kind: "koios", network };
  }
  if (!mnemonic) missing.push("MNEMONIC");
  if (missing.length > 0) return { ok: false, missing };
  return {
    ok: true,
    env: {
      network: indexerUrl ? "devnet" : network,
      networkId: indexerUrl ? 0 : NETWORK_IDS[network],
      provider,
      mnemonic: mnemonic.split(/\s+/),
    },
  };
}

/** The provider, the network and a mnemonic wallet sharing it. */
export async function connect(env: CoralEnv): Promise<{ ctx: CoralContext; wallet: MeshWallet; provider: ChainProvider }> {
  const provider = createProvider(env.provider);
  const wallet = new MeshWallet({
    networkId: env.networkId,
    fetcher: provider,
    submitter: provider,
    key: { type: "mnemonic", words: env.mnemonic },
  });
  await wallet.init();
  const network = await resolveNetwork(env.provider, provider);
  return { ctx: { provider, network, networkId: env.networkId }, wallet, provider };
}

/** What has been deployed on a network: public chain data, safe to commit. */
export type Deployment = { demo?: DemoDeployment; wallet?: GuardedWalletSpec };

export const deploymentFile = (network: string) => `src/deployments/${network}.json`;

export function loadDeployment(network: string): Deployment {
  const path = deploymentFile(network);
  return existsSync(path) ? fromJson<Deployment>(readFileSync(path, "utf-8")) : {};
}

export function saveDeployment(network: string, d: Deployment): void {
  const path = deploymentFile(network);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${toJson(d)}\n`);
}

/** Fund an address from a local devnet's faucet (no-op elsewhere). `ada` is in ADA. */
export async function topupOnDevnet(provider: ChainProvider, address: string, ada: string): Promise<boolean> {
  if (provider instanceof YaciProvider) {
    await provider.addressTopup(address, ada);
    return true;
  }
  return false;
}
