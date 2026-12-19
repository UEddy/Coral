// Coral's transactions, end to end: the demo environment (test stablecoins
// and price feeds), creating a guarded smart wallet, and the keeper and owner
// actions on it. Each function returns a built, unsigned Mesh transaction;
// the caller signs it with the keys it names and submits it.
//
// Browser-safe: no Node-only imports (the Node CLI and the tests add the
// provider and the wallets).

import {
  type Asset,
  type BuiltTx,
  certificate,
  deserializeAddress,
  deserializeDatum,
  type IFetcher,
  type ISubmitter,
  keySigner,
  mConStr0,
  mint,
  type NetworkInput,
  pubKeyAddress,
  scriptAddress as scriptAddressObj,
  serializeAddressObj,
  output,
  type PartEntry,
  type PlutusScript,
  spend,
  stringToHex,
  TxBuilder,
  type TxWallet,
  type UTxO,
  guard,
} from "@meshsdk/core";
import {
  type AssetList,
  assetDepositAllowListScript,
  invokeWithdrawalScript,
  launchParts,
  registerWithdrawalScript,
  SETTINGS_TOKEN_NAME,
  settingsScript,
  settingsScriptAddress,
  smartWalletScript,
  smartWalletScriptAddress,
  type WalletDatum,
  walletConfigToData,
  walletDatumToData,
  walletDepositRedeemer,
  walletMintRedeemer,
  walletUpdatePermissionsParts,
} from "@contracts-library/meshjs";

import {
  type AssetId,
  charli3Datum,
  type Feed,
  type GuardConfig,
  guardStateToData,
  IDLE,
  orcfaxDatum,
  type PlutusJson,
  type PricedAsset,
  type Rational,
  decodeGuardState,
  type WatchState,
} from "./data.js";
import {
  armParts,
  disarmParts,
  evacuateParts,
  feedsCreateParts,
  type GuardSpendParams,
  ownerSpendParts,
  publishReferenceScriptsParts,
} from "./parts.js";
import { BPS, ceilDiv, decodeFeed, discountBps, lte, quorumOf, type Quorum, type Reading, requiredPayout } from "./pricing.js";
import { coralFeedScript, coralGuardScript, mockStableScript, scriptAddress, scriptHash } from "./scripts.js";

export type OutRef = { txHash: string; outputIndex: number };

/** What each call needs: how to read and submit, and the network to build for. */
export type CoralContext = {
  provider: IFetcher & ISubmitter;
  network: NetworkInput;
  networkId: 0 | 1;
};

/** A wallet that signs and pays, with one address (Mesh wallets and CIP-30 wallets in single-address mode). */
export type CoralWallet = TxWallet & { getChangeAddress(): Promise<string> };

/** The wallet's UTxOs, read through the provider (in Mesh's form). */
export async function walletUtxos(ctx: CoralContext, w: CoralWallet): Promise<UTxO[]> {
  return ctx.provider.fetchAddressUTxOs(await w.getChangeAddress());
}

const builder = (ctx: CoralContext) => new TxBuilder({ network: ctx.network, provider: ctx.provider });

const sameRef = (u: UTxO, r: OutRef) => u.input.txHash === r.txHash && u.input.outputIndex === r.outputIndex;

const unitOf = (a: AssetId) => a.policy + a.name;

// ------------------------------------------------------------ the open keeper

/**
 * Coral's open-keeper key. It is PUBLIC on purpose: it is the sha-256 of the
 * text "coral/open-keeper/v1". A wallet that lists it as a member (threshold
 * 1) lets anyone run its guard, because the guard, not the key, decides what
 * an arm, a disarm or an evacuation may do. Never send it funds.
 */
export const OPEN_KEEPER = {
  signingKey: "1595497adf20dc3df6519926eaf0134795aa8732e9259add54e1ef1eb69aa760",
  keyHash: "2879def065a949a3ae94299259f995887469c45a52c87df36f14d441",
} as const;

/** A signer for the open-keeper key, for `built.sign({ signers: [keeperWallet, openKeeperSigner()] })`. */
export const openKeeperSigner = () => keySigner(OPEN_KEEPER.signingKey);

// ------------------------------------------------------------ demo environment

/**
 * The demo environment on a test network: three operator-minted stablecoins
 * (6 decimals) and seven price feeds that mimic the real Charli3 and Orcfax
 * datum layouts, published by the key that holds each feed (the operator, or a
 * second key after `splitDemoFeeds`). On mainnet the same guard reads
 * the real feeds.
 */
export type DemoDeployment = {
  networkId: 0 | 1;
  operatorKeyHash: string;
  /**
   * Where the feed UTxOs live: the operator key's enterprise address. It is
   * apart from the operator's wallet address, so ordinary payments never
   * sweep a feed NFT into change.
   */
    feedAddress: string;
  /**
   * Where the Orcfax-style feeds live once `feeds-split` has moved them to a
   * second key's enterprise address, so the two price sources answer to two
   * keys: moving a coin's price on both then takes both keys.
   */
  feedAddressB?: string;
  /** The UTxO the feed policy is parameterised by. */
  feedSeed: OutRef;
  /**
   * The UTxO the second feed policy is parameterised by: the feeds of demo
   * USDC and USDT, added after the first deployment by `demo-add-stables`.
   * The feed policy is one-shot, so later coins need a policy of their own.
   */
  extraFeedSeed?: OutRef;
};

/** The coins of the first demo deployment. */
export const BASE_DEMO_COINS = ["USDA", "DJED", "USDM"] as const;
/** Coins added later with their own feed policy (`demo-add-stables`). */
export const EXTRA_DEMO_COINS = ["USDC", "USDT"] as const;
export const DEMO_COINS = [...BASE_DEMO_COINS, ...EXTRA_DEMO_COINS] as const;
export type DemoCoin = (typeof DEMO_COINS)[number];

/** Each coin has two independent sources: Charli3 COIN/USD, and Orcfax COIN/ADA × Orcfax ADA/USD. */
export const BASE_DEMO_FEEDS = [
  "C3-USDA-USD",
  "C3-DJED-USD",
  "C3-USDM-USD",
  "OFX-USDA-ADA",
  "OFX-DJED-ADA",
  "OFX-USDM-ADA",
  "OFX-ADA-USD",
] as const;
/** The added coins' feeds. They share the first set's Orcfax ADA/USD feed. */
export const EXTRA_DEMO_FEEDS = ["C3-USDC-USD", "C3-USDT-USD", "OFX-USDC-ADA", "OFX-USDT-ADA"] as const;
export const DEMO_FEEDS = [...BASE_DEMO_FEEDS, ...EXTRA_DEMO_FEEDS] as const;
export type DemoFeed = (typeof DEMO_FEEDS)[number];

const isExtraFeed = (name: DemoFeed) => (EXTRA_DEMO_FEEDS as readonly string[]).includes(name);

/** The coins a deployment has minted: the first three, plus USDC and USDT once they are added. */
export function deployedCoins(d: DemoDeployment): DemoCoin[] {
  return d.extraFeedSeed ? [...DEMO_COINS] : [...BASE_DEMO_COINS];
}

/** The feeds a deployment has created. */
export function deployedFeeds(d: DemoDeployment): DemoFeed[] {
  return d.extraFeedSeed ? [...DEMO_FEEDS] : [...BASE_DEMO_FEEDS];
}

export const DEMO_SCALE = 1_000_000n;

const orcfaxId = (f: string) => `CER/${f.slice(4)}/3`;

