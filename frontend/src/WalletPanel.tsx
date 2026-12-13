import { useEffect, useState } from "react";
import {
  act,
  BrowserWallet,
  type BuiltTx,
  decide,
  DEMO_COINS,
  type DemoCoin,
  demoCoin,
  deserializeAddress,
  guardedWalletScripts,
  type KeeperDecision,
  openKeeperSigner,
  ownerWithdraw,
  waitForTx,
} from "coral-off-chain";

import { clock, coinName, ctx, deployment, type Snapshot, units } from "./chain";
import { decisionCommand, decisionText, type Names } from "./words";

type Connected = { wallet: BrowserWallet; name: string; address: string; keyHash: string };

const explorer = (tx: string) => `https://preprod.cardanoscan.io/transaction/${tx}`;

const names: Names = {
  watched: (ix) => coinName(deployment.wallet!.config.watched[ix]),
  haven: (ix) => coinName(deployment.wallet!.config.havens[ix]),
  amount: units,
  time: clock,
};

const verb: Record<string, string> = { arm: "Armed", disarm: "Disarmed", evacuate: "Swapped out" };

export function WalletPanel({ snap, refresh }: { snap: Snapshot | null; refresh: () => void }) {
  const [installed, setInstalled] = useState<{ id: string; name: string }[]>([]);
  const [conn, setConn] = useState<Connected | null>(null);
  const [decision, setDecision] = useState<KeeperDecision | null>(null);
  const [decideFailed, setDecideFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ text: string; tx?: string; error?: boolean } | null>(null);
  const [coin, setCoin] = useState<DemoCoin>("USDA");
  const [amount, setAmount] = useState("100");

  useEffect(() => {
    setInstalled(BrowserWallet.getInstalledWallets().map((w) => ({ id: w.id, name: w.name })));
  }, []);

  const spec = deployment.wallet;

  useEffect(() => {
    if (!snap || !spec) return;
    let live = true;
    (async () => {
      let havenBalance = (_unit: string) => 0n;
      if (conn) {
        const utxos = await ctx.provider.fetchAddressUTxOs(conn.address);
        havenBalance = (unit) =>
          utxos.reduce((n, u) => n + BigInt(u.output.amount.find((a) => a.unit === unit)?.quantity ?? "0"), 0n);
      }
      const d = await decide({ ctx, spec, feedUtxos: snap.feeds, now: snap.now, havenBalance });
      if (live) {
        setDecision(d);
        setDecideFailed(false);
      }
    })().catch(() => live && setDecideFailed(true));
    return () => {
      live = false;
    };
  }, [snap, conn, spec]);

  const connect = async (id: string, name: string) => {
    try {
      const wallet = await BrowserWallet.enable(id);
      if ((await wallet.getNetworkId()) !== 0) {
        setStatus({ text: `${name} is on mainnet. Switch it to preprod to use Coral.`, error: true });
        return;
      }
      const address = await wallet.getChangeAddress();
      setConn({ wallet, name, address, keyHash: deserializeAddress(address).pubKeyHash });
      setStatus(null);
    } catch (e) {
      setStatus({ text: `Could not connect ${name}: ${(e as Error).message}`, error: true });
    }
  };

  const run = async (label: string, build: () => Promise<BuiltTx | null>, keeper: boolean) => {
    if (!conn) return;
    setBusy(true);
    setStatus({ text: "Building the transaction…" });
    try {
      const built = await build();
      if (!built) return;
      setStatus({ text: `Sign in ${conn.name}…` });
      await built.sign({ signers: keeper ? [conn.wallet, openKeeperSigner()] : [conn.wallet] });
      await built.submit();
      setStatus({ text: `${label}. Waiting for the block…`, tx: built.txHash });
      await waitForTx(ctx.provider, built.txHash);
      setStatus({ text: `${label}.`, tx: built.txHash });
      refresh();
    } catch (e) {
      setStatus({ text: (e as Error).message, error: true });
    } finally {
      setBusy(false);
    }
  };

  if (!spec || !deployment.demo) {
    return (
      <div className="panel">
        <p className="next-action">The demo wallet is not on preprod yet.</p>
        <p className="note">Deploy it from the command line: `just -f off-chain/Justfile demo-deploy`, then `wallet-create`.</p>
      </div>
    );
  }

  const scripts = guardedWalletScripts(spec);
  const isOwner = conn?.keyHash === spec.ownerKeyHash;
  const w = snap?.wallet;
  const actionable = decision && (decision.kind === "arm" || decision.kind === "disarm" || decision.kind === "evacuate");

  return (
    <div className="wallet">
      <div className="panel">
        <h3>Demo wallet on preprod</h3>
        {w ? (
          <table className="holdings">
            <thead>
              <tr>
                <th>Coin</th>
                <th>Guard</th>
                <th className="num">Balance</th>
              </tr>
            </thead>
            <tbody>
              {spec.config.watched.map((a, i) => {
                const s = w.state[i];
                const armed = s.armedAt > 0n;
                const used = s.windowBase > 0n ? Number((s.filled * 10_000n) / s.windowBase) / 100 : 0;
                const opens = Number(s.armedAt) + spec.config.armDelay;
                return (
                  <tr key={a.asset.name}>
                    <td>{coinName(a)}</td>
                    <td>
                      {armed ? (
                        <span className="state-armed">Armed{opens > (snap?.now ?? 0) ? `, swaps open ${clock(opens)}` : ", swaps open"}</span>
                      ) : (
                        <span className="state-idle">Watching</span>
                      )}
                      {s.filled > 0n && (
                        <>
                          <div className="fill" aria-hidden>
                            <span style={{ width: `${Math.min(100, (used / (spec.config.fillBps / 100)) * 100)}%` }} />
                          </div>
                          <div className="note">
                            {units(s.filled)} swapped out of {units(s.windowBase)} in {armed ? "this" : "the last"} window (limit{" "}
                            {spec.config.fillBps / 100}%)
                          </div>
                        </>
                      )}
                    </td>
                    <td className="num">{units(w.balance(a.asset))}</td>
                  </tr>
                );
              })}
              {spec.config.havens.map((a) => (
                <tr key={a.asset.name}>
                  <td>{coinName(a)}</td>
                  <td>
                    <span className="state-idle">Paid to the owner on a swap</span>
                  </td>
                  <td className="num">{units(w.balance(a.asset))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          snap ? (
            <p className="note">Could not read the wallet from preprod. It tries again in 30 seconds.</p>
          ) : (
            <div className="skeleton" role="status">
              <span className="sr-only">Reading the wallet from preprod…</span>
              {[0, 1, 2].map((i) => (
                <div key={i} className="skeleton-row" aria-hidden="true">
                  <span />
                  <span />
                  <span />
                </div>
              ))}
            </div>
          )
        )}
        <p className="note" style={{ marginTop: "1rem" }}>
          Wallet script{" "}
          <a href={`https://preprod.cardanoscan.io/address/${scripts.walletAddress}`} target="_blank" rel="noreferrer">
            {scripts.walletAddress.slice(0, 20)}…
          </a>
          , guard {scripts.guardHash.slice(0, 12)}…
        </p>
      </div>

      <div className="panel stack">
        <h3>Act as its keeper</h3>
        {decision ? (
          <p className="next-action">{decisionText(decision, names)}</p>
        ) : decideFailed || (snap && !spec) ? (
          <p className="note">Could not work out the keeper's next step from preprod. It tries again in 30 seconds.</p>
        ) : (
          <p className="note" role="status">Checking the feeds on preprod…</p>
        )}
        <p className="note">
          Anyone can be the keeper. The keeper key is public on purpose: the contract, not the key, decides what a keeper
          may do. Arming and disarming need only ADA for the fee, when the prices call for them; a swap also needs the coin you pay out in.
        </p>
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
            <p className="note">Install a CIP-30 wallet (Eternl or Lace) set to preprod to sign.</p>
          )
        ) : null}
        {!conn && decision && decisionCommand(decision) ? (
          <div className="cli">
            <p className="note">No browser wallet? With a funded preprod key in off-chain/.env.local, take the same step from a terminal:</p>
            <code>{decisionCommand(decision)}</code>
          </div>
        ) : null}
        {!conn ? null : (
          <>
            <p className="note">
              Connected: {conn.name}, {conn.address.slice(0, 18)}…{isOwner ? " (the owner)" : ""}
            </p>
            {actionable && (
              <button
                type="button"
                className={decision.kind === "evacuate" ? "button alert" : "button"}
                disabled={busy}
                onClick={() =>
                  run(verb[decision.kind], () => act({ ctx, keeper: conn.wallet, spec, feedUtxos: snap!.feeds, now: snap!.now }, decision), true)
                }
              >
                {decision.kind === "arm" ? "Arm" : decision.kind === "disarm" ? "Disarm" : "Swap out"}
              </button>
            )}
            {isOwner && (
              <form
                className="row"
                onSubmit={(e) => {
                  e.preventDefault();
                  const a = demoCoin(deployment.demo!, coin);
                  const q = BigInt(Math.round(Number(amount) * 1e6));
                  run(
                    "Withdrawn",
                    () =>
                      ownerWithdraw(ctx, conn.wallet, spec, {
                        payoutAddress: conn.address,
                        payout: [{ unit: a.policy + a.name, quantity: q.toString() }],
                        validFrom: snap!.now,
                        validUntil: snap!.now + 300_000,
                      }),
                    false,
                  );
                }}
              >
                <label className="field">
                  Coin
                  <select value={coin} onChange={(e) => setCoin(e.target.value as DemoCoin)}>
                    {DEMO_COINS.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  Amount
                  <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
                </label>
                <button type="submit" className="button quiet" disabled={busy}>
                  Withdraw
                </button>
              </form>
            )}
          </>
        )}
        {status && (
          <div className={`status ${status.error ? "error" : ""}`} role="status">
            {status.text}{" "}
            {status.tx && (
              <a href={explorer(status.tx)} target="_blank" rel="noreferrer">
                View on Cardanoscan
              </a>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
