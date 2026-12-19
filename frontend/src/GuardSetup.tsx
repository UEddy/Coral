// "Guard my wallet": an owner picks coins, a line, a floor and a payout coin
// from the vetted preprod list, then signs the three transactions that create
// a guarded wallet of their own. Each step is saved as it lands, so a closed
// tab or a refused signature resumes where it stopped.

import { useEffect, useMemo, useState } from "react";
import {
  type BuiltTx,
  deployedCoins,
  type DemoCoin,
  demoCoin,
  deployedHashes,
  fetchWallet,
  findReferenceScripts,
  guardedWalletScripts,
  mintGuardedWallet,
  publishGuardScript,
  sendCoins,
  setupGuardedWallet,
  type UTxO,
  vaultAddressFor,
  waitForTx,
} from "coral-off-chain";

import { coinName, ctx, deployment, units } from "./chain";
import { type Connection, explorer } from "./connection";
import {
  DEFAULT_FORM,
  floorBps,
  formConfig,
  formDeposit,
  formProblems,
  type GuardForm,
  havenOptions,
  parseDollars,
  SHARES,
} from "./guardForm";
import { forgetMine, isComplete, loadMine, type MySetup, saveMine } from "./mine";

type StepId = "split" | "setup" | "mint" | "publish";
type StepState = "todo" | "sign" | "wait" | "done";

const STEPS: { id: StepId; title: string; detail: string }[] = [
  {
    id: "split",
    title: "Make a second coin output",
    detail: "Your wallet holds one UTxO and the setup spends two, so this sends 5 ADA back to you.",
  },
  {
    id: "setup",
    title: "Create the wallet's settings",
    detail:
      "Names its members (you, and the public keeper key whose powers Coral limits) and parks the wallet script on chain for later transactions.",
  },
  {
    id: "mint",
    title: "Mint the wallet",
    detail: "Mints the wallet token, registers Coral as the wallet's only spender, and makes your deposit.",
  },
  {
    id: "publish",
    title: "Park Coral's script",
    detail: "Puts the guard script on chain, so keepers can act on your wallet without carrying it.",
  },
];

/** A little over the cost below, so the last step does not run dry. */
const NEEDED_LOVELACE = 85_000_000n;

const lovelaceOf = (u: UTxO) => BigInt(u.output.amount.find((a) => a.unit === "lovelace")?.quantity ?? "0");

/** The setup takes two UTxOs, one of them at least 2 ADA (see setupGuardedWallet). */
const needsSplit = (utxos: UTxO[]) => utxos.length < 2 || !utxos.some((u) => lovelaceOf(u) >= 2_000_000n);

const lineText = (m: MySetup) => {
  const t = m.spec.config.watched[0]?.threshold;
  return t ? `$${(Number(t.num) / Number(t.den)).toFixed(3).replace(/0$/, "")}` : "";
};