export function demoScripts(d: DemoDeployment) {
  const coins = mockStableScript(d.operatorKeyHash);
  const feeds = coralFeedScript(d.feedSeed);
  const extraFeeds = d.extraFeedSeed ? coralFeedScript(d.extraFeedSeed) : undefined;
  return {
    coins,
    coinPolicy: scriptHash(coins),
    feeds,
    feedPolicy: scriptHash(feeds),
    extraFeeds,
    extraFeedPolicy: extraFeeds ? scriptHash(extraFeeds) : undefined,
  };
}

export function demoCoin(d: DemoDeployment, coin: DemoCoin): AssetId {
  return { policy: demoScripts(d).coinPolicy, name: stringToHex(`t${coin}`) };
}

/** The asset of each coin the deployment has minted. */
export function demoCoinIds(d: DemoDeployment): { USDA: AssetId; DJED: AssetId; USDM: AssetId; USDC?: AssetId; USDT?: AssetId } {
  const ids = Object.fromEntries(deployedCoins(d).map((c) => [c, demoCoin(d, c)]));
  return ids as { USDA: AssetId; DJED: AssetId; USDM: AssetId; USDC?: AssetId; USDT?: AssetId };
}

export function demoFeed(d: DemoDeployment, name: DemoFeed): Feed {
  const s = demoScripts(d);
  const policy = isExtraFeed(name) ? s.extraFeedPolicy : s.feedPolicy;
  if (!policy) throw new Error(`feed ${name} is not deployed: run \`demo-add-stables\` first`);
  const token = { policy, name: stringToHex(name) };
  return name.startsWith("C3")
    ? { token, layout: { kind: "charli3", entry: 0 } }
    : { token, layout: { kind: "orcfax", feedId: orcfaxId(name) } };
}

/** A demo coin priced by its two sources, with a depeg line. */
export function demoPricedAsset(d: DemoDeployment, coin: DemoCoin, threshold: Rational): PricedAsset {
  return {
    asset: demoCoin(d, coin),
    scale: DEMO_SCALE,
    sources: [
      { primary: demoFeed(d, `C3-${coin}-USD` as DemoFeed) },
      { primary: demoFeed(d, `OFX-${coin}-ADA` as DemoFeed), quote: demoFeed(d, "OFX-ADA-USD") },
    ],
    threshold,
  };
}

/**
 * The guard configuration of the demo: USDA and DJED watched at $0.97, USDM as
 * the haven (healthy at $0.99 or more), 2 min arm delay, half the balance per
 * 10 min window, a 0.5% to 3% discount over 30 min. See spec/coral.md.
 */
export function demoGuardConfig(d: DemoDeployment, ownerKeyHash: string, harborAddress: string): GuardConfig {
  return {
    owner: { kind: "key", hash: ownerKeyHash },
    harbor: harborAddress,
    watched: [demoPricedAsset(d, "USDA", r(97, 100)), demoPricedAsset(d, "DJED", r(97, 100))],
    havens: [demoPricedAsset(d, "USDM", r(99, 100))],
    armDelay: 120_000,
    maxValidity: 120_000,
    maxFeedAge: 3_600_000,
    toleranceBps: 100,
    fillBps: 5_000,
    fillWindow: 600_000,
    discountMinBps: 50,
    discountMaxBps: 300,
    auctionLen: 1_800_000,
    // 0.1% of each payout to the operator, out of the keeper's 0.5-3% discount.
    feeBps: 10,
    feeTo: { kind: "key", hash: d.operatorKeyHash },
    // Below half the line, Coral stops selling and the owner decides.
    floorBps: 5_000,
  };
}

/** USD prices of the demo coins and of ADA. */
export type Market = Record<DemoCoin | "ADA", Rational>;

/** The datum each demo feed publishes for a market, observed at `now`. */
export function demoFeedDatum(name: DemoFeed, market: Market, now: number, ttlMs = 3_600_000) {
  if (name.startsWith("C3")) {
    const p = market[name.split("-")[1] as DemoCoin];
    const price = (p.num * DEMO_SCALE) / p.den;
    return charli3Datum({ price, precision: 6, created: now, expiry: now + ttlMs });
  }
  if (name === "OFX-ADA-USD") {
    return orcfaxDatum({ feedId: orcfaxId(name), num: market.ADA.num, denom: market.ADA.den, created: now });
  }
  const p = market[name.split("-")[1] as DemoCoin];
  const ada = market.ADA;
  return orcfaxDatum({ feedId: orcfaxId(name), num: p.num * ada.den, denom: p.den * ada.num, created: now });
}

export const r = (num: number | bigint, den: number | bigint = 1): Rational => ({ num: BigInt(num), den: BigInt(den) });

/** All coins at $1, ADA at $0.45. */
export const CALM_MARKET: Market = { USDA: r(1), DJED: r(1), USDM: r(1), USDC: r(1), USDT: r(1), ADA: r(45, 100) };

/**
 * Deploy the demo environment in one transaction, signed by the operator:
 * mint `supply` of each coin to the operator, and create the seven feeds.
 */
export async function deployDemo(
  ctx: CoralContext,
  operator: CoralWallet,
  p: { market: Market; now: number; supply: bigint },
): Promise<{ deployment: DemoDeployment; built: BuiltTx }> {
  const operatorAddress = await operator.getChangeAddress();
  const operatorKeyHash = deserializeAddress(operatorAddress).pubKeyHash;
  const utxos = await walletUtxos(ctx, operator);
  const seed = utxos.find((u) => u.output.amount.length === 1) ?? utxos[0];
  if (!seed) throw new Error("the operator wallet is empty");
  const deployment: DemoDeployment = {
    networkId: ctx.networkId,
    operatorKeyHash,
    feedAddress: serializeAddressObj(pubKeyAddress(operatorKeyHash), ctx.networkId),
    feedSeed: { txHash: seed.input.txHash, outputIndex: seed.input.outputIndex },
  };
  const s = demoScripts(deployment);
  const coinAssets = Object.fromEntries(BASE_DEMO_COINS.map((c) => [stringToHex(`t${c}`), p.supply]));
  const parts: PartEntry[] = [
    feedsCreateParts({
      script: s.feeds,
      policyId: s.feedPolicy,
      seed,
      feeds: BASE_DEMO_FEEDS.map((name) => ({ tokenName: stringToHex(name), datum: demoFeedDatum(name, p.market, p.now) })),
      feedAddress: deployment.feedAddress,
    }),
    guard.pubKey({ keyHash: operatorKeyHash }),
    mint.plutus({ script: s.coins, redeemer: { data: mConStr0([]) }, assets: coinAssets }),
    output({
      address: operatorAddress,
      value: {
        lovelace: 2_000_000n,
        ...Object.fromEntries(BASE_DEMO_COINS.map((c) => [s.coinPolicy + stringToHex(`t${c}`), p.supply])),
      },
    }),
  ];
  return { deployment, built: await builder(ctx).build(parts, { payer: operator }) };
}

/**
 * Add demo USDC and USDT to a deployment, in one transaction signed by the
 * operator: mint `supply` of each under the same coin policy, and create their
 * four feeds under a second feed policy, seeded by one of the operator's UTxOs.
 * The Charli3-style feeds go to the operator's feed address, the Orcfax-style
 * ones to the second feed key's address once the feeds are split, so each
 * source keeps answering to its own key. Nothing about existing wallets changes.
 */
