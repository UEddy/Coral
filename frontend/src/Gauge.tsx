import type { CSSProperties } from "react";

import { type GaugeData, toNum, usd } from "./chain";
import { gaugeVerdict } from "./words";

// A tide gauge for one coin. The water stands at the price the guard acts on:
// the higher source for a watched coin (both must reach the line), the lower
// for a haven (both must stay above it). The $1 peg and the line are marked on
// the scale; the two sources sit as small ticks above (Charli3-style) and below
// (Orcfax-style) the track. Built in HTML so its labels keep their size at any width.

export function Gauge({ g }: { g: GaugeData }) {
  const line = toNum(g.asset.threshold);
  const [a, b] = g.sources.map(toNum);
  const lo = Math.min(0.85, line - 0.04, a - 0.02, b - 0.02);
  const hi = Math.max(1.03, a + 0.01, b + 0.01);
  const pct = (p: number) => `${(((p - lo) / (hi - lo)) * 100).toFixed(2)}%`;
  const price = toNum(g.role === "watched" ? g.quorum.high : g.quorum.low);
  const below = g.role === "watched" && g.quorum.impaired;

  const { text: verdict, tone } = gaugeVerdict(g.role, g.quorum);

  const label = `${g.coin}: ${usd(a)} from the Charli3-style feed, ${usd(b)} from the Orcfax-style feed. Line ${usd(line, 2)}. ${verdict}.`;
  const at = (p: number): CSSProperties => ({ left: pct(p) });

  return (
    <div className={`gauge ${below ? "is-below" : ""}`}>
      <div className="gauge-head">
        <span className="gauge-coin">{g.coin}</span>
        <span className="role">{g.role === "haven" ? "pays out" : "watched"}</span>
        <span className="price">{usd(price)}</span>
      </div>
      <div className="track" role="img" aria-label={label}>
        <span className="tick a" style={at(a)} title={`Charli3-style feed ${usd(a)}`} />
        <span className="water" style={{ width: pct(price) }} />
        <span className="mark peg" style={at(1)} />
        <span className="mark line" style={at(line)} />
        <span className="tick b" style={at(b)} title={`Orcfax-style feed ${usd(b)}`} />
      </div>
      <div className="scale" aria-hidden="true">
        <span className="line-label" style={at(line)}>
          {g.role === "haven" ? "line" : "your line"} {usd(line, 2)}
        </span>
        <span className="peg-label" style={at(1)}>
          $1
        </span>
      </div>
      <div className={`verdict ${tone}`}>{verdict}</div>
    </div>
  );
}
