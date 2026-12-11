"use client";

import { useRef, useEffect, useState } from "react";
import type { StockRow, ScanWeights } from "@/lib/types";
import { PILLARS } from "@/lib/pillars";
import { scoreParts } from "@/lib/scoring";
import { riskFlags, healthTier, dimTier } from "@/lib/signals";
import type { RiskFlag, HealthTier } from "@/lib/signals";

/* ── Tilt glass card ─────────────────────────────────────────────────────── */
interface TiltCardProps {
  children: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
  disabled?: boolean;
  onClick?: () => void;
}
export function TiltCard({ children, className = "", style, disabled, onClick }: TiltCardProps) {
  const ref = useRef<HTMLDivElement>(null);

  const onMove = (e: React.MouseEvent) => {
    if (disabled) return;
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width - 0.5;
    const py = (e.clientY - r.top) / r.height - 0.5;
    el.style.transform = `perspective(900px) rotateX(${(-py * 4).toFixed(2)}deg) rotateY(${(px * 5).toFixed(2)}deg) translateY(-2px)`;
    el.style.setProperty("--mx", px * 100 + 50 + "%");
    el.style.setProperty("--my", py * 100 + 50 + "%");
  };
  const onLeave = () => {
    const el = ref.current;
    if (el) el.style.transform = "";
  };

  return (
    <div
      ref={ref}
      className={`glass tilt-card ${className}`}
      style={style}
      onMouseMove={onMove}
      onMouseLeave={onLeave}
      onClick={onClick}
    >
      <div className="tilt-sheen" aria-hidden="true" />
      {children}
    </div>
  );
}

/* ── Company logo (FMP image-stock, no API key needed) ───────────────────── */
export function CompanyLogo({ symbol, sector, size = 26 }: { symbol: string; sector?: string; size?: number }) {
  const [failed, setFailed] = useState(false);
  void sector; // kept in the signature for callers; the fallback is neutral now

  if (failed) {
    return (
      <span
        className="company-logo-fallback"
        style={{ width: size, height: size }}
        aria-hidden="true"
      >
        {symbol.charAt(0)}
      </span>
    );
  }
  return (
    <img
      className="company-logo"
      src={`https://financialmodelingprep.com/image-stock/${symbol}.png`}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      onError={() => setFailed(true)}
    />
  );
}

/* ── Sector chip ─────────────────────────────────────────────────────────── */
// Neutral on purpose: saturated colour is reserved for the five pillars, and a
// violet "Tech" chip next to a violet "Profitability" arc would read as related.
export function SectorChip({ sector }: { sector?: string }) {
  return (
    <span className="sector-chip">
      {sector ?? "—"}
    </span>
  );
}

/* ── Score pill ──────────────────────────────────────────────────────────── */
export function ScorePill({ score }: { score: number }) {
  const c = score >= 75 ? "#34d399" : score >= 55 ? "#22d3ee" : score >= 40 ? "#fbbf24" : "#f87171";
  return (
    <span
      className="score-pill"
      style={{ color: c, background: c + "14", boxShadow: `inset 0 0 0 1px ${c}40` }}
    >
      {Math.round(score)}
    </span>
  );
}

/* ── Score bar ───────────────────────────────────────────────────────────── */
export function ScoreBar({ score }: { score: number }) {
  const c = score >= 75 ? "#34d399" : score >= 55 ? "#22d3ee" : score >= 40 ? "#fbbf24" : "#f87171";
  return (
    <span className="score-bar-track">
      <span
        className="score-bar-fill"
        style={{
          width: Math.round(score) + "%",
          background: `linear-gradient(90deg, ${c}66, ${c})`,
          boxShadow: `0 0 8px ${c}55`,
        }}
      />
    </span>
  );
}