export async function addDemoStables(
  ctx: CoralContext,
  operator: CoralWallet,
  d: DemoDeployment,
  p: { market: Market; now: number; supply: bigint },
): Promise<{ deployment: DemoDeployment; built: BuiltTx }> {
  if (d.extraFeedSeed) throw new Error("demo USDC and USDT are already deployed");
  const operatorAddress = await operator.getChangeAddress();
  if (deserializeAddress(operatorAddress).pubKeyHash !== d.operatorKeyHash) throw new Error("sign with the operator key");
  const utxos = await walletUtxos(ctx, operator);
  const seed = utxos.find((u) => u.output.amount.length === 1) ?? utxos[0];
  if (!seed) throw new Error("the operator wallet is empty");
  const deployment: DemoDeployment = { ...d, extraFeedSeed: { txHash: seed.input.txHash, outputIndex: seed.input.outputIndex } };
  const s = demoScripts(deployment);
  // Charli3-style feeds stay with the operator; Orcfax-style ones go to the second key once split.
  const feedAddressOf = (name: DemoFeed) => (feedFamily(name) === "orcfax" ? (d.feedAddressB ?? d.feedAddress) : d.feedAddress);
  const parts: PartEntry[] = [
    spend.pubKey({ utxo: seed }),
    mint.plutus({
      script: s.extraFeeds!,
      redeemer: { data: mConStr0([]) },
      assets: Object.fromEntries(EXTRA_DEMO_FEEDS.map((name) => [stringToHex(name), 1n])),
    }),
    EXTRA_DEMO_FEEDS.map((name) =>
      output({
        address: feedAddressOf(name),
        value: { lovelace: 2_000_000n, [s.extraFeedPolicy! + stringToHex(name)]: 1n },
        datum: { type: "inline", data: demoFeedDatum(name, p.market, p.now) },
      }),
    ),
    guard.pubKey({ keyHash: d.operatorKeyHash }),
    mint.plutus({
      script: s.coins,
      redeemer: { data: mConStr0([]) },
      assets: Object.fromEntries(EXTRA_DEMO_COINS.map((c) => [stringToHex(`t${c}`), p.supply])),
    }),
    output({
      address: operatorAddress,
      value: {
        lovelace: 2_000_000n,
        ...Object.fromEntries(EXTRA_DEMO_COINS.map((c) => [s.coinPolicy + stringToHex(`t${c}`), p.supply])),
      },
    }),
  ];
  return { deployment, built: await builder(ctx).build(parts, { payer: operator }) };
}

/** The feed UTxOs of the deployed feeds, by feed name, at the feed addresses. */
export async function fetchDemoFeeds(ctx: CoralContext, d: DemoDeployment): Promise<Partial<Record<DemoFeed, UTxO>>> {
    const utxos = (
    await Promise.all([d.feedAddress, d.feedAddressB].filter((a): a is string => !!a).map((a) => ctx.provider.fetchAddressUTxOs(a)))
  ).flat();
  const out: Partial<Record<DemoFeed, UTxO>> = {};
  for (const name of deployedFeeds(d)) {
    const unit = unitOf(demoFeed(d, name).token);
    const u = utxos.find((x) => x.output.amount.some((a) => a.unit === unit));
        if (!u) throw new Error(`feed ${name} not found at the feed addresses`);
    out[name] = u;
  }
  return out;
}

/** The demo feeds of one source family: Charli3-style (`C3-`) or Orcfax-style (`OFX-`). */
export const feedFamily = (name: DemoFeed): "charli3" | "orcfax" => (name.startsWith("C3-") ? "charli3" : "orcfax");

/**
 * Publish a new market observation to the demo feeds the signer holds: all
 * seven while one key holds them, or one source family each after
 * `feeds-split`.
 */
export async function updateDemoFeeds(
  ctx: CoralContext,
  operator: TxWallet,
  d: DemoDeployment,
  p: { market: Market; now: number },
): Promise<BuiltTx> {
  const feeds = await fetchDemoFeeds(ctx, d);
  const signer = deserializeAddress(await operator.getChangeAddress()).pubKeyHash;
  const mine = deployedFeeds(d).filter((name) => deserializeAddress(feeds[name]!.output.address).pubKeyHash === signer);
  if (mine.length === 0) throw new Error("this key holds none of the demo feeds");
  const parts: PartEntry[] = mine.map((name) => [
    spend.pubKey({ utxo: feeds[name]! }),
    output({
      address: feeds[name]!.output.address,
      value: feeds[name]!.output.amount,
      datum: { type: "inline", data: demoFeedDatum(name, p.market, p.now) },
    }),
  ]);
    return builder(ctx).build(parts, { payer: operator });
}

/**
 * Move the Orcfax-style feeds, with a fresh reading, from the operator to a second
 * key's enterprise address. After this, the operator publishes the
 * Charli3-style source and the second key the Orcfax-style one.
 */
export async function splitDemoFeeds(
  ctx: CoralContext,
  operator: TxWallet,
  d: DemoDeployment,
  oracleBKeyHash: string,
  p: { market: Market; now: number },
): Promise<{ deployment: DemoDeployment; built: BuiltTx }> {
  if (d.feedAddressB) throw new Error("the feeds are already split");
  if (oracleBKeyHash === d.operatorKeyHash) throw new Error("the second feed key must differ from the operator");
  const feedAddressB = serializeAddressObj(pubKeyAddress(oracleBKeyHash), ctx.networkId);
  const feeds = await fetchDemoFeeds(ctx, d);
  const parts: PartEntry[] = deployedFeeds(d).filter((n) => feedFamily(n) === "orcfax").map((name) => [
    spend.pubKey({ utxo: feeds[name]! }),
    output({ address: feedAddressB, value: feeds[name]!.output.amount, datum: { type: "inline", data: demoFeedDatum(name, p.market, p.now) } }),
  ]);
  return { deployment: { ...d, feedAddressB }, built: await builder(ctx).build(parts, { payer: operator }) };
}

/** Send coins from the operator to an address (demo funding). */
export async function sendCoins(
  ctx: CoralContext,
  from: TxWallet,
  to: string,
  value: Asset[],
): Promise<BuiltTx> {
  return builder(ctx).build([output({ address: to, value })], { payer: from });
}

// ------------------------------------------------------------ guarded wallet

/**
 * All that determines a guarded wallet. Persist it: the scripts,
 * addresses and the guard are all derived from it.
 */
export type GuardedWalletSpec = {
  networkId: 0 | 1;
  ownerKeyHash: string;
  /** The members settings' one-shot seed. */
  settingsSeed: OutRef;
  /** The wallet NFT's one-shot seed. */
  walletSeed: OutRef;
  walletTokenName: string;
  /** Minimum delay before a change to the members settings applies (ms). */
  applyDelay: number;
  config: GuardConfig;
  /** Where the wallet and guard reference scripts are parked. */
  vaultAddress: string;
  /** The guard's harbor address (`config.harbor`): where keepers pay. */
  harborAddress: string;
  /**
   * Reference scripts: the wallet's from the setup transaction, the guard's
   * once it is published (after the mint, so the guard's parameters stay off
   * chain until its stake credential is registered).
   */
  refs?: { wallet: OutRef; guard?: OutRef };
  /**
   * The script hashes as deployed. A build from different validator code
   * gives different hashes; `checkDeployment` and the tests compare them.
   */
  deployed?: { guardHash: string; walletHash: string; depositorHash: string };
};

export const WALLET_TOKEN_NAME = stringToHex("coral");

