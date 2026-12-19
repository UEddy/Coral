import { useCallback, useEffect, useRef, useState } from "react";

import { AddCoins } from "./AddCoins";
import { clock, deployment, loadSnapshot, providerName, recordedDepeg, type Snapshot } from "./chain";
import { Coins } from "./Coins";
import { useConnection } from "./connection";
import { Gauge } from "./Gauge";
import { GuardSetup } from "./GuardSetup";
import { isComplete, lastMine, type MySetup } from "./mine";
import { PREPROD_RUN } from "./preprodRun";
import { RealOracles } from "./RealOracles";
import { Replay } from "./Replay";
import { useReveal } from "./reveal";
import { Link, navigate, usePage } from "./route";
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
  const page = usePage();
  useReveal(page);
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
  // The app shows one step at a time: connect, then terms, then signing.
  const [appStep, setAppStep] = useState<"connect" | "terms" | "add">("connect");
  // Where the app goes once a wallet connects: the terms, or back to Add coins.
  const afterConnect = useRef<"terms" | "add">("terms");
  const [stage, setStage] = useState<"terms" | "sign">("terms");
  const spec = page === "app" && mine ? mine.spec : deployment.wallet;

  const refresh = useCallback(() => {
    loadSnapshot(spec)
      .then((s) => {
        setSnap(s);
        setError(null);
      })
      .catch((e) => setError((e as Error).message));
  }, [spec]);

  const onReady = useCallback((m: MySetup) => setMine(m), []);

  useEffect(() => {
    refresh();
    const id = setInterval(refresh, 30_000);
    return () => clearInterval(id);
  }, [refresh]);

  const { conn, installed, connect, error: connectError } = connection;
  const onApp = page === "app";
  const screen =
    appStep === "connect" && !conn ? "connect" : appStep === "add" && mine ? "add" : stage === "sign" ? "sign" : "terms";

  // Once a wallet connects, the app moves on to the terms (or back to Add coins).
  useEffect(() => {
    if (conn) setAppStep((s) => (s === "connect" ? afterConnect.current : s));
  }, [conn]);

  const openAddCoins = () => {
    setAppStep("add");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const leaveAddCoins = () => {
    afterConnect.current = "terms";
    setAppStep("terms");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  /** The header's Connect wallet: one wallet connects in place; otherwise the app's first step. */
  const connectWallet = () => {
    if (installed.length === 1) {
      connect(installed[0].id, installed[0].name);
      return;
    }
    setAppStep("connect");
    if (onApp) window.scrollTo({ top: 0, behavior: "smooth" });
    else navigate("/app");
  };

  // A shared link to a section (trycoral.vercel.app/#coins) lands on it once the page has rendered.
  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (id) requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView());
  }, []);

  useEffect(() => {
    document.title = onApp ? "Get started: Coral" : "Coral: depeg protection for Cardano stablecoins";
  }, [onApp]);

  const board = (
    <section className="gauges intro-board" aria-labelledby="board-title" aria-live="polite">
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
            Two feed keys took both USDA sources to $0.90: a keeper armed the wallet and swapped out 500, 250 and 125 USDA in
            three windows, each paid to the owner in USDM. A later crash to $0.40, below the owner's floor, armed it again and
            sold nothing. <a href="#run">See the transactions</a>.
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
              Ticks above the track show the Charli3-style source, ticks below the Orcfax-style one. Coral acts on the more
              cautious of the two.
            </p>
          )}
        </>
      )}
    </section>
  );

  return (
    <>
      <header className="topbar">
        <div className="topbar-inner">
          <Link className="wordmark" to="/" aria-label="Coral, home">
            <img src="/coral.svg" width={26} height={26} alt="" />
            Coral
          </Link>
          {!onApp && (
            <nav className="nav" aria-label="Sections">
              <a href="#rules">How it works</a>
              <a href="#run">Preprod run</a>
              <a href="#replay">Replay</a>
              <a href="#coins">Coins</a>
            </nav>
          )}
          <div className="topbar-status">
            <span className="net" title={`Cardano preprod, read through ${providerName}`}>
              <span className="net-dot" aria-hidden="true" />
              Preprod
            </span>
            {conn ? (
              <span className="account" title={conn.address}>
                {conn.name} {conn.address.slice(0, 9)}…{conn.address.slice(-4)}
              </span>
            ) : (
              <button type="button" className="button small" onClick={connectWallet}>
                Connect wallet
              </button>
            )}
          </div>
        </div>
      </header>

      {onApp ? (
        <main id="top" className="page page-app" key="app">
          <div className="flow">
            <h1 className="sr-only">Get started with Coral</h1>
            {screen !== "add" && (
              <ol className="stepper" aria-label="Progress">
                {(["connect", "terms", "sign"] as const).map((st, i) => {
                  const order = ["connect", "terms", "sign"].indexOf(screen);
                  const state = st === screen ? "current" : st === "connect" ? (conn ? "done" : "") : i < order ? "done" : "";
                  return (
                    <li key={st} className={state} aria-current={st === screen ? "step" : undefined}>
                      <span className="stepper-mark" aria-hidden="true" />
                      {st === "connect" ? "Connect" : st === "terms" ? "Terms" : "Sign"}
                    </li>
                  );
                })}
              </ol>
            )}

            {screen === "connect" && (
              <section className="panel focus-panel connect-screen" aria-labelledby="connect-title">
                <h2 id="connect-title" className="focus-title">
                  Connect a wallet
                </h2>
                <p className="focus-sub">Coral runs on Cardano preprod, with test ADA only.</p>
                {installed.length ? (
                  <div className="wallet-list">
                    {installed.map((w) => (
                      <button key={w.id} type="button" className="wallet-option" onClick={() => connect(w.id, w.name)}>
                        <span>{w.name}</span>
                        <span className="wallet-go">Connect</span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="focus-note">
                    No wallet in this browser yet. Install Eternl or Lace, set it to preprod, then reload this page.
                  </p>
                )}
                {connectError && <p className="status error">{connectError}</p>}
                <button type="button" className="link-button" onClick={() => setAppStep("terms")}>
                  Set your terms first
                </button>
              </section>
            )}

            <div hidden={screen === "connect" || screen === "add"}>
              <GuardSetup
                connection={connection}
                onReady={onReady}
                onStage={setStage}
                onConnectStep={() => setAppStep("connect")}
                onAddCoins={openAddCoins}
              />
            </div>

            {screen === "add" && mine && (
              <AddCoins
                connection={connection}
                setup={mine}
                onAdded={refresh}
                onBack={leaveAddCoins}
                onConnect={() => {
                  afterConnect.current = "add";
                  connectWallet();
                }}
              />
            )}

            {mine && screen === "sign" && (
              <section className="flow-after" aria-labelledby="mine-title">
                <h2 id="mine-title" className="flow-after-title">
                  Your guarded wallet
                </h2>
                <WalletPanel snap={snap} refresh={refresh} spec={spec} connection={connection} title="Holdings" />
              </section>
            )}

            <p className="flow-help">
              Need test funds? Use the{" "}
              <a href="https://docs.cardano.org/cardano-testnets/tools/faucet" target="_blank" rel="noreferrer">
                preprod faucet
              </a>{" "}
              for ADA, and ask for demo coins in a{" "}
              <a href="https://github.com/UEddy/Coral/issues" target="_blank" rel="noreferrer">
                GitHub issue
              </a>
              .
            </p>
          </div>
        </main>
      ) : (
        <main id="top" className="page page-landing" key="landing">
          <div className="hero-band">
            <div className="shell hero-wrap">
              <section className="hero intro" aria-labelledby="hero-title">
                <h1 id="hero-title">Your stablecoins step aside when they lose their peg.</h1>
                <p className="hero-sub">
                  Coral watches the stablecoins in your Cardano smart wallet. When two price sources both put one at or below
                  your line, a keeper can swap that coin out in limited amounts for a healthy one, paid to you in the same
                  transaction.
                </p>
                <div className="actions">
                  <Link className="button" to="/app">
                    Get started
                  </Link>
                  <a className="button quiet" href="#rules">
                    See how it works
                  </a>
                </div>
                <p className="disclosure">
                  Preprod testnet only. Unaudited hackathon code: do not hold real value in it. Read the{" "}
                  <a href="https://github.com/UEddy/Coral/blob/main/spec/coral.md">specification</a> or the{" "}
                  <a href="https://github.com/UEddy/Coral">source</a>.
                </p>
              </section>
              {board}
            </div>
          </div>

          <div className="shell">
            <section className="block" id="rules" aria-labelledby="rules-title">
              <div className="block-head" data-reveal>
                <h2 id="rules-title">What Coral checks before it acts</h2>
                <p className="lede">
                  The wallet's contract enforces these rules, so no keeper can skip them. If both price sources lied together,
                  your floor caps the damage: below it, Coral stops selling and leaves the decision to you.
                </p>
              </div>
              <ol className="rules" data-reveal>
                <li>
                  <h3>Arm</h3>
                  <p>
                    Both price sources, on readings no more than one window old, agree within 1% and put the coin at or below
                    your line. Nothing moves yet.
                  </p>
                </li>
                <li>
                  <h3>Wait</h3>
                  <p>
                    The arm delay runs out and the oracles publish again. A swap is priced only from readings made after the arm
                    and no more than one window old, so the reading that armed can never sell. The clock starts at the latest
                    time the arm could land.
                  </p>
                </li>
                <li className="acts">
                  <h3>Swap out</h3>
                  <p>
                    Only that coin leaves, up to half the balance per window, and only while both sources price it at or above
                    your floor (half your line in the demo, and never under a tenth of it). You receive a healthy stablecoin at
                    the cautious price, less a discount that starts at 0.5% and grows to 3%. The keeper also pays a protocol fee
                    on top (0.1% in the demo); your payout stays the same.
                  </p>
                </li>
                <li>
                  <h3>Disarm</h3>
                  <p>Both sources show the coin above your line again, on readings made after the arm, and the swaps stop.</p>
                </li>
              </ol>
              <div className="rules-after" data-reveal>
                <p className="after-rules">
                  The cautious price values your coin at the higher of the two sources and the coin you receive at the lower
                  one, never above $1. The full rules and threat model are in the{" "}
                  <a href="https://github.com/UEddy/Coral/blob/main/spec/coral.md">specification</a>.
                </p>
                <RealOracles />
              </div>
            </section>

            <section className="block" id="run" aria-labelledby="run-title">
              <div className="block-head" data-reveal>
                <h2 id="run-title">A depeg, run on preprod</h2>
                <p className="lede">
                  On 13 December two feed keys, one per price source, moved the demo USDA feeds, and a keeper with its own key
                  did the rest. Each keeper and owner transaction passed the guard on chain.
                </p>
              </div>
              <div data-reveal>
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
                              <a
                                key={h}
                                className="tx"
                                href={`https://preprod.cardanoscan.io/transaction/${h}`}
                                target="_blank"
                                rel="noreferrer"
                              >
                                {h.slice(0, 8)}…{h.slice(-4)}
                              </a>
                            ))}
                          </span>
                        </li>
                      ))}
                    </ol>
                  </details>
                ))}
              </div>
            </section>

            <section className="block" id="wallet" aria-labelledby="wallet-title">
              <div className="block-head" data-reveal>
                <h2 id="wallet-title">The demo wallet, live</h2>
                <p className="lede">
                  The wallet from that run, read from preprod now. Its owner can always withdraw. Anyone else can only arm,
                  disarm or swap, on the terms the contract checks.
                </p>
              </div>
              <div data-reveal>
                <WalletPanel snap={snap} refresh={refresh} spec={spec} connection={connection} title="Demo wallet on preprod" />
              </div>
            </section>

            <section className="block" id="replay" aria-labelledby="replay-title">
              <div className="block-head" data-reveal>
                <h2 id="replay-title">Five real depegs, replayed</h2>
                <p className="lede">
                  Each incident, hour by hour, under Coral's rules, sold into a pool the size of USDA's. Drag the line, pick an
                  incident, or switch to a deep market: the best case for a stop-loss.
                </p>
              </div>
              <div data-reveal>
                <Replay />
              </div>
            </section>

            <section className="block" id="coins" aria-labelledby="coins-title">
              <div className="block-head" data-reveal>
                <h2 id="coins-title">Which stablecoins Coral can guard</h2>
                <p className="lede">
                  An owner picks from a vetted list, not any token. A coin makes the list when two independent price sources the
                  guard can read publish it, its issuer is still issuing it, and a keeper has a pool deep enough to resell into.
                </p>
              </div>
              <div data-reveal>
                <Coins />
              </div>
            </section>

            <section className="block story" id="why" aria-labelledby="why-title">
              <div className="story-grid" data-reveal>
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

          <section className="cta-band" aria-labelledby="cta-title">
            <svg className="cta-wave" viewBox="0 0 1200 120" preserveAspectRatio="none" aria-hidden="true">
              <path d="M0 60 Q 150 20 300 60 T 600 60 T 900 60 T 1200 60 T 1500 60 T 1800 60 T 2100 60 T 2400 60 V 120 H 0 Z" />
              <path d="M0 70 Q 150 40 300 70 T 600 70 T 900 70 T 1200 70 T 1500 70 T 1800 70 T 2100 70 T 2400 70 V 120 H 0 Z" />
            </svg>
            <div className="shell cta-inner" data-reveal>
              <h2 id="cta-title">Set your own line on preprod.</h2>
              <p>Connect a preprod wallet, choose what to guard, and sign three transactions. Test ADA and demo coins only.</p>
              <div className="actions">
                <Link className="button on-dark" to="/app">
                  Get started
                </Link>
                <a className="button quiet on-dark" href="https://github.com/UEddy/Coral/blob/main/spec/coral.md">
                  Read the specification
                </a>
              </div>
            </div>
          </section>
        </main>
      )}

      <footer>
        {onApp ? (
          <div className="shell footer-inner">
            <span>Unaudited, preprod only. Do not hold real value in it.</span>
            <a href="https://github.com/UEddy/Coral">Source on GitHub</a>
          </div>
        ) : (
          <div className="shell footer-inner">
            <div>
              <h2>Coral</h2>
              <p>
                Hackathon code for the Cardano DevX Hackathon 2026. Unaudited, running on preprod only. Do not hold real value
                in it.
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
        )}
      </footer>
    </>
  );
}