/* ── Day change ──────────────────────────────────────────────────────────── */
export function DayChange({ value }: { value?: number | null }) {
  if (value == null) return <span className="num dim">—</span>;
  const up = value >= 0;
  return (
    <span className={`num daychange ${up ? "pos" : "neg"}`}>
      <svg
        width="8"
        height="8"
        viewBox="0 0 8 8"
        style={{ transform: up ? "none" : "rotate(180deg)" }}
      >
        <path d="M4 1l3 5H1z" fill="currentColor" />
      </svg>
      {Math.abs(value).toFixed(2)}%
    </span>
  );
}

/* ── Count-up number ─────────────────────────────────────────────────────── */
export function CountUp({ value, decimals = 0, duration = 700 }: { value: number; decimals?: number; duration?: number }) {
  const [disp, setDisp] = useState(value);
  const prev = useRef(value);

  useEffect(() => {
    const from = prev.current;
    const to = value;
    prev.current = value;
    if (from === to) return;
    let raf: number;
    let t0: number | null = null;
    const step = (t: number) => {
      if (!t0) t0 = t;
      const k = Math.min(1, (t - t0) / duration);
      const e = 1 - Math.pow(1 - k, 3);
      setDisp(from + (to - from) * e);
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, duration]);

  return <span>{disp.toFixed(decimals)}</span>;
}

/* ── Watch star ──────────────────────────────────────────────────────────── */
export function WatchStar({ on, onToggle, size = 15 }: { on: boolean; onToggle: () => void; size?: number }) {
  return (
    <button
      className={`watch-star${on ? " on" : ""}`}
      aria-pressed={on}
      aria-label={on ? "Remove from watchlist" : "Add to watchlist"}
      onClick={(e) => { e.stopPropagation(); onToggle(); }}
    >
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill={on ? "currentColor" : "none"}
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      >
        <path d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.5L12 17.3l-5.9 3.2 1.3-6.5L2.5 9.4l6.6-.8z" />
      </svg>
    </button>
  );
}

/* ── 3-month price move (from the scan's daily-close history) ─────────── */
export function Momentum({ value }: { value?: number | null }) {
  if (value == null) return <span className="num dim">—</span>;
  const up = value >= 0;
  return (
    <span className={`num move ${up ? "pos" : "neg"}`}>
      {up ? "+" : "−"}{Math.abs(value * 100).toFixed(1)}%
    </span>
  );
}

/* ── Risk badge with hover popover ──────────────────────────────────────── */
export function RiskBadge({
  stock,
  sectorPEMap,
  compact = false,
}: {
  stock: StockRow;
  sectorPEMap: Record<string, number>;
  compact?: boolean;
}) {
  const flags: RiskFlag[] = riskFlags(stock, sectorPEMap);
  if (!flags.length) return compact ? null : <span className="risk-none">—</span>;
  const sev = Math.max(...flags.map((f) => f.sev)) as 1 | 2;
  const c = sev === 2 ? "#f87171" : "#fbbf24";
  return (
    <span
      className="risk-badge"
      style={{ color: c, borderColor: c + "45", background: c + "12" }}
      tabIndex={0}
      aria-label={`${flags.length} risk flags`}
    >
      <svg width="9" height="11" viewBox="0 0 9 11" fill="currentColor">
        <path d="M0.5 0.5h1v10h-1zM2 1h6.5l-1.8 2.2L8.5 5.5H2z" />
      </svg>
      {flags.length}
      <span className="risk-pop glass depth-3" role="tooltip">
        <span className="risk-pop-title">Exit watch · {flags.length} flag{flags.length > 1 ? "s" : ""}</span>
        {flags.map((f) => (
          <span key={f.label} className="risk-pop-row">
            <span className="risk-dot" style={{ background: f.sev === 2 ? "#f87171" : "#fbbf24" }} />
            <span>
              <b>{f.label}</b>
              <br />
              <span className="risk-pop-detail num">{f.detail}</span>
            </span>
          </span>
        ))}
      </span>
    </span>
  );
}

/* ── Financial-health rating dot (green/amber/red) ───────────────────────── */
export function HealthDot({ stock, showLabel = false }: { stock: StockRow; showLabel?: boolean }) {
  const tier: HealthTier = healthTier(stock);
  if (tier.level === "unknown" && !showLabel) return null;
  return (
    <span
      className="health-dot-wrap"
      title={`Financial health: ${tier.label}${tier.detail ? ` — ${tier.detail}` : ""}`}
    >
      <span className="health-dot" style={{ background: tier.color, boxShadow: `0 0 6px ${tier.color}` }} />
      {showLabel ? <span className="health-label num" style={{ color: tier.color }}>{tier.label}</span> : null}
    </span>
  );
}

/** Compact 0–100 readout for the outlook / sentiment pillars ("—" = no data). */
export function DimPill({ value, title }: { value?: number | null; title?: string }) {
  const t = dimTier(value);
  if (!t || value == null) {
    return <span className="dim-pill num none" title={`${title ?? ""}: no data`}>—</span>;
  }
  return (
    <span
      className="dim-pill num"
      title={`${title ?? ""}: ${t.label} (${Math.round(value)}/100)`}
      style={{ color: t.color, borderColor: t.color + "55", background: t.color + "14" }}
    >
      {Math.round(value)}
    </span>
  );
}

/* ── Score ring — the signature element ──────────────────────────────────
   One arc per pillar, sized by how many points that pillar contributes under
   the current weights, in the pillar's colour. The parts add up to the score,
   so the ring shows both the score and what it's made of. */
export function ScoreRing({
  stock, weights, size = 40, stroke, showNumber = true, className = "",
}: {
  stock: StockRow;
  weights: ScanWeights;
  size?: number;
  stroke?: number;
  showNumber?: boolean;
  className?: string;
}) {
  const parts = scoreParts(stock, weights);
  const w = stroke ?? Math.max(3, Math.round(size / 9));
  const r = (size - w) / 2;
  const c = 2 * Math.PI * r;
  const gap = parts.total > 3 ? Math.min(2, c * 0.006) : 0;

  let offset = 0;
  const arcs = PILLARS.map((p) => {
    const pts = parts[p.key];
    if (pts == null || pts <= 0.05) return null;
    const len = (pts / 100) * c;
    const dash = Math.max(0, len - gap);
    const arc = (
      <circle
        key={p.key}
        cx={size / 2} cy={size / 2} r={r}
        fill="none" stroke={p.color} strokeWidth={w}
        strokeDasharray={`${dash} ${c - dash}`}
        strokeDashoffset={-offset}
      />
    );
    offset += len;
    return arc;
  });

  const label = `Score ${Math.round(parts.total)} of 100. ` + PILLARS
    .map((p) => (parts[p.key] == null ? `${p.label}: no data` : `${p.label} ${Math.round(parts[p.key] as number)}`))
    .join(", ");

  return (
    <span className={`score-ring ${className}`} role="img" aria-label={label} title={label} style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ transform: "rotate(-90deg)" }}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--ring-track)" strokeWidth={w} />
        {arcs}
      </svg>
      {showNumber ? <span className="score-ring-num num" style={{ fontSize: Math.round(size * 0.34) }}>{Math.round(parts.total)}</span> : null}
    </span>
  );
}

/* ── Ring legend: what each pillar contributed ─────────────────────────── */
export function RingLegend({ stock, weights }: { stock: StockRow; weights: ScanWeights }) {
  const parts = scoreParts(stock, weights);
  return (
    <ul className="ring-legend">
      {PILLARS.map((p) => {
        const v = parts[p.key];
        return (
          <li key={p.key} className={v == null ? "none" : ""}>
            <span className="ring-legend-dot" style={{ background: p.color }} />
            <span className="ring-legend-name">{p.label}</span>
            <span className="ring-legend-val num">{v == null ? "no data" : `+${v.toFixed(0)}`}</span>
          </li>
        );
      })}
      {parts.healthPenalty >= 0.5 ? (
        <li className="penalty">
          <span className="ring-legend-dot" />
          <span className="ring-legend-name">Debt / liquidity penalty</span>
          <span className="ring-legend-val num">−{parts.healthPenalty.toFixed(0)}</span>
        </li>
      ) : null}
    </ul>
  );
}