export function guardedWalletScripts(spec: GuardedWalletSpec) {
  const ownerKey = { kind: "key", hash: spec.ownerKeyHash } as const;
  const settings = settingsScript({
    seedUtxo: spec.settingsSeed,
    proposeAuth: ownerKey,
    applyAuth: ownerKey,
    applyDelay: spec.applyDelay,
    settingsTokenName: SETTINGS_TOKEN_NAME,
  });
  const settingsPolicy = scriptHash(settings);
  const wallet = smartWalletScript({
    seedUtxo: spec.walletSeed,
    settingsPolicy,
    settingsTokenName: SETTINGS_TOKEN_NAME,
    walletTokenName: spec.walletTokenName,
    admin: ownerKey,
  });
  const walletHash = scriptHash(wallet);
  const guardScript = coralGuardScript({ walletHash, walletTokenName: spec.walletTokenName, config: spec.config });
  const depositor = assetDepositAllowListScript({
    wallet: { kind: "script", hash: walletHash },
    walletTokenName: spec.walletTokenName,
    allowed: depositAllowList(spec.config),
  });
  return {
    settings,
    settingsPolicy,
    settingsAddress: settingsScriptAddress(settings, spec.networkId),
    wallet,
    walletHash,
    walletAddress: smartWalletScriptAddress(wallet, spec.networkId),
    walletUnit: walletHash + spec.walletTokenName,
    guard: guardScript,
    guardHash: scriptHash(guardScript),
    depositor,
    depositorHash: scriptHash(depositor),
  };
}

/**
 * The coins a deposit may bring into the wallet: the coins Coral watches,
 * grouped by policy (ada always passes). Anything else is refused, so nobody
 * can fill the wallet with junk tokens that eat its ada buffer, and nothing
 * sits in the wallet unguarded.
 */
export function depositAllowList(config: GuardConfig): AssetList {
  const byPolicy = new Map<string, Set<string>>();
  for (const a of config.watched) {
    if (a.asset.policy === "") continue;
    const names = byPolicy.get(a.asset.policy) ?? new Set<string>();
    names.add(a.asset.name);
    byPolicy.set(a.asset.policy, names);
  }
  return [...byPolicy].map(([policy, names]) => [policy, [...names].sort()]);
}

/** The reference vault: the `mock_stable` address of a key, where nothing can ever be spent. */
export const vaultAddressFor = (operatorKeyHash: string, networkId: 0 | 1) =>
  scriptAddress(mockStableScript(operatorKeyHash), networkId);

/**
 * Step 1 of creating a guarded wallet (owner-signed): launch the members
 * settings (members: the owner and the open-keeper key, threshold 1) and park
 * the wallet script as a reference script. Picks two of the owner's UTxOs as
 * seeds; the wallet seed is left unspent for step 2.
 */
export async function setupGuardedWallet(
  ctx: CoralContext,
  owner: CoralWallet,
  p: { config: GuardConfig; vaultAddress: string; applyDelay?: number },
): Promise<{ spec: GuardedWalletSpec; built: BuiltTx }> {
  const ownerAddress = await owner.getChangeAddress();
  const ownerKeyHash = deserializeAddress(ownerAddress).pubKeyHash;
  const harborAddress = p.config.harbor;
  const h = deserializeAddress(harborAddress);
  const harborCredential = h.pubKeyHash
    ? ({ kind: "key", hash: h.pubKeyHash } as const)
    : ({ kind: "script", hash: h.scriptHash } as const);
  const lovelaceOf = (u: UTxO) => BigInt(u.output.amount.find((x) => x.unit === "lovelace")?.quantity ?? "0");
  // Seeds are spent (settings now, wallet in step 2), so any UTxO will do;
  // the wallet seed is the smallest of at least 2 ADA, kept out of step 1.
  const utxos = (await walletUtxos(ctx, owner)).sort((x, y) => Number(lovelaceOf(x) - lovelaceOf(y)));
  const walletSeed = utxos.find((u) => lovelaceOf(u) >= 2_000_000n);
  const settingsSeed = utxos.find((u) => u !== walletSeed);
  if (!walletSeed || !settingsSeed) {
    throw new Error("the owner needs at least two UTxOs (one of at least 2 ADA): send yourself some ADA first");
  }
  const spec: GuardedWalletSpec = {
    networkId: ctx.networkId,
    ownerKeyHash,
    settingsSeed: { ...settingsSeed.input },
    walletSeed: { ...walletSeed.input },
    walletTokenName: WALLET_TOKEN_NAME,
    applyDelay: p.applyDelay ?? 86_400_000,
    config: p.config,
    vaultAddress: p.vaultAddress,
    harborAddress,
  };
  const s = guardedWalletScripts(spec);
  for (const [name, c] of [["harbor", harborCredential], ["fee recipient", p.config.feeTo]] as const) {
    if (c.kind === "script" && c.hash === s.walletHash) throw new Error(`the ${name} may not be the wallet itself`);
    // A payout carries the wallet input as its datum; a script expecting its own datum could never spend it.
    if (c.kind === "script") throw new Error(`the ${name} must be a key address, not a script`);
  }
  if ([...p.config.watched, ...p.config.havens].some((a) => a.asset.policy === "")) {
    // The wallet's own ADA pays its minimum-UTxO; a swap or payout in ADA would compete with it.
    throw new Error("ADA cannot be a watched coin or a haven: use native stablecoins");
  }
  if (p.config.feeBps < 0 || p.config.feeBps > p.config.discountMinBps) {
    throw new Error("the protocol fee must be between 0 and the minimum discount");
  }
  if (p.config.floorBps < MIN_FLOOR_BPS || p.config.floorBps >= 10_000) {
    throw new Error("the price floor must be from 10% of the line to just under it (1000 to 9999 bps)");
  }
  if (p.config.feeTo.kind === harborCredential.kind && p.config.feeTo.hash === harborCredential.hash) {
    throw new Error("the fee recipient must differ from the harbor");
  }
  const parts: PartEntry[] = [
    launchParts({
      script: s.settings,
      seedUtxo: settingsSeed,
      datum: {
        current: walletConfigToData({ members: [ownerKeyHash, OPEN_KEEPER.keyHash], threshold: 1 }),
        next: null,
        nextApply: null,
      },
      applyAuth: { kind: "key", hash: ownerKeyHash },
      networkId: ctx.networkId,
    }),
    publishReferenceScriptsParts({ scripts: [s.wallet], vaultAddress: p.vaultAddress }),
  ];
  const built = await builder(ctx).build(parts, { payer: owner, canSelect: notSeed(spec) });
  return { spec, built };
}

const notSeed = (spec: GuardedWalletSpec) => (u: { txHash: string; outputIndex: number }) =>
  !(u.txHash === spec.walletSeed.txHash && u.outputIndex === spec.walletSeed.outputIndex);

/**
 * Step 3 (owner-paid), after the mint: park the guard script as a reference
 * script for the keepers' transactions. Publishing it only now keeps the
 * guard's parameters off chain until its stake credential is registered.
 * They are not secret (anyone who guesses them can compute the hash and
 * register that credential first with a legacy certificate, which runs no
 * script), but a front-run costs only a new setup with one parameter changed.
 */
export async function publishGuardScript(
  ctx: CoralContext,
  owner: CoralWallet,
  spec: GuardedWalletSpec,
): Promise<BuiltTx> {
  const s = guardedWalletScripts(spec);
  return builder(ctx).build(publishReferenceScriptsParts({ scripts: [s.guard], vaultAddress: spec.vaultAddress }), {
    payer: owner,
    canSelect: notSeed(spec),
  });
}