export function GuardSetup({
  connection,
  onReady,
  onStage,
  onConnectStep,
  onAddCoins,
}: {
  connection: Connection;
  onReady: (m: MySetup) => void;
  onStage?: (stage: "terms" | "sign") => void;
  onConnectStep?: () => void;
  /** Opens the Add coins screen for a finished wallet. */
  onAddCoins?: () => void;
}) {
  const { installed, conn, error: connectError } = connection;
  const d = deployment.demo;
  const coins = d ? deployedCoins(d) : [];
  const [form, setForm] = useState<GuardForm>(DEFAULT_FORM);
  const [utxos, setUtxos] = useState<UTxO[] | null>(null);
  const [mine, setMine] = useState<MySetup | null>(null);
  const [steps, setSteps] = useState<Partial<Record<StepId, { state: StepState; tx?: string }>>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // On connecting: read the wallet's coins, and any setup it started here before.
  useEffect(() => {
    if (!conn) return;
    let live = true;
    const stored = loadMine(conn.keyHash);
    setMine(stored);
    setSteps(stepsFrom(stored));
    ctx.provider
      .fetchAddressUTxOs(conn.address)
      .then((u) => live && setUtxos(u))
      .catch(() => live && setUtxos([]));
    if (stored?.spec.refs?.wallet && !isComplete(stored)) {
      // The mint may have landed after the tab closed.
      fetchWallet(ctx, stored.spec).then(
        () => live && setSteps((s) => ({ ...s, mint: { state: "done", tx: stored.txs.mint } })),
        () => {},
      );
    }
    if (stored && isComplete(stored)) onReady(stored);
    return () => {
      live = false;
    };
  }, [conn, onReady]);

  const held = useMemo(() => {
    const total = (unit: string) =>
      (utxos ?? []).reduce((n, u) => n + BigInt(u.output.amount.find((a) => a.unit === unit)?.quantity ?? "0"), 0n);
    return {
      ada: total("lovelace"),
      coin: (c: DemoCoin) => (d ? total(demoCoin(d, c).policy + demoCoin(d, c).name) : 0n),
    };
  }, [utxos, d]);

  if (!d) {
    return (
      <div className="panel">
        <p className="note">The demo coins are not on preprod yet, so there is nothing to guard.</p>
      </div>
    );
  }

  const problems = formProblems(d, form, conn ? held.coin : undefined);
  const havens = havenOptions(d, form.watched);
  const line = parseDollars(form.line);
  const floor = parseDollars(form.floor);
  const floorShare = line && floor ? floorBps(line, floor) / 100 : null;
  const split = utxos ? needsSplit(utxos) : false;
  const shownSteps = STEPS.filter((s) => s.id !== "split" || steps.split || (!mine && split));
  const short = utxos !== null && !mine && held.ada < NEEDED_LOVELACE;

  const set = (patch: Partial<GuardForm>) => setForm((f) => ({ ...f, ...patch }));
  const toggleCoin = (c: DemoCoin) => {
    const watched = form.watched.includes(c) ? form.watched.filter((x) => x !== c) : coins.filter((x) => x === c || form.watched.includes(x));
    // Keep the payout coin if the list still allows it, else take the first it allows.
    const ok = havenOptions(d, watched).filter((o) => !o.refused).map((o) => o.coin);
    set({ watched, haven: form.haven && ok.includes(form.haven) ? form.haven : (ok[0] ?? null) });
  };

  const mark = (id: StepId, state: StepState, tx?: string) => setSteps((s) => ({ ...s, [id]: { state, tx: tx ?? s[id]?.tx } }));

  const sign = async (id: StepId, build: () => Promise<BuiltTx>): Promise<string> => {
    const built = await build();
    mark(id, "sign");
    await built.sign({ signers: [conn!.wallet] });
    await built.submit();
    mark(id, "wait", built.txHash);
    return built.txHash;
  };

  const run = async () => {
    if (!conn) return;
    setBusy(true);
    setError(null);
    let m = mine;
    const keep = (next: MySetup) => {
      m = next;
      saveMine(next);
      setMine(next);
    };
    try {
      if (!m) {
        if (needsSplit(await ctx.provider.fetchAddressUTxOs(conn.address))) {
          const h = await sign("split", () => sendCoins(ctx, conn.wallet, conn.address, [{ unit: "lovelace", quantity: "5000000" }]));
          await waitForTx(ctx.provider, h);
          mark("split", "done");
        }
        const config = formConfig(d, form, conn.keyHash, conn.address);
        const vaultAddress = vaultAddressFor(d.operatorKeyHash, 0);
        const setup = await setupGuardedWallet(ctx, conn.wallet, { config, vaultAddress });
        const h = await sign("setup", async () => setup.built);
        keep({ spec: { ...setup.spec, deployed: deployedHashes(setup.spec) }, deposit: formDeposit(d, form), txs: { setup: h } });
      }
      if (!m!.spec.refs?.wallet) {
        mark("setup", "wait", m!.txs.setup);
        await waitForTx(ctx.provider, m!.txs.setup!);
        keep({ ...m!, spec: { ...m!.spec, refs: await findReferenceScripts(ctx, m!.spec, [m!.txs.setup!]) } });
      }
      mark("setup", "done");

      const minted = await fetchWallet(ctx, m!.spec).then(
        () => true,
        () => false,
      );
      if (!minted) {
        const seedLeft = (await ctx.provider.fetchAddressUTxOs(conn.address)).some(
          (u) => u.input.txHash === m!.spec.walletSeed.txHash && u.input.outputIndex === m!.spec.walletSeed.outputIndex,
        );
        // A mint sent earlier spends the seed; while the seed is there, no mint has landed.
        let h = m!.txs.mint;
        if (!h || seedLeft) {
          h = await sign("mint", () => mintGuardedWallet(ctx, conn.wallet, m!.spec, m!.deposit ?? []));
          keep({ ...m!, txs: { ...m!.txs, mint: h } });
        } else mark("mint", "wait", h);
        await waitForTx(ctx.provider, h);
      }
      mark("mint", "done");

      if (!m!.spec.refs?.guard) {
        let h = m!.txs.publish;
        if (!h) {
          h = await sign("publish", () => publishGuardScript(ctx, conn.wallet, m!.spec));
          keep({ ...m!, txs: { ...m!.txs, publish: h } });
        } else mark("publish", "wait", h);
        await waitForTx(ctx.provider, h);
        keep({ ...m!, spec: { ...m!.spec, refs: await findReferenceScripts(ctx, m!.spec, [m!.txs.setup!, h]) } });
      }
      mark("publish", "done");
      onReady(m!);
    } catch (e) {
      const msg = (e as Error).message ?? String(e);
      setError(/declin|reject|cancel/i.test(msg) ? "The signature was declined. Nothing more was sent; continue when ready." : msg);
      setSteps((s) => {
        const next = { ...s };
        for (const k of Object.keys(next) as StepId[]) if (next[k]!.state === "sign") next[k] = { state: "todo" };
        return next;
      });
      if (conn) ctx.provider.fetchAddressUTxOs(conn.address).then(setUtxos, () => {});
    } finally {
      setBusy(false);
    }
  };

  const startOver = () => {
    if (!conn) return;
    forgetMine(conn.keyHash);
    setMine(null);
    setSteps({});
    setError(null);
  };

  const done = isComplete(mine);
  const started = !!mine && !done;
  const editable = !mine && !busy;

  const signing = busy || started || done;
  useEffect(() => onStage?.(signing ? "sign" : "terms"), [signing, onStage]);
  const walletAddress = done ? guardedWalletScripts(mine!.spec).walletAddress : "";

  if (signing) {
    return (
      <div className="panel focus-panel guard-steps" aria-live="polite">
        <h2 className="focus-title">{done ? "Your wallet is guarded" : busy ? `Sign in ${conn?.name ?? "your wallet"}` : "Finish setting up"}</h2>
        <p className="focus-sub">
          {done
            ? "Coral now watches it. When both price sources cross your line, a keeper can act."
            : "Each step waits for the one before it to reach a block, up to a minute."}
        </p>
        {done && mine ? (
          <dl className="guard-summary">
            <div>
              <dt>Guarding</dt>
              <dd>{mine.spec.config.watched.map(coinName).join(", ")}</dd>
            </div>
            <div>
              <dt>Line</dt>
              <dd>{lineText(mine)}</dd>
            </div>
            <div>
              <dt>Floor</dt>
              <dd>{mine.spec.config.floorBps / 100}% of the line</dd>
            </div>
            <div>
              <dt>Paid in</dt>
              <dd>{mine.spec.config.havens.map(coinName).join(", ")}</dd>
            </div>
          </dl>
        ) : (
          <ol className="steps">
            {shownSteps.map((st) => {
              const state = steps[st.id]?.state ?? "todo";
              const tx = steps[st.id]?.tx;
              return (
                <li key={st.id} className={`step ${state}`}>
                  <span className="step-mark" aria-hidden="true" />
                  <div>
                    <strong>{st.title}</strong>
                    <span className="step-state">
                      {state === "sign" ? "Waiting for your signature" : state === "wait" ? "Waiting for the block" : state === "done" ? "Done" : ""}
                      {tx && (
                        <>
                          {" "}
                          <a href={explorer(tx)} target="_blank" rel="noreferrer">
                            {tx.slice(0, 8)}…{tx.slice(-4)}
                          </a>
                        </>
                      )}
                    </span>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
        {error && <p className="status error">{error}</p>}
        {started && !busy && (
          <div className="focus-actions">
            <button type="button" className="button" onClick={() => conn && run()} disabled={!conn}>
              Continue setup
            </button>
            <button type="button" className="button quiet" onClick={startOver}>
              Start over
            </button>
          </div>
        )}
        {done && onAddCoins && (
          <div className="focus-actions">
            <button type="button" className="button" onClick={onAddCoins}>
              Add coins
            </button>
          </div>
        )}
        {done && (
          <p className="focus-foot">
            <a href={`https://preprod.cardanoscan.io/address/${walletAddress}`} target="_blank" rel="noreferrer">
              View the wallet on Cardanoscan
            </a>
          </p>
        )}
      </div>
    );
  }

  return (
    <form
      className="panel focus-panel guard-form"
      aria-labelledby="guard-form-title"
      onSubmit={(e) => {
        e.preventDefault();
        if (conn && (started || !problems.length)) run();
      }}
    >
      <h2 id="guard-form-title" className="focus-title">
        Set your terms
      </h2>
      <p className="focus-sub">Coral swaps a coin out when both price sources put it at or below your line.</p>
      <fieldset className="guard-fieldset" disabled={!editable}>
        <legend className="sr-only">Guard my wallet</legend>
        <div className="guard-choice">
          <span className="guard-label" id="coins-label">
            Coins to guard
          </span>
          <div className="guard-coins" role="group" aria-labelledby="coins-label">
            {coins.map((c) => {
              const on = form.watched.includes(c);
              return (
                <div key={c} className={`guard-coin ${on ? "on" : ""}`}>
                  <button type="button" className="chip" aria-pressed={on} onClick={() => toggleCoin(c)}>
                    {c}
                  </button>
                  {on && (
                    <label className="guard-deposit">
                      <span>Deposit</span>
                      <input
                        inputMode="decimal"
                        placeholder="0"
                        value={form.deposit[c] ?? ""}
                        onChange={(e) => set({ deposit: { ...form.deposit, [c]: e.target.value } })}
                        aria-describedby={conn ? `held-${c}` : undefined}
                      />
                      {conn && <small id={`held-${c}`}>You hold {units(held.coin(c))}</small>}
                    </label>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <div className="guard-grid">
          <label className="guard-field line">
            <span>Depeg line</span>
            <span className="dollar">
              $<input inputMode="decimal" value={form.line} onChange={(e) => set({ line: e.target.value })} />
            </span>
          </label>
          <label className="guard-field">
            <span>Floor</span>
            <span className="dollar">
              $<input inputMode="decimal" value={form.floor} onChange={(e) => set({ floor: e.target.value })} />
            </span>
            {floorShare !== null && floorShare > 0 && floorShare < 100 && <small>{floorShare}% of the line</small>}
          </label>
        </div>

        <div className="guard-choice">
          <span className="guard-label" id="haven-label">
            Paid out in
          </span>
          <div className="toggle" role="group" aria-labelledby="haven-label">
            {havens.map((o) => (
              <button
                key={o.coin}
                type="button"
                aria-pressed={form.haven === o.coin}
                disabled={!!o.refused}
                title={o.refused}
                onClick={() => set({ haven: o.coin })}
              >
                {o.coin}
              </button>
            ))}
          </div>
        </div>

        <div className="guard-choice">
          <span className="guard-label" id="share-label">
            Most a keeper may swap per 10 minutes
          </span>
          <div className="toggle" role="group" aria-labelledby="share-label">
            {SHARES.map((sh) => (
              <button key={sh} type="button" aria-pressed={form.share === sh} onClick={() => set({ share: sh })}>
                {sh / 100}%
              </button>
            ))}
          </div>
        </div>
      </fieldset>

      {!mine && problems.length > 0 && (
        <ul className="guard-problems" aria-live="polite">
          {problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}

      <div className="focus-footer">
        <p className="cost-line">
          About 82 test ADA, most of it locked for good. You sign {shownSteps.length === 4 ? "four" : "three"} times.
        </p>
        {conn ? (
          <button type="submit" className="button wide" disabled={busy || short || problems.length > 0}>
            Guard my wallet
          </button>
        ) : (
          <>
            <button type="button" className="button wide" onClick={onConnectStep}>
              Connect a wallet
            </button>
            {!installed.length && <p className="focus-note">No wallet in this browser yet. Install Eternl or Lace, set to preprod.</p>}
          </>
        )}
      </div>
      {connectError && <p className="status error">{connectError}</p>}
      {short && (
        <p className="status error">
          This needs about 85 test ADA and {conn?.name} holds {units(held.ada)}. Get more from the{" "}
          <a href="https://docs.cardano.org/cardano-testnets/tools/faucet" target="_blank" rel="noreferrer">
            preprod faucet
          </a>
          .
        </p>
      )}
    </form>
  );
}

function stepsFrom(m: MySetup | null): Partial<Record<StepId, { state: StepState; tx?: string }>> {
  if (!m) return {};
  const s: Partial<Record<StepId, { state: StepState; tx?: string }>> = {};
  s.setup = { state: m.spec.refs?.wallet ? "done" : "todo", tx: m.txs.setup };
  if (m.txs.mint || m.spec.refs?.guard) s.mint = { state: m.spec.refs?.guard ? "done" : "todo", tx: m.txs.mint };
  if (m.txs.publish) s.publish = { state: m.spec.refs?.guard ? "done" : "todo", tx: m.txs.publish };
  return s;
}
