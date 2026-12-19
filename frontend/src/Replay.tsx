import { useEffect, useMemo, useRef, useState } from "react";
import { INCIDENTS, REPLAY_PROFILE, SLIPPAGE_POOL, replay } from "coral-off-chain";

// Five real depegs, replayed hour by hour under Coral's own rules. The coral
// line on the price chart is draggable (or use the arrow keys on it): the
// replay reruns in the browser with the guard's arithmetic. The market and
// size controls put both selling strategies through a thin pool.

const PRICE_H_WIDE = 230;
const VALUE_H_WIDE = 200;
const PAD = { l: 52, r: 8, t: 12, b: 26 };
const MIN_LINE = 0.8;
const MAX_LINE = 0.99;

const HOLDINGS = [100_000, 1_000_000];
const short = (x: number) => (x >= 1_000_000 ? `$${x / 1_000_000}M` : `$${x / 1000}k`);

const money = (x: number) => `$${Math.round(x).toLocaleString("en-US")}`;
const day = (t: number) => new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
const year = (t: number) => new Date(t).getUTCFullYear();

function path(points: [number, number][]) {
  return points.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join("");
}

// The charts draw at their on-screen width, so labels keep their size on a phone.
function useWidth(fallback: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.max(280, Math.round(entry.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

export function Replay() {
  const [chartRef, W] = useWidth(900);
  const narrow = W < 560;
  const PRICE_H = narrow ? 260 : PRICE_H_WIDE;
  const VALUE_H = narrow ? 200 : VALUE_H_WIDE;
  // Open on the January 2026 USDA depeg: a Cardano coin, in a Cardano-sized pool.
  const [ix, setIx] = useState(Math.max(0, INCIDENTS.findIndex((s) => s.name === "usda-2026-01")));
  const [line, setLine] = useState(REPLAY_PROFILE.threshold);
  const [thin, setThin] = useState(true);
  const [holding, setHolding] = useState(HOLDINGS[0]);
  const series = INCIDENTS[ix];
  const result = useMemo(
    () => replay(series, holding, { ...REPLAY_PROFILE, threshold: line, pool: thin ? SLIPPAGE_POOL : undefined }),
    [series, line, thin, holding],
  );
  const pct = (v: number) => `${((100 * v) / holding).toFixed(1)}%`;
  const svgRef = useRef<SVGSVGElement>(null);

  const pts = series.points;
  const t0 = pts[0].t;
  const t1 = pts[pts.length - 1].t;
  const x = (t: number) => PAD.l + ((t - t0) / (t1 - t0)) * (W - PAD.l - PAD.r);

  const pMin = Math.min(MIN_LINE - 0.02, ...pts.map((p) => p.close));
  const pMax = Math.max(1.02, ...pts.map((p) => p.close));
  const py = (p: number) => PAD.t + (1 - (p - pMin) / (pMax - pMin)) * (PRICE_H - PAD.t - PAD.b);
  const fromY = (y: number) => pMin + (1 - (y - PAD.t) / (PRICE_H - PAD.t - PAD.b)) * (pMax - pMin);

  const vMax = Math.max(...result.curve.map((c) => Math.max(c[1], c[2], c[3])));
  // Zoom in when all three lines stay high (the recovered depegs), so their gaps show;
  // keep $0 in view when a line falls far (UST).
  const vLow = Math.min(...result.curve.map((c) => Math.min(c[1], c[2], c[3])));
  const step = holding / 20;
  const vMin = vLow > 0.6 * vMax ? Math.floor(vLow / step) * step : 0;
  const vy = (v: number) => PAD.t + (1 - (v - vMin) / (vMax - vMin)) * (VALUE_H - PAD.t - PAD.b);

  const clampLine = (v: number) => Math.round(Math.min(MAX_LINE, Math.max(MIN_LINE, v)) * 100) / 100;

  const drag = (e: React.PointerEvent) => {
    const svg = svgRef.current;
    if (!svg) return;
    const box = svg.getBoundingClientRect();
    const y = ((e.clientY - box.top) / box.height) * PRICE_H;
    setLine(clampLine(fromY(y)));
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowUp" || e.key === "ArrowRight") setLine((v) => clampLine(v + 0.01));
    else if (e.key === "ArrowDown" || e.key === "ArrowLeft") setLine((v) => clampLine(v - 0.01));
    else return;
    e.preventDefault();
  };

  const evacs = result.coral.actions.filter((a) => a.kind === "evacuate");
  const priceTicks = [pMin, (pMin + pMax) / 2, pMax].map((p) => Math.round(p * 100) / 100);
  const valueTicks = [vMin, (vMin + vMax) / 2, vMax];

  return (
    <div>
      <div className="incidents" role="group" aria-label="Choose an incident">
        {INCIDENTS.map((s, i) => (
          <button key={s.name} type="button" className="incident" aria-pressed={i === ix} onClick={() => setIx(i)}>
            {s.title.split(",")[0]}
            <small>
              {day(s.points[0].t)} {year(s.points[0].t)}, low ${Math.min(...s.points.map((p) => p.low)).toFixed(3)}
            </small>
          </button>
        ))}
      </div>

      <div className="replay-options">
        <div className="toggle" role="group" aria-label="Where the coins are sold">
          <button type="button" aria-pressed={thin} onClick={() => setThin(true)}>
            Thin pool, ${(SLIPPAGE_POOL.tvlUsd / 1e6).toFixed(1)}M
          </button>
          <button type="button" aria-pressed={!thin} onClick={() => setThin(false)}>
            Deep market, no slippage
          </button>
        </div>
        <div className="toggle" role="group" aria-label="Holding size">
          {HOLDINGS.map((h) => (
            <button key={h} type="button" aria-pressed={holding === h} onClick={() => setHolding(h)}>
              {short(h)} held
            </button>
          ))}
        </div>
      </div>

      <div className="chart" ref={chartRef}>
        <p className="chart-title">
          {series.title}: price, with your depeg line at ${line.toFixed(2)}. Drag the line, or focus it and use the arrow keys.
        </p>
        <svg
          ref={svgRef}
          viewBox={`0 0 ${W} ${PRICE_H}`}
          role="img"
          aria-label={`${series.title}: price from $${pts[0].close.toFixed(3)} to $${result.finalPrice.toFixed(3)}, low $${result.minPrice.toFixed(3)}.`}
          onPointerMove={(e) => e.buttons === 1 && drag(e)}
        >
          {priceTicks.map((p) => (
            <g key={p}>
              <line x1={PAD.l} x2={W - PAD.r} y1={py(p)} y2={py(p)} stroke="var(--mist)" />
              <text x={PAD.l - 8} y={py(p) + 4} textAnchor="end" fontSize={12} fill="var(--depth)">
                ${p.toFixed(2)}
              </text>
            </g>
          ))}
          <text x={PAD.l} y={PRICE_H - 6} fontSize={12} fill="var(--depth)">
            {day(t0)}
          </text>
          <text x={W - PAD.r} y={PRICE_H - 6} textAnchor="end" fontSize={12} fill="var(--depth)">
            {day(t1)}
          </text>
          <path d={path(pts.map((p) => [x(p.t), py(p.close)]))} fill="none" stroke="var(--ink)" strokeWidth={2} />
          {evacs.map((a) => (
            <circle key={a.t} cx={x(a.t)} cy={py(a.price)} r={narrow ? 2.5 : 4} fill="var(--kelp)">
              <title>
                {day(a.t)}: swapped {Math.round(a.take ?? 0).toLocaleString("en-US")} out at ${a.price.toFixed(3)}
              </title>
            </circle>
          ))}
          <g
            className="handle"
            tabIndex={0}
            role="slider"
            aria-label="Depeg line"
            aria-valuemin={MIN_LINE}
            aria-valuemax={MAX_LINE}
            aria-valuenow={line}
            aria-valuetext={`$${line.toFixed(2)}`}
            onKeyDown={onKey}
            onPointerDown={(e) => {
              (e.target as Element).setPointerCapture?.(e.pointerId);
              drag(e);
            }}
            onPointerMove={(e) => e.buttons === 1 && drag(e)}
          >
            <rect x={PAD.l} y={py(line) - 12} width={W - PAD.l - PAD.r} height={24} fill="transparent" />
            <line x1={PAD.l} x2={W - PAD.r} y1={py(line)} y2={py(line)} stroke="var(--ink)" strokeWidth={2} strokeDasharray="7 5" />
            <rect x={W - PAD.r - 104} y={py(line) - 13} width={104} height={26} rx={8} fill="var(--ink)" />
            <text x={W - PAD.r - 52} y={py(line) + 5} textAnchor="middle" fontSize={13} fontWeight={600} fill="#fff">
              line ${line.toFixed(2)}
            </text>
          </g>
        </svg>
      </div>

      <div className="outcomes" aria-live="polite">
        <div className="outcome">
          <div className="label">Hold</div>
          <div className="value">{money(result.hold.final)}</div>
          <div className="pct">{pct(result.hold.final)} of the start</div>
          <div className="note">lowest {money(result.hold.trough)}</div>
        </div>
        <div className="outcome stop">
          <div className="label">Sell all at the line{thin ? ", one swap" : ", no slippage"}</div>
          <div className="value">{money(result.stopLoss.final)}</div>
          <div className="pct">{pct(result.stopLoss.final)} of the start</div>
          <div className="note">
            {result.stopLoss.soldAt
              ? thin
                ? `line hit at $${result.stopLoss.soldAt.toFixed(3)}, filled at $${(result.stopLoss.fillPrice ?? 0).toFixed(3)}`
                : `sold at $${result.stopLoss.soldAt.toFixed(3)}`
              : "never triggered"}
          </div>
        </div>
        <div className="outcome coral-strategy">
          <div className="label">Coral</div>
          <div className="value">{money(result.coral.final)}</div>
          <div className="pct">{pct(result.coral.final)} of the start</div>
          <div className="note">
            {evacs.length
              ? `swapped ${Math.round(result.coral.evacuated).toLocaleString("en-US")} out at $${result.coral.averagePrice.toFixed(3)} on average`
              : "never swapped"}
          </div>
        </div>
      </div>

      <div className="chart">
        <p className="chart-title">Value of {holding.toLocaleString("en-US")} coins through the incident</p>
        <svg viewBox={`0 0 ${W} ${VALUE_H}`} role="img" aria-label={`End values: hold ${money(result.hold.final)}, sell at the line ${money(result.stopLoss.final)}, Coral ${money(result.coral.final)}.`}>
          {valueTicks.map((v) => (
            <g key={v}>
              <line x1={PAD.l} x2={W - PAD.r} y1={vy(v)} y2={vy(v)} stroke="var(--mist)" />
              <text x={PAD.l - 8} y={vy(v) + 4} textAnchor="end" fontSize={12} fill="var(--depth)">
                {v >= 1000 ? `$${Math.round(v / 1000)}k` : "$0"}
              </text>
            </g>
          ))}
          <path d={path(result.curve.map((c) => [x(c[0]), vy(c[1])]))} fill="none" stroke="var(--depth)" strokeWidth={2} />
          <path d={path(result.curve.map((c) => [x(c[0]), vy(c[2])]))} fill="none" stroke="var(--ink)" strokeWidth={2} strokeDasharray="6 5" />
          <path d={path(result.curve.map((c) => [x(c[0]), vy(c[3])]))} fill="none" stroke="var(--kelp)" strokeWidth={3} />
        </svg>
      </div>
      <p className="note">
        Source: {series.source}. Assumes both price sources report this price, a keeper takes each allowed swap, and the
        coin you receive holds $1.{" "}
        {thin
          ? `In the thin pool, the stop-loss sells the whole balance in one swap into a constant-product pool holding $${(SLIPPAGE_POOL.tvlUsd / 1e6).toFixed(1)}M at $1 with a ${SLIPPAGE_POOL.feeBps / 100}% fee. Coral's keeper takes only what it can resell there within its discount, so a thin pool slows Coral down instead of costing you. The pool's price returns to the market between hours.`
          : "Here the stop-loss sells the whole position at once with no slippage, the best case for it."}
      </p>
    </div>
  );
}