/** Find the wallet and (once published) guard reference scripts by script hash. */
export async function findReferenceScripts(
  ctx: CoralContext,
  spec: GuardedWalletSpec,
  txHashes: string[],
): Promise<{ wallet: OutRef; guard?: OutRef }> {
  const s = guardedWalletScripts(spec);
  const outs = (await Promise.all(txHashes.map((h) => ctx.provider.fetchUTxOs(h))))
    .flat()
    .filter((u) => u.output.address === spec.vaultAddress && u.output.scriptRef);
  const byHash = (h: string) =>
    outs.find((u) => u.output.scriptHash === h) ??
    outs.find((u) => (u.output.scriptRef ?? "").includes(h === s.walletHash ? s.wallet.code : s.guard.code));
  const wallet = byHash(s.walletHash);
  const guardRef = byHash(s.guardHash);
  if (!wallet) throw new Error("the wallet reference script was not found in the setup transactions");
  return { wallet: { ...wallet.input }, ...(guardRef ? { guard: { ...guardRef.input } } : {}) };
}

const WALLET_OUTPUT = "wallet";

/** The canonical data of a stateless library script (the deposit allow-list). */
const STATELESS = 0;

/** The wallet datum: Coral is the only spender, the deposit allow-list the only depositor. */
export function walletDatum(guardHash: string, state: WatchState[], depositorHash: string): WalletDatum {
  return {
    spenders: [{ scriptHash: guardHash, data: guardStateToData(state) }],
    depositors: [{ scriptHash: depositorHash, data: STATELESS }],
  };
}

function refSource(ref: OutRef, hash: string) {
  return { reference: ref, scriptHash: hash, version: "V3" as const };
}

function requireWalletRef(spec: GuardedWalletSpec): OutRef {
  if (!spec.refs?.wallet) throw new Error("the wallet's reference script is missing (run the setup step first)");
  return spec.refs.wallet;
}

function requireRefs(spec: GuardedWalletSpec): { wallet: OutRef; guard: OutRef } {
  const wallet = requireWalletRef(spec);
  if (!spec.refs?.guard) throw new Error("the guard's reference script is missing (publish it after the mint)");
  return { wallet, guard: spec.refs.guard };
}

/**
 * Where this build's scripts differ from the ones recorded as deployed (an
 * empty list when they match, or when nothing is recorded). A mismatch means
 * the validators were built from other code than the deployment: rebuild with
 * `just build`, or check out the commit the deployment came from.
 */
export function deploymentDrift(spec: GuardedWalletSpec): string[] {
  if (!spec.deployed) return [];
  const s = guardedWalletScripts(spec);
  const built = { guardHash: s.guardHash, walletHash: s.walletHash, depositorHash: s.depositorHash };
  return (Object.keys(built) as (keyof typeof built)[])
    .filter((k) => built[k] !== spec.deployed![k])
    .map((k) => `${k}: built ${built[k].slice(0, 12)}…, deployed ${spec.deployed![k].slice(0, 12)}…`);
}

/** The hashes to record as deployed. */
export function deployedHashes(spec: GuardedWalletSpec): NonNullable<GuardedWalletSpec["deployed"]> {
  const s = guardedWalletScripts(spec);
  return { guardHash: s.guardHash, walletHash: s.walletHash, depositorHash: s.depositorHash };
}

/**
 * Step 2 (owner-signed): mint the wallet NFT, register the guard as the
 * wallet's spender with its idle state and the deposit allow-list as its
 * depositor, and make the first deposit.
 */
export async function mintGuardedWallet(
  ctx: CoralContext,
  owner: CoralWallet,
  spec: GuardedWalletSpec,
  deposit: Asset[] = [],
): Promise<BuiltTx> {
  const walletRef = requireWalletRef(spec);
  const s = guardedWalletScripts(spec);
  const seed = (await walletUtxos(ctx, owner)).find((u) => sameRef(u, spec.walletSeed));
  if (!seed) throw new Error("the wallet seed UTxO is gone; start again from the setup step");
  const value: Asset[] = [
    { unit: "lovelace", quantity: "5000000" },
    { unit: s.walletUnit, quantity: "1" },
    ...deposit.filter((a) => a.unit !== "lovelace"),
  ];
  const parts: PartEntry[] = [
    guard.pubKey({ keyHash: spec.ownerKeyHash }),
    certificate.stakeRegistration({
      stake: { type: "SCRIPT", value: s.guardHash },
      // The guard script goes inline: it is published as a reference script
      // only after this mint, so nobody can register its credential first.
      witness: { plutus: s.guard, redeemer: { data: mConStr0([]) } },
    }),
    registerWithdrawalScript(s.depositor),
    mint.plutus({
      script: refSource(walletRef, s.walletHash),
      redeemer: { data: (tx) => walletMintRedeemer(tx.output(WALLET_OUTPUT)) },
      assets: { [spec.walletTokenName]: 1n },
    }),
    spend.pubKey({ utxo: seed }),
    output({
      label: WALLET_OUTPUT,
      address: s.walletAddress,
      value,
      datum: {
        type: "inline",
        data: walletDatumToData(walletDatum(s.guardHash, spec.config.watched.map(() => IDLE), s.depositorHash)),
      },
    }),
  ];
  return builder(ctx).build(parts, { payer: owner });
}

/** The wallet as it stands on chain. */
export type WalletView = {
  utxo: UTxO;
  state: WatchState[];
  balance: (a: AssetId) => bigint;
};

export async function fetchWallet(ctx: CoralContext, spec: GuardedWalletSpec): Promise<WalletView> {
  const s = guardedWalletScripts(spec);
  const utxo = (await ctx.provider.fetchAddressUTxOs(s.walletAddress)).find((u) =>
    u.output.amount.some((a) => a.unit === s.walletUnit),
  );
  if (!utxo) throw new Error("the guarded wallet was not found on chain");
  if (!utxo.output.plutusData) throw new Error("the wallet UTxO has no inline datum");
  const datum = deserializeDatum<PlutusJson>(utxo.output.plutusData);
  const spenders = datum.fields?.[0]?.map ?? [];
  const entry = spenders.find((e) => e.k.bytes === s.guardHash);
  if (!entry) {
    const drift = deploymentDrift(spec);
    throw new Error(
      drift.length
        ? `this build's guard is not the deployed one (${drift.join("; ")}): rebuild with \`just build\` or use the deployment's commit`
        : "Coral is not a spender of this wallet",
    );
  }
  const state = decodeGuardState(entry.v);
  const balance = (a: AssetId) => {
    const unit = a.policy === "" ? "lovelace" : unitOf(a);
    return BigInt(utxo.output.amount.find((x) => x.unit === unit)?.quantity ?? "0");
  };
  return { utxo, state, balance };
}

/** Deposit into the wallet (anyone may; no spender runs, the deposit allow-list does). */
export async function depositToWallet(
  ctx: CoralContext,
  payer: TxWallet,
  spec: GuardedWalletSpec,
  deposit: Asset[],
): Promise<BuiltTx> {
  const walletRef = requireWalletRef(spec);
  const s = guardedWalletScripts(spec);
  const w = await fetchWallet(ctx, spec);
  const value = addAssets(w.utxo.output.amount, deposit);
  return builder(ctx).build(
    [
      invokeWithdrawalScript(s.depositor),
      spend.plutus({
        utxo: w.utxo,
        script: refSource(walletRef, s.walletHash),
        redeemer: { data: (tx) => walletDepositRedeemer(tx.output(WALLET_OUTPUT)) },
      }),
      output({
        label: WALLET_OUTPUT,
        address: s.walletAddress,
        value,
        datum: { type: "inline", data: walletDatumToData(walletDatum(s.guardHash, w.state, s.depositorHash)) },
      }),
    ],
    { payer },
  );
}

