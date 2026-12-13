import { useEffect, useState } from "react";

import { armVerdict, type OracleReport, readPreprodOracles, toNumber } from "coral-off-chain";

import { ctx, deployment } from "./chain";

// What the real Charli3 and Orcfax outputs on preprod say now, read the way
// the guard reads a feed. Neither has a fresh reading, so the demo runs on
// mock feeds in the same layouts.
const maxAge = () => {
  const c = deployment.wallet?.config;
  return c ? Math.min(c.maxFeedAge, c.fillWindow) : 600_000;
};

export function RealOracles() {
  const [report, setReport] = useState<OracleReport | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    // A provider that cannot be reached returns no UTxOs rather than an
    // error, and both oracle addresses hold outputs, so nothing at all means
    // no answer.
    let answered = false;
    readPreprodOracles(async (a) => {
      const utxos = await ctx.provider.fetchAddressUTxOs(a);
      if (utxos.length > 0) answered = true;
      return utxos;
    })
      .then((r) => (answered ? setReport(r) : setFailed(true)))
      .catch(() => setFailed(true));
  }, []);

  const now = Date.now();
  return (
    <div className="real-oracles">
      <h3>The real oracles on preprod, right now</h3>
      <p>
        Read the way the guard reads a feed: the Charli3 ADA/USD output, and Orcfax facts found through its fact-statement pointer. The guard arms
        only on readings at most {Math.round(maxAge() / 60_000)} minutes old.
      </p>
      {failed && <p className="note">The chain provider did not answer; the readings are not shown.</p>}
      {!report && !failed && <p className="note">Reading the oracles…</p>}
      {report && (
        <ul>
          {report.readings.map((r) => (
            <li key={r.utxo}>
              <b>
                {r.source} {r.feed}
              </b>{" "}
              ${toNumber(r.reading.price).toFixed(4)}, published {new Date(r.reading.created).toISOString().slice(0, 10)}: {armVerdict(r.reading, now, maxAge())}
            </li>
          ))}
          {report.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
