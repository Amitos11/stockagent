"use client";

import { useEffect, useRef, useState } from "react";
import type { Snapshot, TrackPoint } from "@/lib/trackRecord";
import { fmtDay, fmtPrice } from "@/lib/formatters";

// Checked together for contrast and color blindness on the dark background.
const SERIES = [
  { key: "top10", name: "Weekly Top 10", color: "#8b7cf6" },
  { key: "sp500", name: "S&P 500", color: "#0ea5a3" },
  { key: "ta125", name: "TA-125", color: "#c98500" },
] as const;

const pct = (v: number) => `${v > 0 ? "+" : ""}${(v * 100).toFixed(1)}%`;

const H = 240, PAD = { top: 12, right: 14, bottom: 26, left: 48 };

/** About four round steps that cover the data and zero. */
function ticks(lo: number, hi: number): number[] {
  const raw = Math.max(hi - lo, 0.01) / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw)!;
  const first = Math.floor(lo / step), last = Math.ceil(hi / step);
  return Array.from({ length: last - first + 1 }, (_, i) => (first + i) * step);
}

function Chart({ points }: { points: TrackPoint[] }) {
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  const [at, setAt] = useState<number | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const values = points.flatMap((p) => SERIES.map((s) => p[s.key]));
  const ys = ticks(Math.min(0, ...values), Math.max(0, ...values));
  const [lo, hi] = [ys[0], ys[ys.length - 1]];
  const t = points.map((p) => Date.parse(p.date));
  const x = (i: number) => PAD.left + ((t[i] - t[0]) / (t[t.length - 1] - t[0])) * (w - PAD.left - PAD.right);
  const y = (v: number) => PAD.top + ((hi - v) / (hi - lo)) * (H - PAD.top - PAD.bottom);
  const lastI = points.length - 1;
  const digits = ys[1] - ys[0] < 0.01 ? 1 : 0;

  const nearest = (clientX: number) => {
    const px = clientX - box.current!.getBoundingClientRect().left;
    setAt(points.reduce((best, _, i) => (Math.abs(x(i) - px) < Math.abs(x(best) - px) ? i : best), 0));
  };

  return (
    <div
      ref={box} className="tr-chart" tabIndex={0} role="group"
      aria-label="Cumulative return chart. Use the arrow keys to read each week; the same numbers are in the table below."
      onPointerMove={(e) => nearest(e.clientX)} onPointerDown={(e) => nearest(e.clientX)} onPointerLeave={() => setAt(null)}
      onFocus={() => setAt((i) => i ?? lastI)} onBlur={() => setAt(null)}
      onKeyDown={(e) => {
        const d = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
        if (d) { e.preventDefault(); setAt((i) => Math.min(lastI, Math.max(0, (i ?? lastI) + d))); }
      }}
    >
      {w > 0 ? (
        <svg width={w} height={H} aria-hidden="true">
          {ys.map((v) => (
            <g key={v}>
              <line x1={PAD.left} x2={w - PAD.right} y1={y(v)} y2={y(v)} stroke={Math.abs(v) < 1e-9 ? "rgba(255,255,255,.28)" : "rgba(255,255,255,.08)"} />
              <text x={PAD.left - 8} y={y(v) + 4} textAnchor="end" className="tr-axis">{(v * 100).toFixed(digits)}%</text>
            </g>
          ))}
          <text x={PAD.left} y={H - 6} className="tr-axis">{fmtDay(points[0].date)}</text>
          <text x={w - PAD.right} y={H - 6} textAnchor="end" className="tr-axis">{fmtDay(points[lastI].date)}</text>
          {at != null ? <line x1={x(at)} x2={x(at)} y1={PAD.top} y2={H - PAD.bottom} stroke="rgba(255,255,255,.35)" /> : null}
          {/* Drawn last to first, so the Top 10 line is on top. */}
          {[...SERIES].reverse().map((s) => (
            <g key={s.key}>
              <polyline
                points={points.map((p, i) => `${x(i)},${y(p[s.key])}`).join(" ")}
                fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round"
              />
              <circle cx={x(at ?? lastI)} cy={y(points[at ?? lastI][s.key])} r={4.5} fill={s.color} stroke="#0d0f20" strokeWidth={2} />
            </g>
          ))}
        </svg>
      ) : null}
      {at != null && w > 0 ? (
        <div className="tr-tip" style={x(at) > w / 2 ? { right: w - x(at) + 12 } : { left: x(at) + 12 }}>
          <span className="tr-tip-date">{fmtDay(points[at].date)}</span>
          {SERIES.map((s) => (
            <span key={s.key} className="tr-tip-row">
              <i style={{ background: s.color }} /><b className="num">{pct(points[at][s.key])}</b> {s.name}
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** How the weekly Top 10 has done against the S&P 500 and the TA-125. */
export function TrackRecord() {
  const [data, setData] = useState<{ points: TrackPoint[]; basket: Snapshot | null } | "error" | null>(null);
  useEffect(() => {
    fetch("/api/track-record")
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then(setData)
      .catch(() => setData("error"));
  }, []);
  if (!data) return null;

  const points = data === "error" ? [] : data.points;
  const basket = data === "error" ? null : data.basket;
  const last = points.at(-1);

  return (
    <section className="track glass depth-1" aria-labelledby="track-title">
      <h2 id="track-title" className="panel-title">Track record</h2>
      <p className="track-text">
        Every Saturday the ten highest scores, with the default weights, are recorded with their closing prices. This is how
        those baskets have done, in equal parts and swapped for the new Top 10 each week.
      </p>

      {data === "error" ? (
        <p className="track-text">The track record couldn&apos;t load. Reload the page to try again.</p>
      ) : !last || !basket ? (
        <p className="track-text"><b>No snapshots yet.</b> The first one is recorded on Saturday.</p>
      ) : (
        <>
          <ul className="track-stats">
            {SERIES.map((s) => (
              <li key={s.key}>
                <span><i style={{ background: s.color }} />{s.name}</span>
                <b>{points.length > 1 ? pct(last[s.key]) : "0%"}</b>
              </li>
            ))}
          </ul>
          {points.length > 1 ? (
            <>
              <Chart points={points} />
              <details className="track-more">
                <summary>All weeks</summary>
                <table className="track-table">
                  <thead><tr><th>Date</th>{SERIES.map((s) => <th key={s.key}>{s.name}</th>)}</tr></thead>
                  <tbody>
                    {[...points].reverse().map((p) => (
                      <tr key={p.date}><td>{fmtDay(p.date)}</td>{SERIES.map((s) => <td key={s.key} className="num">{pct(p[s.key])}</td>)}</tr>
                    ))}
                  </tbody>
                </table>
              </details>
            </>
          ) : (
            <p className="track-text">Tracking started on {fmtDay(last.date)}. The first result appears after the next weekly snapshot.</p>
          )}
          <details className="track-more">
            <summary>Basket recorded on {fmtDay(basket.date)}</summary>
            <table className="track-table">
              <thead><tr><th>Stock</th><th>Score</th><th>Price</th></tr></thead>
              <tbody>
                {basket.picks.map((p) => (
                  <tr key={p.symbol}>
                    <td><b className="num">{p.symbol}</b> <span className="track-name">{p.name}</span></td>
                    <td className="num">{p.score.toFixed(0)}</td>
                    <td className="num">{fmtPrice(p.price, p.symbol, p.currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        </>
      )}
      <p className="track-legal">
        Hypothetical, before costs and taxes. Dividends aren&apos;t included, and each stock and index is measured in its own
        currency. Past results don&apos;t predict future ones.
      </p>
    </section>
  );
}