export function addAssets(base: Asset[], extra: Asset[]): Asset[] {
  const m = new Map<string, bigint>();
  for (const a of [...base, ...extra]) m.set(a.unit, (m.get(a.unit) ?? 0n) + BigInt(a.quantity));
  return [...m].filter(([, q]) => q !== 0n).map(([unit, q]) => ({ unit, quantity: q.toString() }));
}

// ------------------------------------------------------------ observing prices

/**
 * A feed's identity: its token, plus the feed id for Orcfax, whose facts for
 * several feeds share one token.
 */
export const feedKey = (f: Feed) => unitOf(f.token) + (f.layout.kind === "orcfax" ? `|${f.layout.feedId}` : "");

/** The feeds a guard reads, deduplicated. */
export function configFeeds(config: GuardConfig): Feed[] {
  const all = [...config.watched, ...config.havens].flatMap((a) =>
    a.sources.flatMap((s) => (s.quote ? [s.primary, s.quote] : [s.primary])),
  );
  const seen = new Set<string>();
  return all.filter((f) => {
    const k = feedKey(f);
    return seen.has(k) ? false : (seen.add(k), true);
  });
}

/**
 * The UTxO a transaction should carry for a feed: of those holding the feed's
 * token whose datum names the feed (an Orcfax fact names its feed id), the
 * newest. The guard reads the first reference input that holds the token and
 * names the feed, so carrying just this one leaves it no other choice.
 */
export function pickFeed(feedUtxos: UTxO[], f: Feed): { utxo: UTxO; reading: Reading } | undefined {
  const unit = unitOf(f.token);
  let best: { utxo: UTxO; reading: Reading } | undefined;
  for (const utxo of feedUtxos) {
    if (!utxo.output.plutusData || !utxo.output.amount.some((a) => a.unit === unit)) continue;
    let reading: Reading;
    try {
      reading = decodeFeed(deserializeDatum<PlutusJson>(utxo.output.plutusData), f.layout);
    } catch {
      continue;
    }
    if (!best || reading.created > best.reading.created) best = { utxo, reading };
  }
  return best;
}

/** Feed UTxOs, by `feedKey`, with their decoded readings. */
export type Observation = Map<string, { utxo: UTxO; reading: Reading }>;

export function observe(config: GuardConfig, feedUtxos: UTxO[]): Observation {
  const obs: Observation = new Map();
  for (const f of configFeeds(config)) {
    const picked = pickFeed(feedUtxos, f);
    if (!picked) throw new Error(`no datum found for feed ${feedKey(f)}`);
    obs.set(feedKey(f), picked);
  }
  return obs;
}

function assetReadings(asset: PricedAsset, obs: Observation): [Reading[], Reading[]] {
  return asset.sources.map((s) =>
    (s.quote ? [s.primary, s.quote] : [s.primary]).map((f) => obs.get(feedKey(f))!.reading),
  ) as [Reading[], Reading[]];
}

export function assetQuorum(config: GuardConfig, asset: PricedAsset, obs: Observation, upper: number): Quorum {
  return quorumOf(asset, assetReadings(asset, obs), upper, config.maxFeedAge, config.toleranceBps);
}

/** How old a reading may be when a coin is armed or swapped: never more than one window. */
export function evacuationFeedAge(config: GuardConfig): number {
  return Math.min(config.maxFeedAge, config.fillWindow);
}

/** The quorum an arm is decided on, as the guard sees it: readings no older than one window. */
export function armQuorum(config: GuardConfig, asset: PricedAsset, obs: Observation, upper: number): Quorum {
  return quorumOf(asset, assetReadings(asset, obs), upper, evacuationFeedAge(config), config.toleranceBps);
}

/**
 * The quorum a swap of a watched coin is priced from, as the guard sees it:
 * readings made after the arm and no older than `evacuationFeedAge`.
 */
export function swapQuorum(
  config: GuardConfig,
  asset: PricedAsset,
  obs: Observation,
  state: WatchState,
  upper: number,
): Quorum {
  return quorumOf(
    asset,
    assetReadings(asset, obs),
    upper,
    evacuationFeedAge(config),
    config.toleranceBps,
    Number(state.armedAt),
  );
}

/** Whether a watched coin has readings made after its arm (both sources, all feeds). */
export function readingsAfterArm(asset: PricedAsset, obs: Observation, state: WatchState): boolean {
  return assetReadings(asset, obs).every((rs) => rs.every((r) => r.created > Number(state.armedAt)));
}

/** The latest upper bound at which a coin's readings may still price a swap: one window at most. */
export function swapFreshUntil(config: GuardConfig, asset: PricedAsset, obs: Observation): number {
  let until = Number.MAX_SAFE_INTEGER;
  for (const rs of assetReadings(asset, obs)) {
    for (const r of rs) {
      until = Math.min(until, r.created + evacuationFeedAge(config));
      if (r.expiry !== undefined) until = Math.min(until, r.expiry);
    }
  }
  return until;
}

/**
 * A keeper window narrowed so a swap's readings stay inside one fill window:
 * the watched coin's, and the haven's when one is given.
 */
export function swapWindow(
  config: GuardConfig,
  asset: PricedAsset,
  obs: Observation,
  win: KeeperWindow,
  haven?: PricedAsset,
): KeeperWindow | null {
  let fresh = swapFreshUntil(config, asset, obs);
  if (haven) fresh = Math.min(fresh, swapFreshUntil(config, haven, obs));
  const validUntil = Math.min(win.validUntil, Math.floor(fresh / 1000) * 1000);
  return validUntil > win.validFrom ? { validFrom: win.validFrom, validUntil } : null;
}

/** The haven's quorum as the guard prices a payout: readings no older than one window. */
export function havenQuorum(config: GuardConfig, haven: PricedAsset, obs: Observation, upper: number): Quorum {
  return quorumOf(haven, assetReadings(haven, obs), upper, evacuationFeedAge(config), config.toleranceBps);
}

/** The latest upper bound at which all readings are still fresh. */
export function freshUntil(config: GuardConfig, obs: Observation): number {
  let until = Number.MAX_SAFE_INTEGER;
  for (const { reading } of obs.values()) {
    until = Math.min(until, reading.created + config.maxFeedAge);
    if (reading.expiry !== undefined) until = Math.min(until, reading.expiry);
  }
  return until;
}

// ------------------------------------------------------------ keeper actions

export type KeeperWindow = {
  /** Lower bound (POSIX ms, whole seconds). */
  validFrom: number;
  /** Upper bound (POSIX ms, whole seconds). */
  validUntil: number;
};

/** A validity window starting at `now`, as long as the guard and the feeds allow. */
export function keeperWindow(config: GuardConfig, obs: Observation, now: number, span = 300_000): KeeperWindow {
  const validFrom = Math.floor(now / 1000) * 1000;
  const cap = Math.min(validFrom + Math.min(span, config.maxValidity), freshUntil(config, obs));
  const validUntil = Math.floor(cap / 1000) * 1000;
  if (validUntil <= validFrom) throw new Error("the feeds are too old to act on: wait for a fresh observation");
  return { validFrom, validUntil };
}

