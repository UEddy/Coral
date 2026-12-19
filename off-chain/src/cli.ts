// Coral command line. Network and keys come from the environment (see
// .env.example and src/node.ts); what was deployed is kept in
// deployments/<network>.json.
//
//   status                         wallet, deployment, prices and guard state
//   oracles                        read the real Charli3 and Orcfax outputs on preprod, with the guard's verdict
//   addresses [network]            deployed script hashes, policy IDs and addresses (Markdown)
//   stables [mainnet|preprod]      the vetted stablecoins an owner may guard, and each coin's checks
//   demo-deploy                    mint the test coins and create the demo feeds (operator)
//   demo-add-stables               add demo USDC and USDT and their two feeds each (operator, once)
//   market <usda> <djed> <usdm> [ada] [usdc] [usdt]   publish USD prices to the demo feeds this key holds (each feed key)
//   feeds-split <address> [usda djed usdm]   move the Orcfax-style feeds to a second key (operator)
//   fund <address> [usda djed usdm ada]       send demo coins (0 by default) and ADA (10 by default) (operator)
//   wallet-create <usda> <djed>    create a guarded wallet and deposit (owner)
//   keeper [--loop]                run the keeper once, or once per 20 s
//   withdraw <USDA|DJED|USDM|USDC|USDT> <amount>  owner withdrawal

import type { BuiltTx } from "@meshsdk/core";
import { deserializeAddress, serializeRewardAddress } from "@meshsdk/core";

import { hasBundledBlueprint } from "./blueprint.js";
import { chainTime, waitForTx } from "./chain.js";
import {
  evacuationFeedAge,
  CALM_MARKET,
  DEMO_COINS,
  DEMO_SCALE,
  type DemoCoin,
  demoCoin,
  demoCoinIds,
  demoPricedAsset,
  addDemoStables,
  deployDemo,
  deployedCoins,
  fetchDemoFeeds,
  splitDemoFeeds,
  fetchWallet,
  deployedHashes,
  deploymentDrift,
  findReferenceScripts,
  type GuardedWalletSpec,
  demoScripts,
  guardedWalletScripts,
  type Market,
  mintGuardedWallet,
  openKeeperSigner,
  ownerWithdraw,
  publishGuardScript,
  r,
  sendCoins,
  setupGuardedWallet,
  updateDemoFeeds,
  vaultAddressFor,
  assetQuorum,
  observe,
  keeperWindow,
} from "./coral/client.js";
import type { GuardConfig, Rational } from "./coral/data.js";
import { act, decide } from "./coral/keeper.js";
import { demoGuardConfig } from "./coral/client.js";
import { toNumber } from "./coral/pricing.js";
import { armVerdict, readPreprodOracles } from "./coral/oracles.js";
import {
  LISTING_RULES,
  MAINNET_STABLES,
  havenChoices,
  preprodDemoStables,
  vetAll,
  walletCoinProblems,
  type StableList,
} from "./coral/stables.js";
import { connect, loadDeployment, loadEnv, saveDeployment, topupOnDevnet } from "./node.js";

const [, , command = "status", ...args] = process.argv;

/** "0.985" → 985/1000 */
function price(s: string | undefined): Rational {
  if (!s || !/^\d+(\.\d+)?$/.test(s)) throw new Error(`not a price: ${s}`);
  const [i, f = ""] = s.split(".");
  return r(BigInt(i + f), 10n ** BigInt(f.length));
}

/** "1000.5" → base units (6 decimals) */
function amount(s: string | undefined): bigint {
  const p = price(s);
  return (p.num * DEMO_SCALE) / p.den;
}

const fmt = (q: bigint) => (Number(q) / Number(DEMO_SCALE)).toLocaleString("en-US", { maximumFractionDigits: 6 });

/** Providers and Mesh sometimes reject with plain objects; show something useful. */
function describeError(e: unknown): string {
  if (e instanceof Error) {
    // The ledger's own reason, when the provider passed it on.
    const cause = (e as { cause?: unknown }).cause;
    return cause === undefined ? e.message : `${e.message} (${describeError(cause)})`;
  }
  if (typeof e === "string") return e;
  try {
    return JSON.stringify(e, (_k, v) => (typeof v === "bigint" ? v.toString() : v));
  } catch {
    return String(e);
  }
}

