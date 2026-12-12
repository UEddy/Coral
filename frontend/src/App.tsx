import { useCallback, useEffect, useState } from "react";

import { clock, deployment, loadSnapshot, providerName, type Snapshot } from "./chain";
import { Gauge } from "./Gauge";
import { Replay } from "./Replay";
import { WalletPanel } from "./WalletPanel";

export function App() {
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(() => {
    loadSnapshot()
      .then((s) => {
        setSnap(s);
        setError(null);
      })
      .catch((e) => setError((e as Error).message));
  }, []);

  useEffect(() => {
    refresh();
    const id = setInterval(refresh, 30_000);
    return () => clearInterval(id);
  }, [refresh]);

  return (
    <>
      <div className="shell">
        <header className="topbar">
          <a className="wordmark" href="#top">
            <img src="/coral.svg" width={28} height={28} alt="" />
            Coral
          </a>
          <span className="network">Cardano preprod, read through {providerName}</span>
        </header>

        <main id="top">
          <section className="hero" aria-labelledby="hero-title">
            <h1 id="hero-title">Your stablecoins step aside when they lose their peg.</h1>
            <p>
              Coral watches the coins in your Cardano smart wallet. If two price sources both put one below your line, it
              swaps it out in limited amounts for a healthy stablecoin, paid to you in the same transaction.
            </p>
            <div className="actions">
              <a className="button" href="#wallet">
                Try the demo wallet
              </a>
              <a className="button quiet" href="#replay">
                Replay a real depeg
              </a>
            </div>
          </section>

          <div className="gauges" aria-live="polite">
            <div className="gauges-head">
              <span>Live from the demo price feeds on preprod</span>
              <span>{!deployment.demo || error ? "" : snap ? `Feeds updated ${clock(snap.gauges[0]?.updated ?? snap.now)}` : "Reading the feeds…"}</span>
            </div>
            {!deployment.demo && <p className="note">The demo feeds are not deployed on preprod yet.</p>}
            {error && <p className="status error">Could not read preprod: {error}</p>}
            {snap?.gauges.map((g) => <Gauge key={g.coin} g={g} />)}
          </div>

          <section className="block" id="wallet" aria-labelledby="wallet-title">
            <h2 id="wallet-title">The guarded wallet</h2>
            <p className="lede">
              A contracts-library smart wallet with Coral registered as its spender. Its owner can always withdraw. Anyone
              else can only arm, disarm or swap, on the terms below.
            </p>
            <WalletPanel snap={snap} refresh={refresh} />
          </section>

          <section className="block" id="replay" aria-labelledby="replay-title">
            <h2 id="replay-title">Five real depegs, replayed</h2>
            <p className="lede">
              100,000 coins through each incident, hour by hour, under Coral's rules. A high line protects more in a
              collapse and costs more when the coin recovers. With the line at $0.90, Coral ended level with holding in the
              four depegs that recovered, and kept $77,217 through the UST collapse, where holding kept $15,707.
            </p>
            <Replay />
          </section>

          <section className="block" id="rules" aria-labelledby="rules-title">
            <h2 id="rules-title">What Coral checks before it acts</h2>
            <p className="lede">The wallet's contract enforces these rules. No keeper, oracle or server can skip them.</p>
            <ol className="rules">
              <li>
                <h3>Arm</h3>
                <p>Both price sources are fresh, agree within 1%, and put the coin at or below your line. Nothing moves yet.</p>
              </li>
              <li>
                <h3>Wait</h3>
                <p>The arm delay runs out, so one bad reading cannot trigger a swap. The clock starts at the latest time the arm could land.</p>
              </li>
              <li>
                <h3>Swap out</h3>
                <p>
                  Only that coin leaves, up to half the balance per window. You receive a healthy stablecoin at the cautious price,
                  less a discount that starts at 0.5% and grows to 3%.
                </p>
              </li>
              <li>
                <h3>Disarm</h3>
                <p>Both sources show the coin above your line again, and the swaps stop.</p>
              </li>
            </ol>
            <p className="after-rules">
              The cautious price values your coin at the higher of the two sources and the coin you receive at the lower one.
              The full rules and threat model are in the{" "}
              <a href="https://github.com/UEddy/Coral/blob/main/spec/coral.md">specification</a>.
            </p>
          </section>
        </main>

        <footer>
          <div>
            <h2>Coral</h2>
            <p>
              Hackathon code for the Cardano DevX Hackathon 2026. Unaudited, running on preprod only. Do not hold real value in it.
            </p>
            <p>
              <a href="https://github.com/UEddy/Coral">Source on GitHub</a>
            </p>
          </div>
          <div>
            <h2>Built with</h2>
            <ul>
              <li>ContractsLibrary: the smart wallet, Settings and withdraw-zero conventions Coral plugs into</li>
              <li>cardano-init, Aiken, MeshJS and Yaci DevKit</li>
              <li>Koios or Blockfrost for chain data; price histories from Coinbase, Bitstamp and CoinGecko</li>
            </ul>
          </div>
        </footer>
      </div>
    </>
  );
}