function spendParams(
  spec: GuardedWalletSpec,
  w: WalletView,
  settingsUtxo: UTxO,
  obs: Observation,
  win: KeeperWindow,
  nextState: WatchState[],
  continuation: Asset[],
  signer: string,
): GuardSpendParams {
  const refs = requireRefs(spec);
  const s = guardedWalletScripts(spec);
  return {
    walletScript: refSource(refs.wallet, s.walletHash),
    guardScript: refSource(refs.guard, s.guardHash),
    walletUtxo: w.utxo,
    settingsUtxo,
    walletDatum: walletDatum(s.guardHash, w.state, s.depositorHash),
    guardHash: s.guardHash,
    nextState,
    continuation,
    signer,
    feeds: [...new Map([...obs.values()].map((o) => [`${o.utxo.input.txHash}#${o.utxo.input.outputIndex}`, o.utxo])).values()],
    validFrom: win.validFrom,
    validUntil: win.validUntil,
  };
}

export async function fetchSettingsUtxo(ctx: CoralContext, spec: GuardedWalletSpec): Promise<UTxO> {
  const s = guardedWalletScripts(spec);
  const unit = s.settingsPolicy + SETTINGS_TOKEN_NAME;
  const u = (await ctx.provider.fetchAddressUTxOs(s.settingsAddress)).find((x) =>
    x.output.amount.some((a) => a.unit === unit),
  );
  if (!u) throw new Error("the wallet's members settings were not found");
  return u;
}

const replaceAt = <T>(xs: T[], i: number, x: T) => xs.map((y, j) => (j === i ? x : y));

export type KeeperInput = {
  ctx: CoralContext;
  /** Pays the fee (and, to evacuate, the haven coin); gets the change. */
  keeper: TxWallet;
  spec: GuardedWalletSpec;
  feedUtxos: UTxO[];
  now: number;
  /** The member key that signs; the open-keeper key by default. */
  signer?: string;
  /** Longest validity window to ask for (ms); an arm starts the clock at its end. */
  span?: number;
};

async function keeperContext(k: KeeperInput) {
  const [w, settingsUtxo] = await Promise.all([fetchWallet(k.ctx, k.spec), fetchSettingsUtxo(k.ctx, k.spec)]);
  const obs = observe(k.spec.config, k.feedUtxos);
  const win = keeperWindow(k.spec.config, obs, k.now, k.span);
  return { w, settingsUtxo, obs, win, signer: k.signer ?? OPEN_KEEPER.keyHash };
}

/** Start the clock on a watched coin both sources show at or below its line. */
export async function arm(k: KeeperInput, watchIx: number): Promise<BuiltTx> {
  const { w, settingsUtxo, obs, win: wide, signer } = await keeperContext(k);
  if (!mayArm(k.spec.config, w.state[watchIx], wide.validFrom)) throw new Error("this coin is already armed");
  // The guard arms only on readings no older than one window.
  const win = swapWindow(k.spec.config, k.spec.config.watched[watchIx], obs, wide);
  if (!win) throw new Error("the readings are older than one window; wait for the oracles to publish again");
  const next = replaceAt(w.state, watchIx, { ...w.state[watchIx], armedAt: BigInt(win.validUntil) });
  const p = spendParams(k.spec, w, settingsUtxo, obs, win, next, w.utxo.output.amount, signer);
  return builder(k.ctx).build(armParts(p, watchIx), { payer: k.keeper });
}

/** Stop the clock once both sources show the coin above its line again. */
export async function disarm(
  k: KeeperInput,
  watchIx: number,
  /** Skip the off-chain reading check, so the guard itself decides (testing). */
  opts: { unchecked?: boolean } = {},
): Promise<BuiltTx> {
  const { w, settingsUtxo, obs, win, signer } = await keeperContext(k);
  // The guard disarms only on readings made after the arm.
  if (!opts.unchecked && !readingsAfterArm(k.spec.config.watched[watchIx], obs, w.state[watchIx]))
    throw new Error("no reading made after the arm yet; wait for the oracles to publish again");
  const next = replaceAt(w.state, watchIx, { ...w.state[watchIx], armedAt: 0n });
  const p = spendParams(k.spec, w, settingsUtxo, obs, win, next, w.utxo.output.amount, signer);
  return builder(k.ctx).build(disarmParts(p, watchIx), { payer: k.keeper });
}

/**
 * The last moment an arm made at `armedAt` may be used: the arm delay plus two
 * auction lengths (mirrors `guard.arm_expiry`). After it, the coin must be
 * armed again, which restarts the delay and the auction.
 */
export function armExpiry(config: Pick<GuardConfig, "armDelay" | "auctionLen">, armedAt: bigint): number {
  return Number(armedAt) + config.armDelay + 2 * config.auctionLen;
}

/** May a keeper arm this entry in a window starting at `lower`? Idle, or its arm has expired. */
export function mayArm(config: Pick<GuardConfig, "armDelay" | "auctionLen">, s: WatchState, lower: number): boolean {
  return s.armedAt === 0n || lower > armExpiry(config, s.armedAt);
}

/**
 * Shorten a keeper window so an evacuation lands before the arm expires.
 * Returns null when no usable window is left.
 */
export function windowBeforeExpiry(
  config: GuardConfig,
  s: WatchState,
  win: KeeperWindow,
): KeeperWindow | null {
  const last = Math.floor(armExpiry(config, s.armedAt) / 1000) * 1000;
  const validUntil = Math.min(win.validUntil, last);
  return validUntil > win.validFrom ? { validFrom: win.validFrom, validUntil } : null;
}

/** The protocol fee on a swap that owes `owed` of the haven coin (the guard's `protocol_fee`). */
export function protocolFee(config: Partial<Pick<GuardConfig, "feeBps">>, owed: bigint): bigint {
    // The incident replay models the owner's side only, with no fee set.
  // Rounded up, as the guard does: splitting a swap cannot dodge the fee.
  return ceilDiv(owed * BigInt(config.feeBps ?? 0), BPS);
}

/** The price the guard pays a haven at: its lower source, capped at $1 (see `haven_price` on chain). */
export function havenPrice(low: Rational): Rational {
  return lte(low, { num: 1n, den: 1n }) ? low : { num: 1n, den: 1n };
}

/** The lowest floor an owner may set, in bps of the line (the guard's `min_floor_bps`). */
export const MIN_FLOOR_BPS = 1_000;

/** The lowest price at which the guard sells a watched coin: `floorBps` of its line. */
export function priceFloor(config: Partial<Pick<GuardConfig, "floorBps">>, w: PricedAsset): Rational {
  return { num: w.threshold.num * BigInt(config.floorBps ?? 0), den: w.threshold.den * BPS };
}

/** Whether both sources price a watched coin at or above the owner's floor. */
export function aboveFloor(config: Partial<Pick<GuardConfig, "floorBps">>, w: PricedAsset, q: Quorum): boolean {
  return lte(priceFloor(config, w), q.low);
}

/** Where the protocol fee is paid: an address with no stake part for `feeTo`. */
export function feeAddressOf(config: GuardConfig, networkId: number): string {
  const c = config.feeTo;
  return serializeAddressObj(c.kind === "key" ? pubKeyAddress(c.hash) : scriptAddressObj(c.hash), networkId);
}

/** What an evacuation in the window `[lower, upper]` may take and must pay. */
export type EvacuationQuote = {
  /** Impaired coin taken from the wallet. */
  take: bigint;
  /** Haven coin owed to the harbor. */
  owed: bigint;
  /** Haven coin owed to the protocol, on top of `owed` (paid by the keeper). */
  fee: bigint;
  discountBps: number;
  next: WatchState;
};

