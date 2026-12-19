// "Guard my wallet": an owner picks coins, a line, a floor and a payout coin
// from the vetted preprod list, then signs the three transactions that create
// a guarded wallet of their own. Each step is saved as it lands, so a closed
// tab or a refused signature resumes where it stopped.

import { useEffect, useMemo, useState } from "react";
import {
  type BuiltTx,
  DEMO_COINS,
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
  HAVEN_LINE,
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

export function GuardSetup({ connection, onReady }: { connection: Connection; onReady: (m: MySetup) => void }) {
  const { installed, conn, connect, error: connectError } = connection;
  const d = deployment.demo;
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
    const watched = form.watched.includes(c) ? form.watched.filter((x) => x !== c) : DEMO_COINS.filter((x) => x === c || form.watched.includes(x));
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

  return (
    <div className="guard">
      <form
        className="panel guard-form"
        aria-labelledby="guard-form-title"
        onSubmit={(e) => {
          e.preventDefault();
          if (conn && (started || !problems.length)) run();
        }}
      >
        <h3 id="guard-form-title">Guard my wallet</h3>
        {mine ? (
          <dl className="guard-summary">
            <div>
              <dt>Coins guarded</dt>
              <dd>{mine.spec.config.watched.map(coinName).join(", ")}</dd>
            </div>
            <div>
              <dt>Depeg line</dt>
              <dd>{lineText(mine)}</dd>
            </div>
            <div>
              <dt>Floor</dt>
              <dd>{mine.spec.config.floorBps / 100}% of the line</dd>
            </div>
            <div>
              <dt>Payout coin</dt>
              <dd>{mine.spec.config.havens.map(coinName).join(", ")}</dd>
            </div>
            <div>
              <dt>Share per 10 minutes</dt>
              <dd>{mine.spec.config.fillBps / 100}%</dd>
            </div>
          </dl>
        ) : (
          <fieldset className="guard-fieldset" disabled={!editable}>
            <legend>Coins to guard</legend>
            <div className="guard-coins">
              {DEMO_COINS.map((c) => {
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
                          aria-describedby={`held-${c}`}
                        />
                        <small id={`held-${c}`}>{conn ? `You hold ${units(held.coin(c))}` : "Optional"}</small>
                      </label>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="guard-grid">
              <label className="guard-field line">
                <span>Depeg line</span>
                <span className="dollar">
                  $<input inputMode="decimal" value={form.line} onChange={(e) => set({ line: e.target.value })} />
                </span>
                <small>Coral arms when both sources are at or below it.</small>
              </label>
              <label className="guard-field">
                <span>Floor</span>
                <span className="dollar">
                  $<input inputMode="decimal" value={form.floor} onChange={(e) => set({ floor: e.target.value })} />
                </span>
                <small>
                  Below it Coral stops selling and you decide.
                  {floorShare !== null && floorShare > 0 && floorShare < 100 ? ` ${floorShare}% of the line.` : ""}
                </small>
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
              <small>
                {havens
                  .filter((o) => o.refused && !form.watched.includes(o.coin))
                  .map((o) => `${o.coin} is not offered: ${o.refused}.`)
                  .join(" ") || `Healthy while both sources put it at $${HAVEN_LINE} or more.`}
              </small>
            </div>

            <div className="guard-choice">
              <span className="guard-label" id="share-label">
                Most a keeper may swap per 10 minutes
              </span>
              <div className="toggle" role="group" aria-labelledby="share-label">
                {SHARES.map((s) => (
                  <button key={s} type="button" aria-pressed={form.share === s} onClick={() => set({ share: s })}>
                    {s / 100}%
                  </button>
                ))}
              </div>
              <small>Of each guarded coin's balance. Smaller slices sell less into a falling pool at once.</small>
            </div>
          </fieldset>
        )}

        <p className="guard-payto">
          {conn ? (
            <>
              Payouts go to <b>{`${conn.address.slice(0, 16)}…${conn.address.slice(-6)}`}</b>, the address you connected.
            </>
          ) : (
            "Payouts go to the address you connect."
          )}
        </p>

        {!mine && problems.length > 0 && (
          <ul className="guard-problems" aria-live="polite">
            {problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        )}

        {!conn ? (
          installed.length ? (
            <div className="row">
              {installed.map((w) => (
                <button key={w.id} type="button" className="button" onClick={() => connect(w.id, w.name)}>
                  Connect {w.name}
                </button>
              ))}
            </div>
          ) : (
            <p className="note">Install a CIP-30 wallet (Eternl or Lace) set to preprod to set up a guarded wallet of your own.</p>
          )
        ) : done ? null : (
          <div className="row">
            <button type="submit" className="button" disabled={busy || short || (!started && problems.length > 0)}>
              {busy ? "Working…" : started ? "Continue setup" : "Guard my wallet"}
            </button>
            {started && !busy && (
              <button type="button" className="button quiet" onClick={startOver}>
                Start over
              </button>
            )}
          </div>
        )}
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

      <div className="panel guard-steps" aria-live="polite">
        <h3>{done ? "Your wallet is guarded" : `${shownSteps.length === 4 ? "Four" : "Three"} signatures, in order`}</h3>
        {done ? (
          <p className="note">
            Coral now watches it with the demo feeds. When they cross your line, any keeper can act on it, including you, in
            the panel above.
          </p>
        ) : (
          <>
            <p className="cost">
              <b>About 82 test ADA in all.</b> About 69 of it stays on chain for good with the two parked scripts, 5 stays in
              the wallet, and 4 pays two stake deposits.
            </p>
            <p className="note">
            Your wallet asks you to sign each one. Each waits for the one before it to reach a block, about 20 seconds to a
            minute on preprod. If you stop part-way, this browser remembers where.
            </p>
          </>
        )}
        <ol className="steps">
          {shownSteps.map((s) => {
            const st = steps[s.id]?.state ?? "todo";
            const tx = steps[s.id]?.tx;
            return (
              <li key={s.id} className={`step ${st}`}>
                <span className="step-mark" aria-hidden="true" />
                <div>
                  <strong>{s.title}</strong>
                  <span>{s.detail}</span>
                  <span className="step-state">
                    {st === "sign" ? `Sign in ${conn?.name ?? "your wallet"}…` : st === "wait" ? "Waiting for the block…" : st === "done" ? "Done" : ""}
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
        {error && <p className="status error">{error}</p>}
        {done ? (
          <p className="note">
            Wallet script{" "}
            <a
              href={`https://preprod.cardanoscan.io/address/${guardedWalletScripts(mine!.spec).walletAddress}`}
              target="_blank"
              rel="noreferrer"
            >
              {guardedWalletScripts(mine!.spec).walletAddress.slice(0, 20)}…
            </a>
            . Its details stay in this browser: clearing site data loses the app's link to it, not the wallet.
          </p>
        ) : (
          <p className="note">
            Demo coins come from the operator: ask for some in a{" "}
            <a href="https://github.com/UEddy/Coral/issues" target="_blank" rel="noreferrer">
              GitHub issue
            </a>
            .
          </p>
        )}
      </div>
    </div>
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
