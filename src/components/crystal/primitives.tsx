"use client";

import { useRef, useEffect, useState } from "react";
import type { StockRow, ScanWeights } from "@/lib/types";
import { scoreParts } from "@/lib/scoring";
import { riskFlags, healthTier, dimTier } from "@/lib/signals";
import type { RiskFlag, HealthTier } from "@/lib/signals";
import { SECTOR_COLORS } from "@/lib/signals";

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

/* ── Horizontally scrolling table card ───────────────────────────────────────
   Shows a shadow on whichever edge still has columns hidden behind it. */
export function TableScroll({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ left: false, right: false });

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => {
      const left = el.scrollLeft > 4;
      const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
      setEdges((e) => (e.left === left && e.right === right ? e : { left, right }));
    };
    update();
    el.addEventListener("scroll", update, { passive: true });
    const ro = new ResizeObserver(update);
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    return () => { el.removeEventListener("scroll", update); ro.disconnect(); };
  }, []);

  return (
    <div className={`table-scroll${edges.left ? " more-left" : ""}${edges.right ? " more-right" : ""} ${className}`}>
      <div className="table-wrap" ref={ref}>{children}</div>
    </div>
  );
}

/* ── Company logo (FMP image-stock, no API key needed) ───────────────────── */
export function CompanyLogo({ symbol, sector, size = 26 }: { symbol: string; sector?: string; size?: number }) {
  const [failed, setFailed] = useState(false);
  const c = SECTOR_COLORS[sector ?? ""] ?? "#94a3b8";

  if (failed) {
    return (
      <span
        className="company-logo-fallback"
        style={{ width: size, height: size, color: c, background: c + "18", borderColor: c + "30" }}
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
export function SectorChip({ sector }: { sector?: string }) {
  const c = SECTOR_COLORS[sector ?? ""] ?? "#94a3b8";
  return (
    <span
      className="sector-chip"
      style={{ color: c, borderColor: c + "44", background: c + "14" }}
    >
      {sector ?? "—"}
    </span>
  );
}

/* ── Score pill ──────────────────────────────────────────────────────────── */
export function ScorePill({ score }: { score: number }) {
  // Same bands as the methodology: 70+ strong, 50–70 mixed, under 50 weak.
  const c = score >= 70 ? "#34d399" : score >= 50 ? "#fbbf24" : "#f87171";
  return (
    <span
      className="score-pill"
      style={{ color: c, background: c + "1a", boxShadow: `0 0 14px ${c}33, inset 0 0 0 1px ${c}40` }}
    >
      {Math.round(score)}
    </span>
  );
}

/* ── Score bar ───────────────────────────────────────────────────────────── */
export function ScoreBar({ score }: { score: number }) {
  // Same bands as the methodology: 70+ strong, 50–70 mixed, under 50 weak.
  const c = score >= 70 ? "#34d399" : score >= 50 ? "#fbbf24" : "#f87171";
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

/* ── Trend arrow — Feature 2 deferred, always shows "—" ─────────────────── */
export function TrendArrow() {
  return <span className="trend-arrow num dim">—</span>;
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
      aria-label={`${flags.length} risk flag${flags.length === 1 ? "" : "s"}`}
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

/** Shown wherever a stock has no data for one of these pillars. */
export const NO_OUTLOOK = "No analyst coverage — Outlook scored neutral";
export const NO_SENTIMENT = "No price history — Sentiment scored neutral";

/** Compact 0–100 readout for the outlook / sentiment pillars ("—" = no data). */
export function DimPill({ value, title, missing }: { value?: number | null; title?: string; missing: string }) {
  const t = dimTier(value);
  if (!t || value == null) {
    return <span className="dim-pill num none" title={missing} aria-label={missing}>—</span>;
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

/* ── Score ring ────────────────────────────────────────────────────────────
   One glowing arc per pillar — same colours as the weight sliders — sized by
   how many points that pillar contributes under the current weights. The arcs
   add up to the score, so the ring shows the score and what it's made of. */
export const RING_PILLARS = [
  { key: "growth",        label: "Growth",           color: "#22d3ee" },
  { key: "profitability", label: "Profitability",    color: "#a78bfa" },
  { key: "valuation",     label: "Valuation",        color: "#fbbf24" },
  { key: "outlook",       label: "Future outlook",   color: "#f472b6" },
  { key: "sentiment",     label: "Market sentiment", color: "#60a5fa" },
] as const;

/** True when the pillar has no data and was scored as neutral. */
const isNeutral = (s: StockRow, key: (typeof RING_PILLARS)[number]["key"]) =>
  (key === "outlook" && s.qualityOutlook == null) || (key === "sentiment" && s.qualitySentiment == null);

export function ScoreRing({
  stock, weights, size = 40, stroke, showNumber = true,
}: {
  stock: StockRow;
  weights: ScanWeights;
  size?: number;
  stroke?: number;
  showNumber?: boolean;
}) {
  const parts = scoreParts(stock, weights);
  const w = stroke ?? Math.max(3, Math.round(size / 10));
  const r = (size - w) / 2 - 1;
  const c = 2 * Math.PI * r;
  const gap = parts.total > 3 ? Math.min(2.2, c * 0.008) : 0;
  let offset = 0;
  const arcs = RING_PILLARS.map((p) => {
    const pts = parts[p.key];
    if (pts <= 0.05) return null;
    const len = (pts / 100) * c;
    const dash = Math.max(0, len - gap);
    const el = (
      <circle
        key={p.key}
        cx={size / 2} cy={size / 2} r={r}
        fill="none" stroke={p.color} strokeWidth={w} strokeLinecap="butt"
        strokeDasharray={`${dash} ${c - dash}`} strokeDashoffset={-offset}
        style={{ filter: `drop-shadow(0 0 ${Math.max(2, w * 0.6)}px ${p.color}aa)` }}
      />
    );
    offset += len;
    return el;
  });
  const label = `Score ${Math.round(parts.total)} of 100. ` + RING_PILLARS
    .map((p) => `${p.label} +${Math.round(parts[p.key])}${isNeutral(stock, p.key) ? " (no data, neutral)" : ""}`)
    .join(", ");
  return (
    <span className="score-ring" role="img" aria-label={label} title={label} style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ transform: "rotate(-90deg)", overflow: "visible" }}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(255,255,255,.07)" strokeWidth={w} />
        {arcs}
      </svg>
      {showNumber ? (
        <span className="score-ring-num num" style={{ fontSize: Math.round(size * 0.32) }}>{Math.round(parts.total)}</span>
      ) : null}
    </span>
  );
}

/** What each pillar contributed to the ring above it. */
export function RingLegend({ stock, weights }: { stock: StockRow; weights: ScanWeights }) {
  const parts = scoreParts(stock, weights);
  return (
    <ul className="ring-legend">
      {RING_PILLARS.map((p) => {
        const neutral = isNeutral(stock, p.key);
        return (
          <li key={p.key} className={neutral ? "none" : ""}>
            <span className="ring-legend-dot" style={{ background: p.color, boxShadow: `0 0 8px ${p.color}` }} />
            <span>{p.label}</span>
            <span className="num ring-legend-val">{`+${parts[p.key].toFixed(0)}${neutral ? " (neutral)" : ""}`}</span>
          </li>
        );
      })}
    </ul>
  );
}