export function quoteEvacuation(
  config: GuardConfig,
  state: WatchState,
  balance: bigint,
  watched: Quorum,
  haven: Quorum,
  watchIx: number,
  havenIx: number,
  lower: number,
  upper: number,
  want?: bigint,
): EvacuationQuote {
  const w = config.watched[watchIx];
  const h = config.havens[havenIx];
  const L = BigInt(lower);
  const newWindow = L >= state.windowStart + BigInt(config.fillWindow);
  // A new window opens at `upper`, the latest time this transaction could
  // land, so two windows' worth never leave within one `fill_window`.
  const start = newWindow ? BigInt(upper) : state.windowStart;
  const base = newWindow ? balance : state.windowBase;
  const already = newWindow ? 0n : state.filled;
  const room = (base * BigInt(config.fillBps)) / BPS - already;
    let take = room < balance ? room : balance;
  if (want !== undefined && want < take) take = want;
  const discount = discountBps(
    lower - Number(state.armedAt + BigInt(config.armDelay)),
    config.auctionLen,
    config.discountMinBps,
    config.discountMaxBps,
  );
  const owed = take > 0n ? requiredPayout(take, watched.high, w.scale, havenPrice(haven.low), h.scale, discount) : 0n;
  return {
    take,
    owed,
    fee: protocolFee(config, owed),
    discountBps: discount,
    next: { armedAt: state.armedAt, windowStart: start, windowBase: base, filled: already + take },
  };
}

/**
 * Swap up to the window's allowance of an impaired coin out of the wallet,
 * paying the harbor in a healthy haven coin, priced against the guard. The
 * keeper keeps the impaired coin and pays the haven coin.
 */
export async function evacuate(
  k: KeeperInput & {
    harborAddress: string;
    /** Take at most this much of the impaired coin. */
    want?: bigint;
    /** Pay this much haven coin instead of the quoted amount (testing: the guard rejects less). */
    payout?: bigint;
    /** Pay this much protocol fee instead of the quoted one (testing: the guard rejects less). */
    fee?: bigint;
    /** Skip the off-chain reading checks, so the guard itself decides (testing). */
    unchecked?: boolean;
  },
  watchIx: number,
  havenIx: number,
): Promise<{ built: BuiltTx; quote: EvacuationQuote }> {
  const ctx = await keeperContext(k);
  const { w, settingsUtxo, obs, signer } = ctx;
  const cfg = k.spec.config;
  const watchedAsset = cfg.watched[watchIx];
  const havenAsset = cfg.havens[havenIx];
  const armWin = windowBeforeExpiry(cfg, w.state[watchIx], ctx.win);
  if (!armWin) throw new Error("the arm has expired: arm the coin again");
  if (!k.unchecked && !readingsAfterArm(watchedAsset, obs, w.state[watchIx])) {
    throw new Error("the coin's readings are from before the arm: wait for a newer reading");
  }
  const win = k.unchecked ? armWin : swapWindow(cfg, watchedAsset, obs, armWin, havenAsset);
  if (!win) throw new Error("the readings are older than one fill window: wait for newer readings");
  const watchedQuorum = k.unchecked
    ? assetQuorum(cfg, watchedAsset, obs, win.validUntil)
    : swapQuorum(cfg, watchedAsset, obs, w.state[watchIx], win.validUntil);
  if (!k.unchecked && !aboveFloor(cfg, watchedAsset, watchedQuorum)) {
    throw new Error("a source prices the coin below the owner's floor: Coral stops selling and the owner decides");
  }
  const quote = quoteEvacuation(
    cfg,
    w.state[watchIx],
    w.balance(watchedAsset.asset),
    watchedQuorum,
    k.unchecked ? assetQuorum(cfg, havenAsset, obs, win.validUntil) : havenQuorum(cfg, havenAsset, obs, win.validUntil),
    watchIx,
    havenIx,
    win.validFrom,
    win.validUntil,
    k.want,
  );
  if (quote.take <= 0n) throw new Error("nothing may be evacuated in this window yet");
  const continuation = addAssets(w.utxo.output.amount, [
    { unit: unitOf(watchedAsset.asset), quantity: (-quote.take).toString() },
  ]);
  const next = replaceAt(w.state, watchIx, quote.next);
  const p = spendParams(k.spec, w, settingsUtxo, obs, win, next, continuation, signer);
  const parts = evacuateParts({
    ...p,
    watchIx,
    havenIx,
    harborAddress: k.harborAddress,
    payout: { unit: unitOf(havenAsset.asset), quantity: (k.payout ?? quote.owed).toString() },
    fee: { address: feeAddressOf(cfg, k.ctx.networkId), quantity: (k.fee ?? quote.fee).toString() },
  });
  return { built: await builder(k.ctx).build(parts, { payer: k.keeper }), quote };
}

/** The owner pays out of the wallet freely (the guard's `OwnerAction`). */
export async function ownerWithdraw(
  ctx: CoralContext,
  owner: TxWallet,
  spec: GuardedWalletSpec,
  p: {
    payoutAddress: string;
    payout: Asset[];
    validFrom: number;
    validUntil: number;
    resetState?: boolean;
    /** Tests only: name another key as the signer, to check the guard refuses it. */
    signerKeyHash?: string;
  },
): Promise<BuiltTx> {
  const refs = requireRefs(spec);
  const s = guardedWalletScripts(spec);
  const [w, settingsUtxo] = await Promise.all([fetchWallet(ctx, spec), fetchSettingsUtxo(ctx, spec)]);
  const continuation = addAssets(
    w.utxo.output.amount,
    p.payout.map((a) => ({ unit: a.unit, quantity: (-BigInt(a.quantity)).toString() })),
  );
  const parts = ownerSpendParts({
    walletScript: refSource(refs.wallet, s.walletHash),
    guardScript: refSource(refs.guard, s.guardHash),
    walletUtxo: w.utxo,
    settingsUtxo,
    walletDatum: walletDatum(s.guardHash, w.state, s.depositorHash),
    guardHash: s.guardHash,
    nextState: p.resetState ? w.state.map(() => IDLE) : w.state,
    continuation,
    ownerKeyHash: p.signerKeyHash ?? spec.ownerKeyHash,
    payoutAddress: p.payoutAddress,
    payout: p.payout,
    validFrom: p.validFrom,
    validUntil: p.validUntil,
  });
  return builder(ctx).build(parts, { payer: owner });
}

/**
 * Tests only: the wallet admin (the owner) rewrites the wallet's permissions
 * to drop the guard from a live wallet, unregistering its stake credential.
 * The guard's `publish` refuses this unless the wallet NFT burns in the same
 * transaction; without that rule, the published open-keeper key would be left
 * as a member with nothing watching it.
 */
export async function dropGuardFromLiveWallet(ctx: CoralContext, owner: TxWallet, spec: GuardedWalletSpec): Promise<BuiltTx> {
  const s = guardedWalletScripts(spec);
  const w = await fetchWallet(ctx, spec);
  const parts = walletUpdatePermissionsParts({
    script: s.wallet,
    walletUtxo: w.utxo,
    newDatum: { spenders: [], depositors: [{ scriptHash: s.depositorHash, data: STATELESS }] },
    admin: { kind: "key", hash: spec.ownerKeyHash },
    deregisterScripts: [s.guard],
  });
  return builder(ctx).build(parts, { payer: owner });
}

// ------------------------------------------------------------ persistence

/** JSON with bigints (configs and specs hold them). */
export const toJson = (v: unknown) =>
  JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? { $bigint: x.toString() } : x), 2);

export const fromJson = <T>(s: string): T =>
  JSON.parse(s, (_k, x) => (x && typeof x === "object" && typeof x.$bigint === "string" ? BigInt(x.$bigint) : x));

export type { PlutusScript };
