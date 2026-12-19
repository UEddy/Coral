import { useCallback, useEffect, useState } from "react";

import { clock, deployment, loadSnapshot, providerName, recordedDepeg, type Snapshot } from "./chain";
import { Coins } from "./Coins";
import { useConnection } from "./connection";
import { Gauge } from "./Gauge";
import { GuardSetup } from "./GuardSetup";
import { isComplete, lastMine, type MySetup } from "./mine";
import { PREPROD_RUN } from "./preprodRun";
import { RealOracles } from "./RealOracles";
import { Replay } from "./Replay";
import { WalletPanel } from "./WalletPanel";

const RUN_AT = Date.UTC(2026, 11, 13, 9, 4);
const RUN_LABEL = "13 Dec depeg";

// The run had two phases: the depeg to $0.90, then the crash below the floor.
const SPLIT = Math.max(1, PREPROD_RUN.findIndex((r) => r.step.startsWith("USDA crashes to $0.40")));
const RUN_PHASES = [
  { title: "A depeg to $0.90: an arm, three swaps, a disarm, a withdrawal", steps: PREPROD_RUN.slice(0, SPLIT) },
  { title: "A crash below the floor: armed, sold nothing", steps: PREPROD_RUN.slice(SPLIT) },
];

export function App() {
  // On a phone both run phases start folded; on a wider screen the first is open.
  const [wide] = useState(() => typeof window === "undefined" || window.matchMedia("(min-width: 641px)").matches);
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The board opens on the depeg I ran on preprod; "Live" reads the feeds now.
  const [view, setView] = useState<"recorded" | "live">("recorded");
  const recorded = recordedDepeg(RUN_AT);
  const connection = useConnection();
  // A guarded wallet the visitor set up in this browser, shown beside the demo wallet.
  const [mine, setMine] = useState<MySetup | null>(() => {
    const m = lastMine();
    return isComplete(m) ? m : null;
  });
  const [shown, setShown] = useState<"demo" | "mine">("demo");
  const spec = shown === "mine" && mine ? mine.spec : deployment.wallet;

  const refresh = useCallback(() => {
    loadSnapshot(spec)
      .then((s) => {
        setSnap(s);
        setError(null);
      })
      .catch((e) => setError((e as Error).message));
  }, [spec]);

  const onReady = useCallback((m: MySetup) => {
    setMine(m);
    setShown("mine");
  }, []);

  useEffect(() => {
    refresh();
    const id = setInterval(refresh, 30_000);
    return () => clearInterval(id);
  }, [refresh]);

  const { conn, installed, connect } = connection;

  return (
    <>
      <header className="topbar">
        <div className="topbar-inner">
          <a className="wordmark" href="#top" aria-label="Coral, back to the top">
            <img src="/coral.svg" width={26} height={26} alt="" />
            Coral
          </a>
          <nav className="nav" aria-label="Sections">
            <a href="#rules">How it works</a>
            <a href="#run">Preprod run</a>
            <a href="#replay">Replay</a>
            <a href="#guard">Guard a wallet</a>
            <a href="#coins">Coins</a>
          </nav>
          <div className="topbar-status">
            <span className="net" title={`Cardano preprod, read through ${providerName}`}>
              <span className="net-dot" aria-hidden="true" />
              Preprod
            </span>
            {conn ? (
              <span className="account" title={conn.address}>
                {conn.name} {conn.address.slice(0, 9)}…{conn.address.slice(-4)}
              </span>
            ) : installed.length === 1 ? (
              <button type="button" className="button small" onClick={() => connect(installed[0].id, installed[0].name)}>
                Connect {installed[0].name}
              </button>
            ) : null}
          </div>
        </div>
      </header>

      <main id="top">
        <div className="hero-band">
          <div className="shell hero-wrap">
            <section className="hero" aria-labelledby="hero-title">
              <h1 id="hero-title">Your stablecoins step aside when they lose their peg.</h1>
              <p className="hero-sub">
                Coral watches the stablecoins in your Cardano smart wallet. When two price sources both put one at or below
                your line, a keeper can swap that coin out in limited amounts for a healthy one, paid to you in the same transaction.
              </p>
              <div className="actions">
                <a className="button" href="#guard">
                  Guard a wallet
                </a>
                <a className="button quiet" href="#run">
                  See the preprod run
                </a>
              </div>
              <p className="disclosure">
                Preprod testnet only. Unaudited hackathon code: do not hold real value in it. Read the{" "}
                <a href="https://github.com/UEddy/Coral/blob/main/spec/coral.md">specification</a> or the{" "}
                <a href="https://github.com/UEddy/Coral">source</a>.
              </p>
            </section>

            <section className="gauges" aria-labelledby="board-title" aria-live="polite">
              <div className="gauges-head">
                <h2 id="board-title">{view === "recorded" ? "During the preprod depeg" : "Demo feeds on preprod"}</h2>
                <div className="toggle on-dark" role="group" aria-label="Which prices to show">
                  <button type="button" aria-pressed={view === "recorded"} onClick={() => setView("recorded")}>
                    {RUN_LABEL}
                  </button>
                  <button type="button" aria-pressed={view === "live"} onClick={() => setView("live")}>
                    Live
                  </button>
                </div>
              </div>
              {view === "recorded" ? (
                <>
                  {recorded.map((g) => (
                    <Gauge key={g.coin} g={g} />
                  ))}
                  <p className="sources-key">
                    Two feed keys took both USDA sources to $0.90: a keeper armed the wallet and swapped out 500, 250 and
                    125 USDA in three windows, each paid to the owner in USDM. A later crash to $0.40, below the owner's
                    floor, armed it again and sold nothing. <a href="#run">See the transactions</a>.
                  </p>
                </>
              ) : (
                <>
                  <p className="live-line">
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
                  </p>
                  {!deployment.demo && <p className="note">The demo feeds are not deployed on preprod yet.</p>}
                  {error && <p className="status error">Could not read preprod: {error}</p>}
                  {snap?.gauges.map((g) => <Gauge key={g.coin} g={g} />)}
                  {snap && (
                    <p className="sources-key">
                      Ticks above the track show the Charli3-style source, ticks below the Orcfax-style one. Coral acts on the
                      more cautious of the two.
                    </p>
                  )}
                </>
              )}
            </section>
          </div>
        </div>

        <div className="shell">
          <section className="block" id="rules" aria-labelledby="rules-title">
            <div className="block-head">
              <h2 id="rules-title">What Coral checks before it acts</h2>
              <p className="lede">
                The wallet's contract enforces these rules, so no keeper can skip them. If both price sources lied together,
                your floor caps the damage: below it, Coral stops selling and leaves the decision to you.
              </p>
            </div>
            <ol className="rules">
              <li>
                <h3>Arm</h3>
                <p>Both price sources, on readings no more than one window old, agree within 1% and put the coin at or below your line. Nothing moves yet.</p>
              </li>
              <li>
                <h3>Wait</h3>
                <p>
                  The arm delay runs out and the oracles publish again. A swap is priced only from readings made after the arm and no more than one window old, so the reading that armed
                  can never sell. The clock starts at the latest time the arm could land.
                </p>
              </li>
              <li className="acts">
                <h3>Swap out</h3>
                <p>
                  Only that coin leaves, up to half the balance per window, and only while both sources price it at or above your floor
                  (half your line in the demo, and never under a tenth of it). You receive a healthy stablecoin at the cautious price,
                  less a discount that starts at 0.5% and grows to 3%. The keeper also pays a protocol fee on top (0.1% in the demo); your
                  payout stays the same.
                </p>
              </li>
              <li>
                <h3>Disarm</h3>
                <p>Both sources show the coin above your line again, on readings made after the arm, and the swaps stop.</p>
              </li>
            </ol>
            <div className="rules-after">
              <p className="after-rules">
                The cautious price values your coin at the higher of the two sources and the coin you receive at the lower one, never above $1.
                The full rules and threat model are in the{" "}
                <a href="https://github.com/UEddy/Coral/blob/main/spec/coral.md">specification</a>.
              </p>
              <RealOracles />
            </div>
          </section>

          <section className="block" id="run" aria-labelledby="run-title">
            <div className="block-head">
              <h2 id="run-title">A depeg, run on preprod</h2>
              <p className="lede">
                On 13 December two feed keys, one per price source, moved the demo USDA feeds, and a keeper with its own key
                did the rest. Each keeper and owner transaction passed the guard on chain.
              </p>
            </div>
            {RUN_PHASES.map((phase, i) => (
              <details key={phase.title} className="run-phase" open={i === 0 && wide}>
                <summary>
                  <strong>{phase.title}</strong> <span>{phase.steps.length} steps</span>
                </summary>
                <ol className="run">
                  {phase.steps.map((r) => (
                    <li key={r.tx} className={r.kind}>
                      <span className="who">{r.kind === "keeper" ? "Keeper" : r.kind === "owner" ? "Owner" : "Feeds"}</span>
                      <span className="what">
                        <strong>{r.step}</strong>
                        <span>{r.detail}</span>
                      </span>
                      <span className="txs">
                        {[r.tx, ...(r.tx2 ? [r.tx2] : [])].map((h) => (
                          <a key={h} className="tx" href={`https://preprod.cardanoscan.io/transaction/${h}`} target="_blank" rel="noreferrer">
                            {h.slice(0, 8)}…{h.slice(-4)}
                          </a>
                        ))}
                      </span>
                    </li>
                  ))}
                </ol>
              </details>
            ))}
          </section>

          <section className="block" id="replay" aria-labelledby="replay-title">
            <div className="block-head">
              <h2 id="replay-title">Five real depegs, replayed</h2>
              <p className="lede">
                Each incident, hour by hour, under Coral's rules, sold into a pool the size of USDA's. Drag the line, pick an
                incident, or switch to a deep market: the best case for a stop-loss.
              </p>
            </div>
            <Replay />
          </section>

          <section className="block" id="wallet" aria-labelledby="wallet-title">
            <div className="block-head">
              <h2 id="wallet-title">The guarded wallet</h2>
              <p className="lede">
                A contracts-library smart wallet with Coral registered as its spender. Its owner can always withdraw. Anyone
                else can only arm, disarm or swap, on the terms above.
              </p>
            </div>
            {mine && (
              <div className="toggle wallet-switch" role="group" aria-label="Which wallet to show">
                <button type="button" aria-pressed={shown === "demo"} onClick={() => setShown("demo")}>
                  Demo wallet
                </button>
                <button type="button" aria-pressed={shown === "mine"} onClick={() => setShown("mine")}>
                  Your wallet
                </button>
              </div>
            )}
            <WalletPanel
              snap={snap}
              refresh={refresh}
              spec={spec}
              connection={connection}
              title={shown === "mine" && mine ? "Your guarded wallet on preprod" : "Demo wallet on preprod"}
            />
          </section>

          <section className="block" id="guard" aria-labelledby="guard-title">
            <div className="block-head">
              <h2 id="guard-title">Guard a wallet of your own</h2>
              <p className="lede">
                Pick the coins, the line, the floor and the coin you want to be paid in, from the vetted preprod list. Then sign
                the transactions that create the wallet, with test ADA and demo coins only.
              </p>
            </div>
            <GuardSetup connection={connection} onReady={onReady} />
          </section>

          <section className="block" id="coins" aria-labelledby="coins-title">
            <div className="block-head">
              <h2 id="coins-title">Which stablecoins Coral can guard</h2>
              <p className="lede">
                An owner picks from a vetted list, not any token. A coin makes the list when two independent price sources the
                guard can read publish it, its issuer is still issuing it, and a keeper has a pool deep enough to resell into.
              </p>
            </div>
            <Coins />
          </section>

          <section className="block story" id="why" aria-labelledby="why-title">
            <div className="story-grid">
              <h2 id="why-title">Why I built it</h2>
              <div className="story-text">
                <p>
                  USDA fell to $0.945 in January 2026, DJED to $0.967 in November, and USDA dipped again this month. Each
                  time, holders had to decide alone, and fast, whether to sell.
                </p>
                <p>
                  Trading fast is a risk of its own. In November 2025 one trade through a $1.9 million USDA pool lost more
                  than $6 million to slippage.
                </p>
                <p>I found no automatic exit on chain, so Coral puts one inside the wallet.</p>
                <p>
                  <a href="https://github.com/UEddy/Coral/blob/main/STORY.md">Read the full story</a>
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
        </div>
      </main>

      <footer>
        <div className="shell footer-inner">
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
              <li>contracts-library: the smart wallet, Settings and withdraw-0 conventions Coral plugs into</li>
              <li>cardano-init, Aiken, MeshJS and Yaci DevKit</li>
              <li>Koios or Blockfrost for chain data; price histories from Coinbase, Bitstamp and CoinGecko</li>
            </ul>
          </div>
        </div>
      </footer>
    </>
  );
}
