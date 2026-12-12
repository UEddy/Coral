import { type GaugeData, toNum, usd } from "./chain";

// A tide gauge for one coin: the water stands at the price, the $1 peg and
// the owner's line are marked on the scale, and the two sources sit as ticks
// above (Charli3) and below (Orcfax) the waterline.

const W = 1000;
const H = 72;
const TRACK_Y = 30;
const TRACK_H = 14;

export function Gauge({ g }: { g: GaugeData }) {
  const line = toNum(g.asset.threshold);
  const [a, b] = g.sources.map(toNum);
  const lo = Math.min(0.85, line - 0.04, a - 0.02, b - 0.02);
  const hi = Math.max(1.03, a + 0.01, b + 0.01);
  const x = (p: number) => ((p - lo) / (hi - lo)) * W;
  const price = toNum(g.quorum.low);
  const below = g.role === "watched" && g.quorum.impaired;
  const water = below ? "var(--coral)" : "var(--water)";

  let verdict: string;
  let tone = "";
  if (!g.quorum.fresh) verdict = "A feed is out of date, so Coral waits";
  else if (!g.quorum.agree) verdict = "The two sources disagree, so Coral waits";
  else if (g.role === "haven") {
    verdict = g.quorum.healthy ? "Healthy on both sources: Coral can pay out in it" : "Below its floor: Coral will not pay out in it";
    tone = g.quorum.healthy ? "healthy" : "below";
  } else if (below) {
    verdict = "Below your line on both sources";
    tone = "below";
  } else if (g.quorum.recovered) verdict = "Above your line on both sources";
  else verdict = "One source is at or below your line";

  const label = `${g.coin}: ${usd(toNum(g.sources[0]))} on Charli3, ${usd(toNum(g.sources[1]))} on Orcfax. Line ${usd(line, 2)}. ${verdict}.`;

  return (
    <div className="gauge">
      <div className="coin">
        {g.coin}
        <small>{g.role === "haven" ? "Pays out in" : "Watched"}</small>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={label}>
        <rect x={0} y={TRACK_Y} width={W} height={TRACK_H} rx={7} fill="var(--shoal)" />
        <rect x={0} y={TRACK_Y} width={Math.max(0, x(price))} height={TRACK_H} rx={7} fill={water} />
        {/* the $1 peg */}
        <line x1={x(1)} x2={x(1)} y1={TRACK_Y - 8} y2={TRACK_Y + TRACK_H + 8} stroke="var(--ink)" strokeWidth={2} />
        <text x={x(1)} y={H} textAnchor="middle" fontSize={13} fill="var(--depth)">
          $1 peg
        </text>
        {/* the owner's line */}
        <line x1={x(line)} x2={x(line)} y1={TRACK_Y - 12} y2={TRACK_Y + TRACK_H + 12} stroke="var(--coral)" strokeWidth={4} />
        <text x={x(line)} y={H} textAnchor="middle" fontSize={13} fill="var(--coral-ink)" fontWeight={600}>
          {g.role === "haven" ? "floor" : "your line"} {usd(line, 2)}
        </text>
        {/* source ticks */}
        <path d={`M${x(a) - 7} 6 L${x(a) + 7} 6 L${x(a)} ${TRACK_Y - 3} Z`} fill="var(--ink)" />
        <path d={`M${x(b) - 7} ${TRACK_Y + TRACK_H + 24} L${x(b) + 7} ${TRACK_Y + TRACK_H + 24} L${x(b)} ${TRACK_Y + TRACK_H + 3} Z`} fill="var(--depth)" />
      </svg>
      <div>
        <div className="price">{usd(price)}</div>
        <div className={`verdict ${tone}`}>{verdict}</div>
      </div>
    </div>
  );
}
