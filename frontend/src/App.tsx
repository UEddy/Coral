import { useCallback, useEffect, useState } from "react";

import { clock, deployment, loadSnapshot, providerName, type Snapshot } from "./chain";
import { Gauge } from "./Gauge";
import { PREPROD_RUN } from "./preprodRun";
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
          <div className="hero-wrap">
            <section className="hero" aria-labelledby="hero-title">
              <h1 id="hero-title">Your stablecoins step aside when they lose their peg.</h1>
              <p>
                Coral watches the stablecoins in your Cardano smart wallet. When two price sources both put one below your
                line, it swaps that coin out in limited amounts for a healthy one, paid to you in the same transaction.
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

            <section className="gauges" aria-labelledby="board-title" aria-live="polite">
              <div className="gauges-head">
                <h2 id="board-title">Demo feeds on preprod</h2>
                <span>
                  {snap && deployment.demo && !error ? (
                    <>
                      <span className="live-dot" aria-hidden="true" />
                      Updated {clock(snap.gauges[0]?.updated ?? snap.now)}
                    </>
                  ) : deployment.demo && !error ? (
                    "Reading the feeds…"
                  ) : (
                    ""
                  )}
                </span>
              </div>
              {!deployment.demo && <p className="note">The demo feeds are not deployed on preprod yet.</p>}
              {error && <p className="status error">Could not read preprod: {error}</p>}
              {snap?.gauges.map((g) => <Gauge key={g.coin} g={g} />)}
              {snap && (
                <p className="sources-key">
                  Ticks above the track show the Charli3-style source, ticks below the Orcfax-style one. Coral acts on the
                  more cautious of the two.
                </p>
              )}
            </section>
          </div>

          <section className="block story" id="why" aria-labelledby="why-title">
            <h2 id="why-title">Why we built it</h2>
            <div className="story-grid">
              <div className="story-text">
                <p>
                  Cardano's stablecoins have slipped off their peg several times. USDA fell to $0.945 in January 2026, DJED
                  to $0.967 in November, and USDA dipped again this month. Each recovered, and each was a day when holders had
                  to decide, quickly and alone, whether to sell.
                </p>
                <p>
                  Selling in a hurry has its own cost. In November 2025 a holder swapped into USDA through a pool of about $1.9
                  million and lost more than $6 million to slippage. With roughly $57 million in Cardano stablecoins in total, one
                  large exit can do more damage than the depeg it runs from.
                </p>
                <p>
                  We found no automatic way out on chain. Coral puts one inside the wallet: leave early, in slices, at a price two
                  sources agree on, and get paid in the same transaction.
                </p>
                <p>
                  <a href="https://github.com/UEddy/Coral/blob/main/STORY.md">The full story</a>
                </p>
              </div>
              <figure className="reef">
                <img src="/coral-mark-bare.svg" alt="" width={220} height={204} />
                <figcaption>
                  A reef breaks a wave before it reaches the shore. Reefs take out about 97% of a wave's energy (Ferrario et
                  al., 2014). Coral does that for a balance.
                </figcaption>
              </figure>
            </div>
          </section>

          <section className="block" id="wallet" aria-labelledby="wallet-title">
            <h2 id="wallet-title">The guarded wallet</h2>
            <p className="lede">
              A contracts-library smart wallet with Coral registered as its spender. Its owner can always withdraw. Anyone
              else can only arm, disarm or swap, on the terms below.
            </p>
            <WalletPanel snap={snap} refresh={refresh} />
          </section>

          <section className="block" id="run" aria-labelledby="run-title">
            <h2 id="run-title">A depeg, run on preprod</h2>
            <p className="lede">
              On 12 December we pushed the demo USDA feeds to $0.90 and let the public keeper work. These are the
              transactions, in order. Each one passed the guard on chain.
            </p>
            <ol className="run">
              {PREPROD_RUN.map((r) => (
                <li key={r.tx} className={r.kind}>
                  <span className="who">{r.kind === "keeper" ? "Keeper" : r.kind === "owner" ? "Owner" : "Feeds"}</span>
                  <span className="what">
                    <strong>{r.step}</strong>
                    <span>{r.detail}</span>
                  </span>
                  <a className="tx" href={`https://preprod.cardanoscan.io/transaction/${r.tx}`} target="_blank" rel="noreferrer">
                    {r.tx.slice(0, 8)}…{r.tx.slice(-4)}
                  </a>
                </li>
              ))}
            </ol>
          </section>

          <section className="block" id="replay" aria-labelledby="replay-title">
            <h2 id="replay-title">Five real depegs, replayed</h2>
            <p className="lede">
              Each incident, hour by hour, under Coral's rules, sold into a pool the size of USDA's. Selling 100,000
              coins in one swap there filled at $0.84 to $0.88. Coral sells in slices a keeper can resell, and ended ahead
              of that sale in four of the five incidents, and in all five at $1M. Switch to a deep market for the best
              case for a stop-loss, or drag the line.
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
