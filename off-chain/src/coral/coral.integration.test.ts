import { existsSync } from "node:fs";

import { config as loadDotenv } from "dotenv";
import { type BuiltTx, deserializeAddress, deserializeDatum, MeshWallet, pubKeyAddress, serializeAddressObj, YaciProvider } from "@meshsdk/core";
import { describe, expect, it } from "vitest";

import { hasBundledBlueprint } from "../blueprint.js";
import { chainTime, resolveNetwork, waitForTx, waitUntil } from "../chain.js";
import {
  arm,
  CALM_MARKET,
  type CoralContext,
  DEMO_SCALE,
  type DemoDeployment,
  demoCoin,
  demoPricedAsset,
  addDemoStables,
  DEMO_FEEDS,
  deployDemo,
  deployedCoins,
  depositToWallet,
  disarm,
  dropGuardFromLiveWallet,
  evacuate,
  fetchDemoFeeds,
  fetchWallet,
  findReferenceScripts,
  type GuardedWalletSpec,
  guardedWalletScripts,
  type Market,
  mintGuardedWallet,
  OPEN_KEEPER,
  openKeeperSigner,
  ownerWithdraw,
  publishGuardScript,
  r,
  sendCoins,
  setupGuardedWallet,
  updateDemoFeeds,
  vaultAddressFor,
} from "./client.js";
import type { GuardConfig } from "./data.js";

// Coral end to end on a local Yaci devnet: deploy the demo coins and feeds,
// create a guarded wallet, depeg a coin, arm, evacuate (rate limited and
// priced by the guard), recover, disarm, and withdraw as the owner, with the
// guard's refusals checked along the way. Gated like the template's test: it
// runs only when a devnet is up (INDEXER_URL) and the blueprint is built.

for (const path of ["../.env", ".env.local", ".env"]) {
  if (existsSync(path)) loadDotenv({ path, override: false });
}

const indexerUrl = (process.env.INDEXER_URL ?? "").trim();
const adminUrl = (process.env.YACI_ADMIN_URL ?? "http://localhost:10000").trim();
const canRun = indexerUrl !== "" && hasBundledBlueprint();

// Under CARDANO_INIT_REQUIRE_DEVNET (the end-to-end smoke test), a live devnet
// without a blueprint is a failure, not a skip.
if ((process.env.CARDANO_INIT_REQUIRE_DEVNET ?? "").trim() !== "" && indexerUrl !== "" && !hasBundledBlueprint()) {
  describe("Coral on a Yaci devnet", () => {
    it("needs the on-chain blueprint", () => {
      throw new Error("Devnet is live but no bundled blueprint: build the on-chain component first.");
    });
  });
}

const wait = (ms: number) => new Promise((res) => setTimeout(res, ms));

async function poll<T>(fn: () => Promise<T>, ok: (v: T) => boolean, tries = 90, ms = 1000): Promise<T> {
  let last!: T;
  for (let i = 0; i < tries; i++) {
    try {
      last = await fn();
      if (ok(last)) return last;
    } catch {
      // not there yet
    }
    await wait(ms);
  }
  throw new Error("timed out waiting for the devnet");
}

const units = (n: number) => BigInt(n) * DEMO_SCALE;

/** Expect the guard (script evaluation) to refuse: not any other build error. */
async function refused(p: Promise<unknown>, why: string, purpose: RegExp = /withdrawal/) {
  const err = await p.then(
    () => new Error(`expected a refusal: ${why}`),
    (e: unknown) => e as Error,
  );
  const msg = String((err as Error)?.message ?? err);
  if (process.env.CORAL_E2E_VERBOSE) console.log(`refused (${why}):`, msg.slice(0, 300));
  // Coral's scripts run as withdrawals (the guard on spends, the deposit
  // allow-list on deposits), and the guard's publish handler on its stake
  // certificate: one of them is the script that refuses.
  expect(msg, why).toMatch(/script evaluation failed/);
  expect(msg, why).toMatch(purpose);
  expect(msg, why).not.toMatch(/expected a refusal/);
}

