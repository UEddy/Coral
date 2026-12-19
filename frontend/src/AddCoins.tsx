// "Add coins": after setup, the owner moves more of the coins Coral guards
// from their connected wallet into the guarded wallet. One transaction, one
// signature. The wallet's deposit allow-list takes only the guarded coins.

import { useEffect, useMemo, useState } from "react";
import {
  type DemoCoin,
  demoCoin,
  depositToWallet,
  type UTxO,
  waitForTx,
} from "coral-off-chain";

import { coinName, ctx, deployment, units } from "./chain";
import { type Connection, explorer } from "./connection";
import {
  addCoinsDeposit,
  addCoinsProblems,
  type AddCoinsForm,
  coinQuantity,
} from "./guardForm";
import type { MySetup } from "./mine";

type Phase = "idle" | "sign" | "wait" | "done";

/** The network fee plus change, with room to spare. */
const FEE_LOVELACE = 2_000_000n;

export function AddCoins({
  connection,
  setup,
  onAdded,
  onBack,
  onConnect,
}: {
  connection: Connection;
  setup: MySetup;
  onAdded: () => void;
  onBack: () => void;
  onConnect: () => void;
}) {
  const { conn, installed } = connection;
  const d = deployment.demo!;
  const guarded = useMemo(
    () => setup.spec.config.watched.map(coinName),
    [setup],
  );
  const [form, setForm] = useState<AddCoinsForm>({});
  const [utxos, setUtxos] = useState<UTxO[] | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [tx, setTx] = useState<string | null>(null);
  const [added, setAdded] = useState<string>("");
  const [error, setError] = useState<string | null>(null);
  // Bumped after each deposit lands, so the held amounts are read again.
  const [round, setRound] = useState(0);

  useEffect(() => {
    if (!conn) return;
    let live = true;
    ctx.provider
      .fetchAddressUTxOs(conn.address)
      .then((u) => live && setUtxos(u))
      .catch(() => live && setUtxos([]));
    return () => {
      live = false;
    };
  }, [conn, round]);

  const held = useMemo(() => {
    const total = (unit: string) =>
      (utxos ?? []).reduce(
        (n, u) =>
          n +
          BigInt(u.output.amount.find((a) => a.unit === unit)?.quantity ?? "0"),
        0n,
      );
    return {
      ada: total("lovelace"),
      coin: (c: DemoCoin) => total(demoCoin(d, c).policy + demoCoin(d, c).name),
    };
  }, [utxos, d]);

  const problems = conn ? addCoinsProblems(guarded, form, held.coin) : [];
  const typed = guarded.some((c) => (form[c] ?? "").trim());
  const shown = typed
    ? problems.filter((p) => p !== "Enter an amount to add.")
    : [];
  const lowAda = utxos !== null && held.ada < FEE_LOVELACE;
  const busy = phase === "sign" || phase === "wait";

  const add = async () => {
    if (!conn || problems.length || busy) return;
    setError(null);
    const deposit = addCoinsDeposit(d, guarded, form);
    const what = guarded
      .filter((c) => (coinQuantity(form[c] ?? "") ?? 0n) > 0n)
      .map((c) => `${units(coinQuantity(form[c]!)!)} ${c}`)
      .join(" and ");
    try {
      const built = await depositToWallet(
        ctx,
        conn.wallet,
        setup.spec,
        deposit,
      );
      setPhase("sign");
      await built.sign({ signers: [conn.wallet] });
      await built.submit();
      setTx(built.txHash);
      setPhase("wait");
      await waitForTx(ctx.provider, built.txHash);
      setAdded(what);
      setForm({});
      setPhase("done");
      setRound((r) => r + 1);
      onAdded();
    } catch (e) {
      setPhase("idle");
      setError(plainError(e));
    }
  };

  if (phase === "done") {
    return (
      <section
        className="panel focus-panel add-coins"
        aria-live="polite"
        aria-labelledby="add-title"
      >
        <h2 id="add-title" className="focus-title">
          Coins added
        </h2>
        <p className="focus-sub">
          Coral guards them under the same terms as the rest of the wallet.
        </p>
        <dl className="guard-summary">
          <div>
            <dt>Added</dt>
            <dd>{added}</dd>
          </div>
        </dl>
        <div className="focus-actions">
          <button type="button" className="button" onClick={onBack}>
            Back to your wallet
          </button>
          <button
            type="button"
            className="button quiet"
            onClick={() => setPhase("idle")}
          >
            Add more
          </button>
        </div>
        {tx && (
          <p className="focus-foot">
            <a href={explorer(tx)} target="_blank" rel="noreferrer">
              View the transaction on Cardanoscan
            </a>
          </p>
        )}
      </section>
    );
  }

  return (
    <form
      className="panel focus-panel add-coins"
      aria-labelledby="add-title"
      onSubmit={(e) => {
        e.preventDefault();
        add();
      }}
    >
      <h2 id="add-title" className="focus-title">
        Add coins
      </h2>
      <p className="focus-sub">
        Move more coins from your wallet into your guarded wallet. Coral guards
        them on the same terms.
      </p>

      <fieldset className="add-rows" disabled={busy}>
        <legend className="sr-only">Amounts to add</legend>
        {guarded.map((c) => (
          <div key={c} className="add-row">
            <label htmlFor={`add-${c}`}>
              <strong>{c}</strong>
              {conn && (
                <small>You hold {utxos ? units(held.coin(c)) : "…"}</small>
              )}
            </label>
            <input
              id={`add-${c}`}
              inputMode="decimal"
              placeholder="0"
              autoComplete="off"
              value={form[c] ?? ""}
              onChange={(e) => setForm((f) => ({ ...f, [c]: e.target.value }))}
            />
          </div>
        ))}
      </fieldset>

      {shown.length > 0 && (
        <ul className="guard-problems" aria-live="polite">
          {shown.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}

      <div className="focus-footer">
        <p className="cost-line">
          One signature. You pay only the network fee, under 1 test ADA.
        </p>
        {conn ? (
          <button
            type="submit"
            className="button wide"
            disabled={busy || lowAda || problems.length > 0}
          >
            {phase === "sign"
              ? `Sign in ${conn.name}`
              : phase === "wait"
                ? "Waiting for the block"
                : "Add to guarded wallet"}
          </button>
        ) : (
          <>
            <button type="button" className="button wide" onClick={onConnect}>
              Connect a wallet
            </button>
            {!installed.length && (
              <p className="focus-note">
                No wallet in this browser yet. Install Eternl or Lace, set to
                preprod.
              </p>
            )}
          </>
        )}
      </div>
      {lowAda && (
        <p className="status error">
          The fee needs about 2 test ADA, and {conn?.name} holds{" "}
          {units(held.ada)}.
        </p>
      )}
      {error && <p className="status error">{error}</p>}
      {!busy && (
        <button type="button" className="link-button" onClick={onBack}>
          Back to your wallet
        </button>
      )}
    </form>
  );
}

function plainError(e: unknown): string {
  const m = (e as Error)?.message ?? String(e);
  if (/declin|refus|reject|cancel/i.test(m))
    return "The signature was declined, so nothing moved.";
  return `The coins did not move: ${m}`;
}
