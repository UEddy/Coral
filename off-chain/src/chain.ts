// How Coral reaches the chain. Browser-safe: the frontend and the Node CLI
// share it.
//
//   • a local devnet (Yaci DevKit): its Blockfrost-compatible API, no key;
//   • Koios: public, works without a key (a key raises the rate limit);
//   • Blockfrost: needs a project key.

import {
  BlockfrostProvider,
  customNetwork,
  type IFetcher,
  KoiosProvider,
  type NetworkInput,
  YaciProvider,
} from "@meshsdk/core";

export const NETWORK_IDS = { preview: 0, preprod: 0, mainnet: 1 } as const;
export type Network = keyof typeof NETWORK_IDS;

export type ProviderConfig =
  | { kind: "yaci"; url: string; adminUrl?: string }
  | {
      kind: "koios";
      network: Network;
      apiKey?: string;
      /** Reach Koios through this base URL instead (e.g. a same-origin proxy in a browser app). */
      baseUrl?: string;
    }
  | {
      kind: "blockfrost";
      network: Network;
      /** A Blockfrost project key (when no base URL is given). */
      apiKey: string;
      /** A Blockfrost-compatible endpoint, such as Demeter's, whose URL carries the key. */
      baseUrl?: string;
    };

export type ChainProvider = YaciProvider | KoiosProvider | BlockfrostProvider;

export function createProvider(c: ProviderConfig): ChainProvider {
  switch (c.kind) {
    case "yaci":
      return c.adminUrl ? new YaciProvider(c.url, c.adminUrl) : new YaciProvider(c.url);
    case "koios":
      // The network-name form. (The URL form always sends `Bearer <key>`, so
      // without a key Koios sees "Bearer undefined" and answers 403, which
      // Mesh reports as an empty wallet.)
      // With a custom base URL Mesh always sends `Bearer <key>` (its typings
      // only show the one-argument form), so without a key the header is
      // removed here and any proxy in front of Koios can pass requests as is.
      if (c.baseUrl) {
        const AtUrl = KoiosProvider as unknown as new (baseUrl: string, token?: string) => KoiosProvider;
        const p = new AtUrl(c.baseUrl, c.apiKey ?? "");
        if (!c.apiKey) {
          const http = (p as unknown as { _axiosInstance?: { defaults: { headers: Record<string, unknown> } } })._axiosInstance;
          if (http) delete http.defaults.headers.Authorization;
        }
        return p;
      }
      return c.apiKey
        ? new KoiosProvider(c.network === "mainnet" ? "api" : c.network, c.apiKey)
        : new KoiosProvider(c.network === "mainnet" ? "api" : c.network);
    case "blockfrost":
      // Mesh treats a string starting with "http" as a base URL.
      return c.baseUrl ? new BlockfrostProvider(c.baseUrl) : new BlockfrostProvider(c.apiKey);
  }
}

/**
 * The chain's "now": the latest block's time (POSIX ms). Validity ranges built
 * from it never start ahead of the slot the node checks them against.
 */
export async function chainTime(provider: IFetcher): Promise<number> {
  if (provider instanceof KoiosProvider) {
    const [tip] = await provider.get("tip");
    return Number(tip.block_time) * 1000;
  }
  const block = await provider.get("blocks/latest");
  return Number(block.time) * 1000;
}

/**
 * The network to build for. A public network is identified by name; a local
 * devnet is a `customNetwork` with its own slot clock, derived from its
 * genesis (when served) and latest block.
 */
export async function resolveNetwork(c: ProviderConfig, provider: ChainProvider): Promise<NetworkInput> {
  if (c.kind !== "yaci") return c.network;
  let slotLengthMs = 1000;
  let epochLength = 432000;
  let magic: number | undefined;
  try {
    const genesis = await provider.get("genesis");
    if (Number(genesis?.slot_length) > 0) slotLengthMs = Number(genesis.slot_length) * 1000;
    if (Number(genesis?.epoch_length) > 0) epochLength = Number(genesis.epoch_length);
    if (Number.isSafeInteger(genesis?.network_magic)) magic = genesis.network_magic;
  } catch {
    // no genesis endpoint: keep 1 s slots
  }
  const block = await provider.get("blocks/latest");
  const slot = Number(block?.slot);
  const time = Number(block?.time);
  if (!Number.isFinite(slot) || !Number.isFinite(time)) {
    throw new Error("The devnet returned no latest block to derive its slot timing");
  }
  return customNetwork({ name: "devnet", magic, systemStart: time * 1000 - slot * slotLengthMs, slotLengthMs, epochLength });
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Wait until a submitted transaction's outputs can be read. */
export async function waitForTx(provider: IFetcher, txHash: string, timeoutMs = 300_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      if ((await provider.fetchUTxOs(txHash)).length > 0) return;
    } catch {
      // not indexed yet
    }
    await wait(2500);
  }
  throw new Error(`tx ${txHash} was not confirmed in time`);
}

/** Wait until the chain's latest block reaches `time` (POSIX ms). */
export async function waitUntil(provider: IFetcher, time: number, timeoutMs = 900_000): Promise<void> {
  const ms = time - Date.now();
  if (ms > 0) await wait(ms);
  const deadline = Date.now() + timeoutMs;
  while ((await chainTime(provider)) < time) {
    if (Date.now() > deadline) throw new Error("the chain did not advance in time");
    await wait(2000);
  }
}
