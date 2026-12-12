import type { CSSProperties } from "react";

import { type GaugeData, toNum, usd } from "./chain";

// A tide gauge for one coin. The water stands at the cautious price; the $1
// peg and the owner's line are marked on the scale; the two sources sit as
// small ticks above (Charli3) and below (Orcfax) the track. Built in HTML so
// its labels keep their size at any width.

export function Gauge({ g }: { g: GaugeData }) {
  const line = toNum(g.asset.threshold);
  const [a, b] = g.sources.map(toNum);
  const lo = Math.min(0.85, line - 0.04, a - 0.02, b - 0.02);
  const hi = Math.max(1.03, a + 0.01, b + 0.01);
  const pct = (p: number) => `${(((p - lo) / (hi - lo)) * 100).toFixed(2)}%`;
  const price = toNum(g.quorum.low);
  const below = g.role === "watched" && g.quorum.impaired;

  let verdict: string;
  let tone = "";
  if (!g.quorum.fresh) verdict = "A feed is out of date, so Coral waits";
  else if (!g.quorum.agree) verdict = "The sources disagree, so Coral waits";
  else if (g.role === "haven") {
    verdict = g.quorum.healthy ? "Healthy: Coral pays out in it" : "Below its floor: Coral will not pay out in it";
    tone = g.quorum.healthy ? "healthy" : "below";
  } else if (below) {
    verdict = "Below your line on both sources";
    tone = "below";
  } else if (g.quorum.recovered) verdict = "Above your line on both sources";
  else verdict = "One source is at or below your line";

  const label = `${g.coin}: ${usd(a)} on Charli3, ${usd(b)} on Orcfax. ${g.role === "haven" ? "Floor" : "Line"} ${usd(line, 2)}. ${verdict}.`;
  const at = (p: number): CSSProperties => ({ left: pct(p) });

  return (
    <div className={`gauge ${below ? "is-below" : ""}`}>
      <div className="gauge-head">
        <span className="coin">{g.coin}</span>
        <span className="role">{g.role === "haven" ? "pays out" : "watched"}</span>
        <span className="price">{usd(price)}</span>
      </div>
      <div className="track" role="img" aria-label={label}>
        <span className="tick a" style={at(a)} title={`Charli3 ${usd(a)}`} />
        <span className="water" style={{ width: pct(price) }} />
        <span className="mark peg" style={at(1)} />
        <span className="mark line" style={at(line)} />
        <span className="tick b" style={at(b)} title={`Orcfax ${usd(b)}`} />
      </div>
      <div className="scale" aria-hidden="true">
        <span className="line-label" style={at(line)}>
          {g.role === "haven" ? "floor" : "your line"} {usd(line, 2)}
        </span>
        <span className="peg-label" style={at(1)}>
          $1
        </span>
      </div>
      <div className={`verdict ${tone}`}>{verdict}</div>
    </div>
  );
}