/** The deployed scripts as a Markdown table, read from deployments/<network>.json alone. */
function printAddresses(network: string) {
  const dep = loadDeployment(network as Parameters<typeof loadDeployment>[0]);
  if (!dep.demo) {
    console.log(`Nothing deployed on ${network} yet (no deployments/${network}.json).`);
    return;
  }
  const d = demoScripts(dep.demo);
  const rows: [string, string, string][] = [
    ["`mock_stable`: demo USDA, DJED, USDM (policy; its address holds the reference scripts)", d.coinPolicy, dep.demo.feedAddress ? vaultAddressFor(dep.demo.operatorKeyHash, dep.demo.networkId) : ""],
    ["`coral_feed`: demo price feed NFTs (policy; the Charli3-style feeds sit at the operator's enterprise address)", d.feedPolicy, dep.demo.feedAddress],
    ...(dep.demo.feedAddressB ? [["Second feed key: holds the Orcfax-style feeds (enterprise address)", deserializeAddress(dep.demo.feedAddressB).pubKeyHash, dep.demo.feedAddressB] as [string, string, string]] : []),
  ];
  if (dep.wallet) {
    const s = guardedWalletScripts(dep.wallet);
    rows.unshift(
      ["`coral_guard`: withdraw-0 spender (script hash, reward address)", s.guardHash, serializeRewardAddress(s.guardHash, true, dep.wallet.networkId)],
      ["Smart wallet (contracts-library): script hash and wallet NFT policy", s.walletHash, s.walletAddress],
      ["Members Settings (contracts-library): policy", s.settingsPolicy, s.settingsAddress],
      ["Deposit allow-list (contracts-library `asset_deposit_allow_list`): depositor (script hash, reward address)", s.depositorHash, serializeRewardAddress(s.depositorHash, true, dep.wallet.networkId)],
    );
  }
  const drift = dep.wallet ? deploymentDrift(dep.wallet) : [];
  if (drift.length) {
    console.log(`Warning: this build differs from the deployment (${drift.join("; ")}). Run \`just build\`, or check out the commit the deployment came from.\n`);
  }
  console.log("| Script | Hash / policy ID | Address |\n|---|---|---|");
  for (const [name, hash, address] of rows) console.log(`| ${name} | \`${hash}\` | ${address ? `\`${address}\`` : ""} |`);
  if (dep.wallet?.refs) {
    console.log("\nReference scripts:", JSON.stringify(dep.wallet.refs));
  }
}

/** The preprod list, built from the demo coins on record. */
function demoStables(d: Parameters<typeof demoCoin>[0]): StableList {
  return preprodDemoStables(demoCoinIds(d));
}

/** The vetted list and each coin's checks, from the list and deployments/<network>.json alone. */
function printStables(network: string) {
  let list: StableList;
  if (network === "mainnet") list = MAINNET_STABLES;
  else {
    const dep = loadDeployment(network as Parameters<typeof loadDeployment>[0]);
    if (!dep.demo) {
      console.log(`No demo coins on ${network} (no deployments/${network}.json).`);
      return;
    }
    list = demoStables(dep.demo);
  }
  const usd = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
  console.log(`Stablecoins Coral lists on ${list.network}, checked ${list.asOf}.`);
  console.log(
    "A coin passes when two providers the guard can read publish a live price for it and its issuer is active" +
      (list.poolsChecked ? `, and its deepest pool holds at least ${usd(LISTING_RULES.minPoolUsd)}.` : "."),
  );
  const vs = vetAll(list);
  for (const v of vs) {
    const c = v.coin;
    console.log(`\n${v.ok ? "✓" : "✗"} ${c.symbol} · ${c.issuer} · ${c.kind} · ${c.asset.policy}.${c.asset.name}`);
    for (const k of v.checks) console.log(`    ${k.pass ? "✓" : "✗"} ${k.rule}: ${k.detail}`);
    if (v.ok) console.log(`    havens: ${havenChoices(c, list).map((h) => h.symbol).join(", ") || "none on the list"}`);
  }
  console.log(`\n${vs.filter((v) => v.ok).length} of ${vs.length} pass. Sources: ${list.sources.join("; ")}.`);
}

async function main() {
  if (command === "addresses") return printAddresses(args[0] ?? "preprod");
  if (command === "stables") return printStables(args[0] ?? "mainnet");
  console.log(`Coral · blueprint ${hasBundledBlueprint() ? "bundled" : "MISSING (run `just build`)"}`);
  const loaded = loadEnv();
  if (!loaded.ok) {
    console.log(`Missing configuration: ${loaded.missing.join(", ")}. See off-chain/.env.example.`);
    process.exitCode = command === "status" ? 0 : 1;
    return;
  }
  const { env } = loaded;
  const { ctx, wallet, provider } = await connect(env);
  const address = await wallet.getChangeAddress();
  const keyHash = deserializeAddress(address).pubKeyHash;
  const dep = loadDeployment(env.network);
  console.log(`Network ${env.network} via ${env.provider.kind} · wallet ${address}`);

  const submit = async (built: BuiltTx, label: string, extraSigners = false) => {
    await built.sign(extraSigners ? { signers: [wallet, openKeeperSigner()] } : undefined);
    await built.submit();
    console.log(`${label}: ${built.txHash} (waiting for confirmation)`);
    await waitForTx(provider, built.txHash);
    return built.txHash;
  };
  const needDemo = () => {
    if (!dep.demo) throw new Error("no demo deployment on this network: run `demo-deploy` first");
    return dep.demo;
  };
  const needWallet = () => {
    if (!dep.wallet) throw new Error("no guarded wallet on this network: run `wallet-create` first");
    const drift = deploymentDrift(dep.wallet);
    if (drift.length) throw new Error(`this build differs from the deployed wallet (${drift.join("; ")}): run \`just build\``);
    return dep.wallet;
  };

  switch (command) {
    case "oracles": {
      // The real Charli3 and Orcfax outputs on preprod, read the way the guard
      // reads a feed, with whether the guard would arm on them.
      const now = await chainTime(provider);
      const maxAge = dep.wallet ? evacuationFeedAge(dep.wallet.config) : 600_000;
      const report = await readPreprodOracles((a) => provider.fetchAddressUTxOs(a));
      for (const r of report.readings) {
        console.log(
          `  ${r.source} ${r.feed}: $${toNumber(r.reading.price).toFixed(6)} · ${new Date(r.reading.created).toISOString()} · ` +
            `${armVerdict(r.reading, now, maxAge)} · ${r.utxo}`,
        );
      }
      if (report.orcfaxFsPolicy) console.log(`  Orcfax fact-statement policy (from the pointer): ${report.orcfaxFsPolicy}`);
      for (const n of report.notes) console.log(`  ${n}`);
      return;
    }

    case "status": {
      const utxos = await provider.fetchAddressUTxOs(address);
      const lovelace = utxos.reduce((n, u) => n + BigInt(u.output.amount.find((a) => a.unit === "lovelace")?.quantity ?? 0), 0n);
      console.log(`Key hash ${keyHash} · ${fmt(lovelace)} ADA in ${utxos.length} UTxOs`);
      if (dep.demo) {
        const feeds = Object.values(await fetchDemoFeeds(ctx, dep.demo));
        const cfg = dep.wallet?.config ?? demoGuardConfig(dep.demo, keyHash, address);
        const obs = observe(cfg, feeds);
        const now = await chainTime(provider);
        for (const a of [...cfg.watched, ...cfg.havens]) {
          const q = assetQuorum(cfg, a, obs, now);
          const name = DEMO_COINS.find((c) => demoCoin(dep.demo!, c).name === a.asset.name);
          console.log(
            `  ${name}: $${toNumber(q.low).toFixed(4)}–$${toNumber(q.high).toFixed(4)} · line $${toNumber(a.threshold)} · ` +
              `${q.fresh ? "fresh" : "STALE"} · ${q.agree ? "sources agree" : "SOURCES DISAGREE"}`,
          );
        }
        try {
          keeperWindow(cfg, obs, now);
        } catch (e) {
          console.log(`  ${(e as Error).message}`);
        }
      }
      if (dep.wallet) {
        const s = guardedWalletScripts(dep.wallet);
        const w = await fetchWallet(ctx, dep.wallet);
        console.log(`Guarded wallet ${s.walletAddress}\n  guard ${s.guardHash}`);
        dep.wallet.config.watched.forEach((a, i) => {
          const st = w.state[i];
          console.log(
            `  watch #${i}: balance ${fmt(w.balance(a.asset))} · ${st.armedAt > 0n ? `ARMED at ${new Date(Number(st.armedAt)).toISOString()}` : "idle"}` +
              (st.filled > 0n ? ` · evacuated ${fmt(st.filled)} of ${fmt(st.windowBase)} this window` : ""),
          );
        });
        dep.wallet.config.havens.forEach((a) => console.log(`  haven: balance ${fmt(w.balance(a.asset))}`));
      }
      return;
    }

    case "demo-deploy": {
      if (dep.demo) throw new Error(`already deployed on ${env.network} (deployments/${env.network}.json)`);
      if (await topupOnDevnet(provider, address, "10000")) await new Promise((res) => setTimeout(res, 3000));
      const { deployment, built } = await deployDemo(ctx, wallet, {
        market: CALM_MARKET,
        now: await chainTime(provider),
        supply: 1_000_000_000n * DEMO_SCALE,
      });
      await submit(built, "demo-deploy");
      saveDeployment(env.network, { ...dep, demo: deployment });
      console.log(`Saved deployments/${env.network}.json`);
      return;
    }

    case "demo-add-stables": {
      const d = needDemo();
      const { deployment, built } = await addDemoStables(ctx, wallet, d, {
        market: CALM_MARKET,
        now: await chainTime(provider),
        supply: 1_000_000_000n * DEMO_SCALE,
      });
      await submit(built, "demo-add-stables");
      saveDeployment(env.network, { ...dep, demo: deployment });
      console.log(`Demo USDC and USDT added; saved deployments/${env.network}.json`);
      return;
    }

    case "market": {
      const d = needDemo();
      const market: Market = {
        USDA: price(args[0]),
        DJED: price(args[1]),
        USDM: price(args[2]),
        ADA: args[3] ? price(args[3]) : CALM_MARKET.ADA,
        USDC: args[4] ? price(args[4]) : CALM_MARKET.USDC,
        USDT: args[5] ? price(args[5]) : CALM_MARKET.USDT,
      };
      await submit(await updateDemoFeeds(ctx, wallet, d, { market, now: await chainTime(provider) }), "market");
      return;
    }

    case "feeds-split": {
      const d = needDemo();
      const [to, ...ps] = args;
      if (!to) throw new Error("usage: feeds-split <second key's address> [usda djed usdm, 1 by default]");
      const market: Market = { ...CALM_MARKET, USDA: price(ps[0] ?? "1"), DJED: price(ps[1] ?? "1"), USDM: price(ps[2] ?? "1") };
      const { deployment, built } = await splitDemoFeeds(ctx, wallet, d, deserializeAddress(to).pubKeyHash, {
        market,
        now: await chainTime(provider),
      });
      await submit(built, "feeds-split");
      saveDeployment(env.network, { ...dep, demo: deployment });
      console.log(`Orcfax-style feeds now at ${deployment.feedAddressB}; saved deployments/${env.network}.json`);
      return;
    }

    case "fund": {
      const d = needDemo();
      const [to, ...qs] = args;
      if (!to) throw new Error("usage: fund <address> [usda djed usdm, 0 by default] [ada, 10 by default] [usdc usdt, 0 by default]");
      // Arguments: usda djed usdm ada usdc usdt; ADA keeps its old fourth place.
      const coinArg: Record<DemoCoin, string | undefined> = { USDA: qs[0], DJED: qs[1], USDM: qs[2], USDC: qs[4], USDT: qs[5] };
      const value = [
        { unit: "lovelace", quantity: amount(qs[3] ?? "10").toString() },
        ...deployedCoins(d).map((c) => ({ unit: demoCoin(d, c).policy + demoCoin(d, c).name, quantity: amount(coinArg[c] ?? "0").toString() })),
      ].filter((a) => a.quantity !== "0");
      await submit(await sendCoins(ctx, wallet, to, value), "fund");
      return;
    }

    case "wallet-create": {
      const d = needDemo();
      const deposit = (["USDA", "DJED"] as DemoCoin[])
        .map((c, i) => ({ unit: demoCoin(d, c).policy + demoCoin(d, c).name, quantity: amount(args[i] ?? "0").toString() }))
        .filter((a) => a.quantity !== "0");
      if (dep.wallet) {
        // Resume a setup that stopped part-way: mint the wallet if it is not
        // on chain yet, then publish the guard reference script.
        const spec = dep.wallet;
        const minted = await fetchWallet(ctx, spec).then(
          () => true,
          () => false,
        );
        if (minted && spec.refs?.guard) throw new Error("a guarded wallet already exists in this deployment file");
        if (!minted) await submit(await mintGuardedWallet(ctx, wallet, spec, deposit), "mint wallet + register guard and deposit allow-list");
        if (!spec.refs?.guard) {
          const h = await submit(await publishGuardScript(ctx, wallet, spec), "guard script");
          const refs = await findReferenceScripts(ctx, spec, [spec.refs!.wallet!.txHash, h]);
          saveDeployment(env.network, { ...dep, wallet: { ...spec, refs } });
        }
        console.log(`Guarded wallet ${guardedWalletScripts(spec).walletAddress}`);
        return;
      }
      const config = demoGuardConfig(d, keyHash, address);
      // Only coins the vetted list allows, with a haven allowed for each.
      const problems = walletCoinProblems(
        demoStables(d),
        config.watched.map((a) => a.asset),
        config.havens.map((a) => a.asset),
      );
      if (problems.length) throw new Error(`the vetted list refuses these coins: ${problems.join("; ")}`);
      const setup = await setupGuardedWallet(ctx, wallet, { config, vaultAddress: vaultAddressFor(d.operatorKeyHash, env.networkId) });
      const h1 = await submit(setup.built, "settings + wallet script");
      let spec: GuardedWalletSpec = {
        ...setup.spec,
        refs: await findReferenceScripts(ctx, setup.spec, [h1]),
        deployed: deployedHashes(setup.spec),
      };
      saveDeployment(env.network, { ...dep, wallet: spec });
      await submit(await mintGuardedWallet(ctx, wallet, spec, deposit), "mint wallet + register guard and deposit allow-list");
      const h3 = await submit(await publishGuardScript(ctx, wallet, spec), "guard script");
      spec = { ...spec, refs: await findReferenceScripts(ctx, spec, [h1, h3]) };
      saveDeployment(env.network, { ...dep, wallet: spec });
      console.log(`Guarded wallet ${guardedWalletScripts(spec).walletAddress}`);
      return;
    }

    case "keeper": {
      const spec = needWallet();
      const d = needDemo();
      const loop = args.includes("--loop");
      const once = async () => {
        const feedUtxos = Object.values(await fetchDemoFeeds(ctx, d));
        const now = await chainTime(provider);
        const mine = await provider.fetchAddressUTxOs(address);
        const havenBalance = (unit: string) =>
          mine.reduce((n, u) => n + BigInt(u.output.amount.find((a) => a.unit === unit)?.quantity ?? 0), 0n);
        const decision = await decide({ ctx, spec, feedUtxos, now, havenBalance });
        console.log(`[${new Date(now).toISOString()}] ${JSON.stringify(decision, (_k, v) => (typeof v === "bigint" ? v.toString() : v))}`);
        const built = await act({ ctx, keeper: wallet, spec, feedUtxos, now }, decision);
        if (built) await submit(built, decision.kind, true);
      };
      if (!loop) return once();
      // A long-running keeper outlives a provider's bad moments: log, wait, try again.
      for (;;) {
        await once().catch((e) => console.error(`[${new Date().toISOString()}] ✗ ${describeError(e)} (trying again)`));
        await new Promise((res) => setTimeout(res, 20_000));
      }
      return;
    }

    case "withdraw": {
      const spec = needWallet();
      const d = needDemo();
      const coin = args[0] as DemoCoin;
      if (!DEMO_COINS.includes(coin)) throw new Error("usage: withdraw <USDA|DJED|USDM|USDC|USDT> <amount>");
      const a = demoCoin(d, coin);
      const t = await chainTime(provider);
      await submit(
        await ownerWithdraw(ctx, wallet, spec, {
          payoutAddress: address,
          payout: [{ unit: a.policy + a.name, quantity: amount(args[1]).toString() }],
          validFrom: t,
          validUntil: t + 300_000,
        }),
        "withdraw",
      );
      return;
    }

    default:
      throw new Error(`unknown command "${command}"`);
  }
}

main().catch((e) => {
  console.error(`✗ ${describeError(e)}`);
  process.exitCode = 1;
});