(canRun ? describe : describe.skip)("Coral on a Yaci devnet", () => {
  it("arms, evacuates within its limits, disarms, and lets the owner out", async () => {
    const provider = new YaciProvider(indexerUrl, adminUrl);
    // Progress lines, so a stall on a slow devnet shows where it stopped.
    const t0 = Date.now();
    const step = (what: string) => console.log(`[e2e +${Math.round((Date.now() - t0) / 1000)}s] ${what}`);

    async function newWallet(topups: string[]) {
      const brewed = MeshWallet.brew();
      const words = Array.isArray(brewed) ? brewed : String(brewed).split(" ");
      const wallet = new MeshWallet({ networkId: 0, fetcher: provider, submitter: provider, key: { type: "mnemonic", words } });
      await wallet.init();
      const address = await wallet.getChangeAddress();
      // A fresh devnet's faucet can refuse for a few seconds after start.
      for (const ada of topups) await poll(() => provider.addressTopup(address, ada).then(() => true), (ok) => ok, 20, 3000);
      await poll(() => provider.fetchAddressUTxOs(address), (u) => u.length >= topups.length);
      return { wallet, address, keyHash: deserializeAddress(address).pubKeyHash, words };
    }

    const operator = await newWallet(["10", "5000"]);
    const owner = await newWallet(["10", "20", "5000"]);
    const keeper = await newWallet(["10", "5000"]);

    const network = await resolveNetwork({ kind: "yaci", url: indexerUrl, adminUrl }, provider);
    const ctx: CoralContext = { provider, network, networkId: 0 };

    const submit = async (built: BuiltTx, signers: Parameters<BuiltTx["sign"]>[0] = undefined) => {
      await built.sign(signers);
      await built.submit();
      await waitForTx(provider, built.txHash, 120_000);
      return built.txHash;
    };

    // The open-keeper constant is the key it claims to be.
    const okw = new MeshWallet({ networkId: 0, key: { type: "cli", payment: `5820${OPEN_KEEPER.signingKey}` } });
    await okw.init();
    expect(deserializeAddress(await okw.getChangeAddress()).pubKeyHash).toBe(OPEN_KEEPER.keyHash);

    // ---- demo environment: three coins, seven feeds
    step("demo environment: three coins, seven feeds");
    const now0 = await chainTime(provider);
    const demo = await deployDemo(ctx, operator.wallet, { market: CALM_MARKET, now: now0, supply: units(1_000_000) });
    await submit(demo.built);

    // ---- demo USDC and USDT, added later under a second feed policy
    step("demo USDC and USDT, with their own feeds");
    const added = await addDemoStables(ctx, operator.wallet, demo.deployment, {
      market: CALM_MARKET,
      now: await chainTime(provider),
      supply: units(1_000_000),
    });
    await submit(added.built);
    const d: DemoDeployment = added.deployment;
    expect(deployedCoins(d)).toEqual(["USDA", "DJED", "USDM", "USDC", "USDT"]);
    expect(Object.keys(await fetchDemoFeeds(ctx, d)).sort()).toEqual([...DEMO_FEEDS].sort());
    const USDA = demoCoin(d, "USDA");
    const DJED = demoCoin(d, "DJED");
    const USDM = demoCoin(d, "USDM");
    const unit = (a: { policy: string; name: string }) => a.policy + a.name;

    const publish = async (market: Market, at?: number) =>
      submit(await updateDemoFeeds(ctx, operator.wallet, d, { market, now: at ?? (await chainTime(provider)) }));

    await submit(
      await sendCoins(ctx, operator.wallet, owner.address, [
        { unit: "lovelace", quantity: "5000000" },
        { unit: unit(USDA), quantity: units(1_000).toString() },
        { unit: unit(DJED), quantity: units(500).toString() },
      ]),
    );
    await submit(
      await sendCoins(ctx, operator.wallet, keeper.address, [
        { unit: "lovelace", quantity: "5000000" },
        { unit: unit(USDM), quantity: units(10_000).toString() },
      ]),
    );

    // ---- the owner creates a guarded wallet
    step("the owner creates a guarded wallet");
    const config: GuardConfig = {
      owner: { kind: "key", hash: owner.keyHash },
      harbor: owner.address,
      watched: [demoPricedAsset(d, "USDA", r(97, 100)), demoPricedAsset(d, "DJED", r(97, 100))],
      havens: [demoPricedAsset(d, "USDM", r(99, 100))],
      armDelay: 10_000,
      maxValidity: 600_000,
      maxFeedAge: 600_000,
      toleranceBps: 100,
      fillBps: 5_000,
      fillWindow: 3_600_000,
      discountMinBps: 50,
      discountMaxBps: 300,
      auctionLen: 600_000,
      feeBps: 10,
      feeTo: { kind: "key", hash: operator.keyHash },
      floorBps: 5_000,
    };
    const setup = await setupGuardedWallet(ctx, owner.wallet, {
      config,
      vaultAddress: vaultAddressFor(d.operatorKeyHash, 0),
      applyDelay: 0,
    });
    const setupHash = await submit(setup.built);
    // The mint carries the guard inline; its reference script comes after.
    let spec: GuardedWalletSpec = { ...setup.spec, refs: await findReferenceScripts(ctx, setup.spec, [setupHash]) };
    expect(spec.refs?.guard).toBeUndefined();
    await submit(
      await mintGuardedWallet(ctx, owner.wallet, spec, [{ unit: unit(USDA), quantity: units(1_000).toString() }]),
    );
    const guardRefHash = await submit(await publishGuardScript(ctx, owner.wallet, spec));
    spec = { ...spec, refs: await findReferenceScripts(ctx, spec, [setupHash, guardRefHash]) };
    expect(spec.refs?.guard).toBeDefined();
    await submit(await depositToWallet(ctx, owner.wallet, spec, [{ unit: unit(DJED), quantity: units(500).toString() }]));

    // Only the watched coins may come in: a stranger's deposit of anything
    // else (here the haven coin) is refused by the deposit allow-list.
    await refused(
      depositToWallet(ctx, keeper.wallet, spec, [{ unit: unit(USDM), quantity: units(1).toString() }]),
      "deposit a coin Coral does not watch",
    );

    let w = await fetchWallet(ctx, spec);
    expect(w.state.map((s) => s.armedAt)).toEqual([0n, 0n]);
    expect(w.balance(USDA)).toBe(units(1_000));
    expect(w.balance(DJED)).toBe(units(500));

    const feeds = async () => Object.values(await fetchDemoFeeds(ctx, d));
    const keeperIn = async (span?: number) => ({
      ctx,
      keeper: keeper.wallet,
      spec,
      feedUtxos: await feeds(),
      now: await chainTime(provider),
      span,
    });
    const asKeeper = { signers: [keeper.wallet, openKeeperSigner()] };

    // ---- refusals while the market is calm
    step("refusals while the market is calm");
    await refused(arm(await keeperIn(), 0), "arm while calm");

    // ---- USDA depegs to $0.90 on both sources
    step("USDA depegs to $0.90 on both sources");
    await publish({ ...CALM_MARKET, USDA: r(90, 100) });
    // Arming a coin that is still healthy (DJED) is refused.
    await refused(arm(await keeperIn(), 1), "arm a healthy coin");
    await submit(await arm(await keeperIn(30_000), 0), asKeeper);
    w = await fetchWallet(ctx, spec);
    const armedAt = Number(w.state[0].armedAt);
    expect(armedAt).toBeGreaterThan(0);
    expect(w.state[1].armedAt).toBe(0n);

    // A healthy reading made before the arm cannot stop the clock: a griefer
    // holding an old reading above the line could otherwise reset the delay.
    await publish(CALM_MARKET, armedAt - 1_000);
    await expect(disarm(await keeperIn(), 0)).rejects.toThrow(/after the arm/);
    await refused(disarm(await keeperIn(), 0, { unchecked: true }), "disarm on readings made before the arm");
    // Back to the depeg readings, made before the arm as at arming.
    await publish({ ...CALM_MARKET, USDA: r(90, 100) }, armedAt - 1_000);

    // Before the arm delay has passed, evacuating is refused.
    const unchecked = { harborAddress: owner.address, unchecked: true };
    await refused(evacuate({ ...(await keeperIn()), ...unchecked }, 0, 0), "evacuate before the arm delay");

    await waitUntil(provider, armedAt + config.armDelay + 1_000, 120_000);
    // The readings that armed cannot also sell: a swap needs newer ones.
    await expect(evacuate({ ...(await keeperIn()), harborAddress: owner.address }, 0, 0)).rejects.toThrow(
      /from before the arm/,
    );
    await refused(evacuate({ ...(await keeperIn()), ...unchecked }, 0, 0), "evacuate on the readings that armed");
    // Below the owner's floor (half the $0.97 line) Coral stops selling.
    await publish({ ...CALM_MARKET, USDA: r(40, 100) });
    await expect(evacuate({ ...(await keeperIn()), harborAddress: owner.address }, 0, 0)).rejects.toThrow(
      /below the owner's floor/,
    );
    await refused(evacuate({ ...(await keeperIn()), ...unchecked }, 0, 0), "sell below the owner's floor");
    // A reading made after the arm, above the floor.
    await publish({ ...CALM_MARKET, USDA: r(90, 100) });

    // Underpaying the harbor is refused.
    // One snapshot for both, so the discount (which rises with time) is the same.
    const at = await keeperIn();
    const probe = await evacuate({ ...at, harborAddress: owner.address }, 0, 0);
    await refused(evacuate({ ...at, harborAddress: owner.address, payout: probe.quote.owed - 1n }, 0, 0), "underpay the harbor");
    // Skipping the protocol fee is refused.
    await refused(evacuate({ ...(await keeperIn()), harborAddress: owner.address, fee: 0n }, 0, 0), "skip the protocol fee");
    // Paying the wrong harbor is refused.
    await refused(evacuate({ ...(await keeperIn()), harborAddress: keeper.address }, 0, 0), "pay the wrong harbor");
    // Paying the owner's key under the keeper's stake key is refused: the harbor
    // is matched in full, so a keeper cannot take the payout's staking rights.
    const restaked = serializeAddressObj(
      pubKeyAddress(deserializeAddress(owner.address).pubKeyHash, deserializeAddress(keeper.address).stakeCredentialHash),
      0,
    );
    await refused(evacuate({ ...(await keeperIn()), harborAddress: restaked }, 0, 0), "pay the owner's key under another stake key");

    // ---- the evacuation: half the USDA (the window's allowance) for USDM
    step("the evacuation: half the USDA (the window's allowance) for USDM");
    const ownerUsdmBefore = await balanceOf(owner.address, unit(USDM));
    const ev = await evacuate({ ...(await keeperIn()), harborAddress: owner.address }, 0, 0);
    expect(ev.quote.take).toBe(units(500));
    // $450 of USDA at $0.90, paid in USDM at $1.00, less a 0.5-3% discount.
    expect(ev.quote.owed).toBeGreaterThanOrEqual((units(450) * 9_700n) / 10_000n);
    expect(ev.quote.owed).toBeLessThanOrEqual((units(450) * 9_950n) / 10_000n);
    const evHash = await submit(ev.built, asKeeper);

    w = await fetchWallet(ctx, spec);
    expect(w.balance(USDA)).toBe(units(500));
    expect(w.state[0].filled).toBe(units(500));
    expect(w.state[0].windowBase).toBe(units(1_000));
    const ownerUsdmAfter = await poll(
      () => balanceOf(owner.address, unit(USDM)),
      (b) => b > ownerUsdmBefore,
    );
    expect(ownerUsdmAfter - ownerUsdmBefore).toBe(ev.quote.owed);
    // The keeper paid the protocol fee on top: 0.1% of the payout (rounded up), to the operator.
    expect(ev.quote.fee).toBe((ev.quote.owed + 999n) / 1_000n);
    const feeOut = (await provider.fetchUTxOs(evHash)).find(
      (u) => deserializeAddress(u.output.address).pubKeyHash === operator.keyHash,
    );
    expect(feeOut?.output.amount.find((a) => a.unit === unit(USDM))?.quantity).toBe(ev.quote.fee.toString());
    // The harbor payout is tagged with the wallet input it settles.
    const harborOut = (await provider.fetchUTxOs(evHash)).find((u) => u.output.address === owner.address);
    expect(harborOut?.output.plutusData).toBeDefined();
    expect(deserializeDatum(harborOut!.output.plutusData!).fields?.[0]?.bytes).toBeDefined();

    // The window's allowance is used up.
    await expect(evacuate({ ...(await keeperIn()), harborAddress: owner.address }, 0, 0)).rejects.toThrow(
      /nothing may be evacuated/,
    );

    // ---- USDA recovers: disarm
    step("USDA recovers: disarm");
    await publish(CALM_MARKET);
    await submit(await disarm(await keeperIn(), 0), asKeeper);
    w = await fetchWallet(ctx, spec);
    expect(w.state[0].armedAt).toBe(0n);

    // ---- the owner, as the wallet's admin, cannot drop the guard while the
    // wallet lives: unregistering the guard runs its publish handler, which
    // refuses unless the wallet NFT burns.
    step("the admin cannot drop the guard from a live wallet");
    await refused(dropGuardFromLiveWallet(ctx, owner.wallet, spec), "drop the guard from a live wallet", /certificate/);

    // ---- the published open-keeper key is a wallet member, so it passes the
    // wallet's signature check; the guard still refuses an owner's withdrawal
    // in its name.
    step("the open-keeper key cannot withdraw as the owner");
    const t = await chainTime(provider);
    await refused(
      ownerWithdraw(ctx, keeper.wallet, spec, {
        payoutAddress: keeper.address,
        payout: [
          { unit: "lovelace", quantity: "2000000" },
          { unit: unit(DJED), quantity: units(200).toString() },
        ],
        validFrom: t,
        validUntil: t + 300_000,
        signerKeyHash: OPEN_KEEPER.keyHash,
      }),
      "withdraw with the open-keeper key alone",
    );

    // ---- the owner takes DJED out freely
    step("the owner takes DJED out freely");
    await submit(
      await ownerWithdraw(ctx, owner.wallet, spec, {
        payoutAddress: owner.address,
        payout: [
          { unit: "lovelace", quantity: "2000000" },
          { unit: unit(DJED), quantity: units(200).toString() },
        ],
        validFrom: t,
        validUntil: t + 300_000,
      }),
    );
    w = await fetchWallet(ctx, spec);
    expect(w.balance(DJED)).toBe(units(300));
    expect(guardedWalletScripts(spec).walletAddress).toBe(w.utxo.output.address);

    async function balanceOf(address: string, u: string) {
      const utxos = await provider.fetchAddressUTxOs(address);
      return utxos.reduce(
        (n, x) => n + BigInt(x.output.amount.find((a) => a.unit === u)?.quantity ?? "0"),
        0n,
      );
    }
  }, 900_000);
});
