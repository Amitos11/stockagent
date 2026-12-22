"use client";

import { useState, useEffect, useRef, useMemo } from "react";
import type { StockRow, ScanWeights, CandleData } from "@/lib/types";
import { riskFlags, readSynthesis, aiInsightTemplate, sentimentRead } from "@/lib/signals";
import { currencySymbol, fmtPrice, fmtPct, fmtNextEarnings } from "@/lib/formatters";
import { SectorChip, ScorePill, DayChange, WatchStar, RiskBadge, HealthDot, CompanyLogo, NO_OUTLOOK, NO_SENTIMENT } from "./primitives";
import { otherListing } from "@/lib/tickers";
import { ceoLink, companyLinkedIn } from "@/lib/linkedin";
import { WhatsNext } from "./WhatsNext";

function fmtPE(v?: number | null) { return v && v > 0 ? v.toFixed(1) : "—"; }
function fmtCap(mc?: number | null) {
  if (!mc) return "—";
  if (mc >= 1e12) return `$${(mc / 1e12).toFixed(2)}T`;
  if (mc >= 1e9)  return `$${(mc / 1e9).toFixed(1)}B`;
  return `$${(mc / 1e6).toFixed(1)}M`;
}
const RECO_LABEL: Record<string, { label: string; tone: string }> = {
  strong_buy:   { label: "Strong Buy",   tone: "#34d399" },
  buy:          { label: "Buy",          tone: "#34d399" },
  hold:         { label: "Hold",         tone: "#fbbf24" },
  underperform: { label: "Underperform", tone: "#f87171" },
  sell:         { label: "Sell",         tone: "#f87171" },
};

// Absolute money — handles negatives (net loss) and small/large magnitudes.
function fmtMoney(v?: number | null, cur = "$") {
  if (v == null) return "—";
  const sign = v < 0 ? "-" : "";
  const a = Math.abs(v);
  if (a >= 1e12) return `${sign}${cur}${(a / 1e12).toFixed(2)}T`;
  if (a >= 1e9)  return `${sign}${cur}${(a / 1e9).toFixed(2)}B`;
  if (a >= 1e6)  return `${sign}${cur}${(a / 1e6).toFixed(1)}M`;
  if (a >= 1e3)  return `${sign}${cur}${(a / 1e3).toFixed(1)}K`;
  return `${sign}${cur}${a.toFixed(0)}`;
}

/* ── Candlestick canvas ───────────────────────────────────────────────────── */
function Candles({ symbol, candles, unit }: { symbol: string; candles: CandleData[]; unit: string }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || candles.length < 2) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = canvas.clientWidth, h = canvas.clientHeight;
    canvas.width = w * dpr; canvas.height = h * dpr;
    const ctx = canvas.getContext("2d")!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const lo = Math.min(...candles.map((c) => c.low));
    const hi = Math.max(...candles.map((c) => c.high));
    const pad = (hi - lo) * 0.12;
    const yf = (v: number) => h - ((v - lo + pad) / (hi - lo + pad * 2)) * h;
    const cw = w / candles.length;

    // gridlines
    ctx.strokeStyle = "rgba(255,255,255,0.05)";
    ctx.lineWidth = 1;
    for (let g = 1; g < 4; g++) {
      ctx.beginPath(); ctx.moveTo(0, (h / 4) * g); ctx.lineTo(w, (h / 4) * g); ctx.stroke();
    }
    ctx.fillStyle = "rgba(139,145,181,0.55)";
    ctx.font = "10px 'Spline Sans Mono', monospace";
    ctx.fillText(`${unit}${hi.toFixed(0)}`, 6, 12);
    ctx.fillText(`${unit}${lo.toFixed(0)}`, 6, h - 6);

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let start: number | null = null;
    let raf: number;

    const draw = (progress: number) => {
      ctx.clearRect(0, 0, w, h);
      // re-draw grid
      ctx.strokeStyle = "rgba(255,255,255,0.05)"; ctx.lineWidth = 1;
      for (let g = 1; g < 4; g++) {
        ctx.beginPath(); ctx.moveTo(0, (h / 4) * g); ctx.lineTo(w, (h / 4) * g); ctx.stroke();
      }
      ctx.fillStyle = "rgba(139,145,181,0.55)";
      ctx.font = "10px 'Spline Sans Mono', monospace";
      ctx.fillText(`${unit}${hi.toFixed(0)}`, 6, 12);
      ctx.fillText(`${unit}${lo.toFixed(0)}`, 6, h - 6);

      const count = Math.ceil(candles.length * progress);
      for (let i = 0; i < count; i++) {
        const c = candles[i];
        const x = i * cw + cw / 2;
        const up = c.close >= c.open;
        const col = up ? "#34d399" : "#f87171";
        ctx.strokeStyle = col; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(x, yf(c.high)); ctx.lineTo(x, yf(c.low)); ctx.stroke();
        ctx.fillStyle = up ? "rgba(52,211,153,0.85)" : "rgba(248,113,113,0.85)";
        ctx.shadowColor = col; ctx.shadowBlur = 6;
        const top = yf(Math.max(c.open, c.close));
        const bh = Math.max(2, Math.abs(yf(c.open) - yf(c.close)));
        ctx.fillRect(x - cw * 0.28, top, cw * 0.56, bh);
        ctx.shadowBlur = 0;
      }
    };

    if (reduced) { draw(1); return; }
    const step = (t: number) => {
      if (!start) start = t;
      const k = Math.min(1, (t - start) / 800);
      draw(1 - Math.pow(1 - k, 3));
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [candles, unit]);

  return (
    <canvas
      ref={ref}
      className="candle-canvas"
      aria-label={`Six month candlestick chart for ${symbol}`}
    />
  );
}

/* ── 8-week price trend (real, from candle closes) ────────────────────────── */
function EightWeekTrend({ candles }: { candles: CandleData[] }) {
  const ref = useRef<HTMLCanvasElement>(null);

  // ~8 weeks ≈ 40 trading days of daily closes.
  const window = useMemo(() => candles.slice(-40), [candles]);
  const pct = useMemo(() => {
    if (window.length < 2) return null;
    const first = window[0].close, last = window[window.length - 1].close;
    if (!first) return null;
    return ((last - first) / first) * 100;
  }, [window]);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || window.length < 2) return;
    const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
    const w = canvas.clientWidth, h = canvas.clientHeight;
    canvas.width = w * dpr; canvas.height = h * dpr;
    const ctx = canvas.getContext("2d")!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const closes = window.map((c) => c.close);
    const lo = Math.min(...closes), hi = Math.max(...closes);
    const pad = (hi - lo) * 0.15 || 1;
    const x = (i: number) => (i / (closes.length - 1)) * (w - 6) + 3;
    const y = (v: number) => h - 4 - ((v - lo + pad) / (hi - lo + pad * 2)) * (h - 8);
    const up = (pct ?? 0) >= 0;
    const col = up ? "#34d399" : "#f87171";

    // area fill
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, col + "44");
    grad.addColorStop(1, col + "00");
    ctx.beginPath();
    ctx.moveTo(x(0), y(closes[0]));
    closes.forEach((v, i) => ctx.lineTo(x(i), y(v)));
    ctx.lineTo(x(closes.length - 1), h);
    ctx.lineTo(x(0), h);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    // line
    ctx.beginPath();
    ctx.moveTo(x(0), y(closes[0]));
    closes.forEach((v, i) => ctx.lineTo(x(i), y(v)));
    ctx.strokeStyle = col;
    ctx.lineWidth = 1.6;
    ctx.shadowColor = col; ctx.shadowBlur = 6;
    ctx.stroke();
    ctx.shadowBlur = 0;

    // last dot
    ctx.beginPath();
    ctx.arc(x(closes.length - 1), y(closes[closes.length - 1]), 2.6, 0, Math.PI * 2);
    ctx.fillStyle = col;
    ctx.fill();
  }, [window, pct]);

  if (window.length < 2 || pct == null) {
    return <span className="num dim" style={{ fontSize: "0.8rem" }}>Not enough price history</span>;
  }

  const up = pct >= 0;
  return (
    <div className="trend8-wrap">
      <canvas ref={ref} className="trend8-spark" aria-label="8-week price trend" />
      <div className="trend8-meta">
        <span className={`num ${up ? "pos" : "neg"}`} style={{ color: up ? "#34d399" : "#f87171", fontWeight: 600 }}>
          {up ? "▲" : "▼"} {Math.abs(pct).toFixed(1)}%
        </span>
        <span className="num dim" style={{ fontSize: "0.72rem" }}>over ~8 weeks</span>
      </div>
    </div>
  );
}

/* ── Score pillars ────────────────────────────────────────────────────────── */
function Pillars({ stock, weights }: { stock: StockRow; weights: ScanWeights }) {
  const items = [
    { label: "Growth",        val: Math.round(stock.qualityGrowth ?? 0),        w: weights.growth,       color: "#22d3ee" },
    { label: "Profitability", val: Math.round(stock.qualityProfitability ?? 0), w: weights.profitability, color: "#a78bfa" },
    { label: "Valuation",     val: Math.round(stock.qualityValuation ?? 0),     w: weights.valuation,    color: "#fbbf24" },
    { label: "Future outlook",   val: stock.qualityOutlook != null ? Math.round(stock.qualityOutlook) : null,     w: weights.outlook,   color: "#f472b6", missing: NO_OUTLOOK },
    { label: "Market sentiment", val: stock.qualitySentiment != null ? Math.round(stock.qualitySentiment) : null, w: weights.sentiment, color: "#60a5fa", missing: NO_SENTIMENT },
  ];
  return (
    <div className="pillars">
      {items.map((p) => (
        <div key={p.label} className="pillar">
          <div className="pillar-head">
            <span>{p.label}</span>
            <span className="num" style={{ color: p.val == null ? "var(--faint)" : p.color }}>
              {p.val ?? "50, neutral"}<span className="pillar-w"> · w{p.w}%</span>
            </span>
          </div>
          <div className="pillar-track">
            <div
              className="pillar-fill"
              style={{
                width: (p.val ?? 50) + "%",
                opacity: p.val == null ? 0.35 : 1,
                background: `linear-gradient(90deg, ${p.color}55, ${p.color})`,
                boxShadow: `0 0 10px ${p.color}66`,
              }}
            />
          </div>
          {p.val == null ? <p className="pillar-note">{p.missing}</p> : null}
        </div>
      ))}
    </div>
  );
}

/* ── Main drawer ──────────────────────────────────────────────────────────── */
interface Props {
  stock: StockRow;
  weights: ScanWeights;
  sectorPEMap: Record<string, number>;
  onClose: () => void;
  watched: boolean;
  onToggleWatch: () => void;
}

export function StockDrawer({ stock, weights, sectorPEMap, onClose, watched, onToggleWatch }: Props) {
  const [visible, setVisible] = useState(false);
  // The scan row carries TTM figures but no quarterly/news detail. Fetch the
  // enriched record so reported financials and the latest quarter can show.
  const [detail, setDetail] = useState<StockRow>(stock);
  // Candles power both the chart and the real 8-week price trend.
  const [candles, setCandles] = useState<CandleData[]>([]);
  const [detailLoaded, setDetailLoaded] = useState(false);

  useEffect(() => {
    requestAnimationFrame(() => requestAnimationFrame(() => setVisible(true)));
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    setDetail(stock);
    setDetailLoaded(false);
    let cancelled = false;
    fetch(`/api/stock/${stock.symbol}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: StockRow | null) => {
        if (cancelled || !d || d.error) return;
        setDetail((prev) => ({ ...prev, ...d }));
        setDetailLoaded(true);
      })
      .catch(() => { /* keep scan-row data */ });
    return () => { cancelled = true; };
  }, [stock.symbol]);

  useEffect(() => {
    let cancelled = false;
    setCandles([]);
    fetch(`/api/candles/${stock.symbol}`)
      .then((r) => (r.ok ? r.json() : []))
      .then((c: CandleData[]) => { if (!cancelled) setCandles(Array.isArray(c) ? c : []); })
      .catch(() => { if (!cancelled) setCandles([]); });
    return () => { cancelled = true; };
  }, [stock.symbol]);

  const listing = otherListing(stock.symbol);
  const companyHref = companyLinkedIn(stock.name);
  const ceo = ceoLink(detail.management?.ceo, detail.name ?? stock.name);
  const close = () => { setVisible(false); setTimeout(onClose, 280); };

  const range = useMemo(() => {
    const lo = stock.fiftyTwoWeekLow, hi = stock.fiftyTwoWeekHigh, p = stock.price;
    if (!lo || !hi || !p || hi <= lo) return 0.5;
    return Math.min(1, Math.max(0, (p - lo) / (hi - lo)));
  }, [stock]);

  const flags = useMemo(() => riskFlags(stock, sectorPEMap), [stock, sectorPEMap]);
  const read  = useMemo(() => readSynthesis(stock, flags), [stock, flags]);
  const aiText = stock.insight || aiInsightTemplate(stock);
  const mood  = useMemo(() => sentimentRead(stock), [stock]);
  const signedPct = (v?: number | null) =>
    v != null ? `${v >= 0 ? "+" : ""}${(v * 100).toFixed(1)}%` : "—";
  const moodStats: [string, number | undefined][] = [
    ["1 month",  stock.momentum1m],
    ["3 months", stock.momentum3m],
    ["6 months", stock.momentum6m],
    ["12 months", stock.momentum12m],
    ["vs 50-day avg",  stock.priceVsMa50],
    ["vs 200-day avg", stock.priceVsMa200],
    ["vs 52-wk high",  stock.offHigh],
  ];

  const pct = (v?: number | null) => (v != null ? `${(v * 100).toFixed(1)}%` : "—");
  // Reported figures are in the company's reporting currency (TASE firms may
  // report in USD or ILS), not necessarily the trading currency.
  const fc = detail.financialCurrency;
  const cur = fc === "ILS" || fc === "ILA" ? "₪" : !fc || fc === "USD" ? "$" : `${fc} `;

  // Reported absolute figures (TTM) — what the user was missing.
  const reported: [string, string][] = [
    ["Revenue (TTM)",    fmtMoney(detail.totalRevenue, cur)],
    ["Net income (TTM)", fmtMoney(detail.netIncomeTTM, cur)],
    ["Gross profit",     fmtMoney(detail.grossProfits, cur)],
    ["EBITDA",           fmtMoney(detail.ebitda, cur)],
    ["Op income (TTM)",  fmtMoney(detail.opIncomeTTM, cur)],
    ["Net margin",       pct(detail.profitMargin)],
  ];

  const q = detail.quarterly;
  const quarterly: [string, string][] | null =
    q && (q.qRevenue != null || q.qNetIncome != null)
      ? [
          ["Revenue",        fmtMoney(q.qRevenue, cur)],
          ["Net income",     fmtMoney(q.qNetIncome, cur)],
          ["Operating inc.", fmtMoney(q.qOperatingIncome, cur)],
        ]
      : null;

  const stats: [string, string][] = [
    ["P/E",        fmtPE(detail.peRatio)],
    ["Fwd P/E",    fmtPE(detail.forwardPE)],
    ["EPS growth", fmtPct(detail.earningsGrowth)],
    ["Rev growth", fmtPct(detail.revenueGrowth)],
    ["Op margin",  detail.operatingMargin != null ? `${(detail.operatingMargin * 100).toFixed(1)}%` : "—"],
    ["ROE",        detail.roe != null ? `${(detail.roe * 100).toFixed(1)}%` : "—"],
    ["Debt/Equity",detail.debtToEquity != null ? `${detail.debtToEquity.toFixed(0)}%` : "—"],
    ["Mkt cap",    detail.marketCapDisplay || fmtCap(detail.marketCap)],
  ];

  return (
    <div className={`drawer-root${visible ? " open" : ""}`}>
      <div className="drawer-scrim" onClick={close} aria-hidden="true" />
      <aside className="drawer glass depth-3" role="dialog" aria-label={`${stock.name ?? stock.symbol} details`}>
        <header className="drawer-head">
          <div className="drawer-head-id">
            <CompanyLogo symbol={stock.symbol} sector={stock.sector} size={40} />
            <div>
              <div className="drawer-sym-row">
                <h2 className="drawer-sym num">{stock.symbol}</h2>
                <SectorChip sector={stock.sector} />
                {stock.isValuePlay ? <span className="value-flag">VALUE</span> : null}
              </div>
              <p className="drawer-name">
                {stock.name}
                {companyHref ? (
                  <>
                    {"\u00a0"}
                    <a
                      className="drawer-in" href={companyHref} target="_blank" rel="noopener"
                      title="Search the company on LinkedIn"
                      aria-label={`Search ${stock.name} on LinkedIn (opens in a new tab)`}
                    >
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                        <path d="M20.45 20.45h-3.56v-5.57c0-1.33-.02-3.04-1.85-3.04-1.85 0-2.14 1.45-2.14 2.94v5.67H9.35V9h3.41v1.56h.05c.48-.9 1.64-1.85 3.37-1.85 3.6 0 4.27 2.37 4.27 5.46v6.28zM5.34 7.43a2.06 2.06 0 1 1 0-4.13 2.06 2.06 0 0 1 0 4.13zM7.12 20.45H3.56V9h3.56v11.45zM22.22 0H1.77C.79 0 0 .77 0 1.73v20.54C0 23.23.79 24 1.77 24h20.45c.98 0 1.78-.77 1.78-1.73V1.73C24 .77 23.2 0 22.22 0z" />
                      </svg>
                    </a>
                  </>
                ) : null}
              </p>
              {listing ? <p className="drawer-listing">{listing}</p> : null}
              {ceo ? (
                <p className="drawer-ceo">
                  {ceo.label}{" "}
                  <a href={ceo.href} target="_blank" rel="noopener" title="Search on LinkedIn">
                    {ceo.name}<span className="sr-only"> (search on LinkedIn, opens in a new tab)</span>
                  </a>
                </p>
              ) : null}
            </div>
          </div>
          <div className="drawer-head-actions">
            <WatchStar on={watched} onToggle={onToggleWatch} size={17} />
            <button className="drawer-close" onClick={close} aria-label="Close details">✕</button>
          </div>
        </header>

        <div className="drawer-price-row">
          <span className="drawer-price num">{fmtPrice(stock.price, stock.symbol, stock.currency)}</span>
          <DayChange value={stock.dayChange} />
          <ScorePill score={stock.score ?? 0} />
          <HealthDot stock={detail} showLabel />
          {detail.lastEarnings?.beat !== undefined ? (
            <span
              className={`earn-badge ${detail.lastEarnings.beat ? "beat" : "miss"}`}
              title={
                detail.lastEarnings.epsActual != null && detail.lastEarnings.epsEstimate != null
                  ? `EPS ${detail.lastEarnings.epsActual} vs est ${detail.lastEarnings.epsEstimate}`
                  : undefined
              }
            >
              {detail.lastEarnings.beat ? "▲ Beat estimate" : "▼ Missed estimate"}
              {detail.lastEarnings.surprisePct != null
                ? ` · ${detail.lastEarnings.surprisePct >= 0 ? "+" : ""}${(detail.lastEarnings.surprisePct * 100).toFixed(1)}%`
                : ""}
            </span>
          ) : null}
        </div>

        <div className={`read-banner read-${read.tone}`}>
          <span className="read-head">{read.head}</span>
          <p className="read-body">{read.body}</p>
        </div>

        <WhatsNext symbol={stock.symbol} />

        <section className="drawer-sec">
          <h3 className="drawer-sec-title">Last 6 months</h3>
          <Candles
            symbol={stock.symbol} candles={candles}
            unit={currencySymbol(stock.currency || (stock.symbol.endsWith(".TA") ? "ILS" : "USD"))}
          />
        </section>

        <section className="drawer-sec">
          <h3 className="drawer-sec-title">8-week price trend</h3>
          <EightWeekTrend candles={candles} />
        </section>

        <section className="drawer-sec">
          <h3 className="drawer-sec-title">Score pillars</h3>
          <Pillars stock={stock} weights={weights} />
        </section>

        {mood ? (
          <section className="drawer-sec">
            <h3 className="drawer-sec-title">Market sentiment</h3>
            <div className={`read-banner read-${mood.tone}`} style={{ marginBottom: 12 }}>
              <span className="read-head">{mood.head}</span>
              <p className="read-body">{mood.body}</p>
            </div>
            <div className="mood-grid">
              {moodStats.map(([k, v]) => (
                <div key={k} className="stat-cell">
                  <span className="stat-k">{k}</span>
                  <span className="stat-v num" style={{ color: v == null ? undefined : v >= 0 ? "#34d399" : "#f87171" }}>
                    {signedPct(v)}
                  </span>
                </div>
              ))}
            </div>
            <p className="ai-disclaimer">Sentiment = how the market is trading the stock (trend & momentum), not a forecast.</p>
          </section>
        ) : null}

        <section className="drawer-sec">
          <h3 className="drawer-sec-title">Risk monitor</h3>
          {flags.length === 0 ? (
            <div className="risk-clear">
              <span className="risk-clear-dot" aria-hidden="true" />
              No deterioration signals in the current scan.
            </div>
          ) : (
            <div className="risk-list">
              {flags.map((f) => (
                <div
                  key={f.label}
                  className="risk-item"
                  style={{ borderColor: (f.sev === 2 ? "#f87171" : "#fbbf24") + "35" }}
                >
                  <span className="risk-dot" style={{ background: f.sev === 2 ? "#f87171" : "#fbbf24" }} />
                  <span className="risk-item-body">
                    <b>{f.label}</b>
                    <span className="risk-pop-detail num">{f.detail}</span>
                  </span>
                </div>
              ))}
            </div>
          )}
          <p className="ai-disclaimer">Caveats when evaluating entry · exit-watch signals when already holding. Data-driven, not advice.</p>
        </section>

        <section className="drawer-sec">
          <h3 className="drawer-sec-title">Reported figures</h3>
          <div className="stat-grid">
            {reported.map(([k, v]) => (
              <div key={k} className="stat-cell">
                <span className="stat-k">{k}</span>
                <span className="stat-v num">{v}</span>
              </div>
            ))}
          </div>
          {quarterly ? (
            <>
              <p className="stat-k" style={{ marginTop: 14 }}>
                Latest quarter{q?.qDate ? ` · ${q.qDate}` : ""}
              </p>
              <div className="stat-grid">
                {quarterly.map(([k, v]) => (
                  <div key={k} className="stat-cell">
                    <span className="stat-k">{k}</span>
                    <span className="stat-v num">{v}</span>
                  </div>
                ))}
              </div>
            </>
          ) : null}
        </section>

        <section className="drawer-sec">
          <h3 className="drawer-sec-title">Ratios</h3>
          <div className="stat-grid">
            {stats.map(([k, v]) => (
              <div key={k} className="stat-cell">
                <span className="stat-k">{k}</span>
                <span className="stat-v num">{v}</span>
              </div>
            ))}
          </div>
          {detail.oneOffGains ? (
            <p className="pillar-note">
              P/E leaves out {fmtMoney(detail.oneOffGains, cur)} of one-off gains in the past year&apos;s profit, so it can be higher than on other sites.
            </p>
          ) : null}
          <div className="range-52">
            <span className="stat-k">52-week range</span>
            <div className="range-track">
              <span className="range-marker" style={{ left: range * 100 + "%" }} />
            </div>
            <div className="range-ends num">
              <span>{fmtPrice(stock.fiftyTwoWeekLow, stock.symbol, stock.currency)}</span>
              <span>{fmtPrice(stock.fiftyTwoWeekHigh, stock.symbol, stock.currency)}</span>
            </div>
          </div>
          <p className="next-earn">
            Next earnings <b>{fmtNextEarnings(stock) ?? "no date yet"}</b>
          </p>
        </section>

        {(() => {
          const a = detail.analyst;
          const f = detail.forecasts;
          const price = detail.price;
          const hasTarget = a?.targetMean != null && a.targetMean > 0;
          const hasForecast = f && (f.nextQEps != null || !!f.nextYRevenue || f.nextYEps != null || !!f.nextQRevenue);
          const reco = a?.recommendationKey ? RECO_LABEL[a.recommendationKey] : undefined;
          // Scan-level outlook (works even when the per-stock enrich is blocked).
          const tMean = hasTarget ? a!.targetMean! : (detail.targetMeanPrice ?? null);
          const nB = detail.analystBuy, nH = detail.analystHold, nS = detail.analystSell;
          const hasMix = nB != null || nH != null || nS != null;
          const outlookCells: [string, string, number | null][] = [
            ["Next-yr revenue growth", signedPct(detail.fwdRevenueGrowth), detail.fwdRevenueGrowth ?? null],
            ["Next-yr EPS growth",     signedPct(detail.fwdEpsGrowth),     detail.fwdEpsGrowth ?? null],
            ["Upside to target", tMean && price ? signedPct(tMean / price - 1) : "—", tMean && price ? tMean / price - 1 : null],
            ["Analysts buy · hold · sell", hasMix ? `${nB ?? 0} · ${nH ?? 0} · ${nS ?? 0}` : "—", null],
          ];
          const hasOutlook = outlookCells.some(([, v]) => v !== "—");
          if (!hasTarget && !hasForecast && !reco && !hasOutlook) {
            return (
              <section className="drawer-sec">
                <h3 className="drawer-sec-title">Future outlook</h3>
                <p className="drawer-empty">{NO_OUTLOOK}</p>
              </section>
            );
          }

          const upside = hasTarget && price ? ((a!.targetMean! - price) / price) * 100 : null;
          const gp = (g?: number | null) =>
            g != null ? ` (${g >= 0 ? "+" : ""}${(g * 100).toFixed(1)}%)` : "";

          return (
            <section className="drawer-sec">
              <h3 className="drawer-sec-title">Future outlook</h3>

              {hasOutlook ? (
                <div className="stat-grid" style={{ marginBottom: hasTarget || hasForecast ? 14 : 0 }}>
                  {outlookCells.map(([k, v, n]) => (
                    <div key={k} className="stat-cell">
                      <span className="stat-k">{k}</span>
                      <span className="stat-v num" style={{ color: n == null ? undefined : n >= 0 ? "#34d399" : "#f87171" }}>{v}</span>
                    </div>
                  ))}
                </div>
              ) : null}

              {hasTarget ? (
                <div className="analyst-target">
                  <div className="analyst-target-main">
                    <span className="stat-k">Mean price target</span>
                    <span className="analyst-target-price num">
                      {fmtPrice(a!.targetMean ?? undefined, stock.symbol, stock.currency)}
                      {upside != null ? (
                        <span className="num" style={{ color: upside >= 0 ? "#34d399" : "#f87171", fontSize: "0.78rem", marginInlineStart: 8 }}>
                          {upside >= 0 ? "▲" : "▼"} {Math.abs(upside).toFixed(1)}% vs price
                        </span>
                      ) : null}
                    </span>
                  </div>
                  <div className="range-ends num" style={{ marginTop: 8 }}>
                    <span>{fmtPrice(a!.targetLow ?? undefined, stock.symbol, stock.currency)}</span>
                    <span className="dim">{a!.numAnalysts ? `${a!.numAnalysts} analysts` : ""}</span>
                    <span>{fmtPrice(a!.targetHigh ?? undefined, stock.symbol, stock.currency)}</span>
                  </div>
                  {reco ? (
                    <div style={{ marginTop: 10 }}>
                      <span className="earn-badge" style={{ color: reco.tone, borderColor: reco.tone + "66", background: reco.tone + "14" }}>
                        {reco.label}{a?.recommendationMean != null ? ` · ${a.recommendationMean.toFixed(1)}/5` : ""}
                      </span>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {hasForecast ? (
                <>
                  <p className="stat-k" style={{ marginTop: hasTarget ? 14 : 0 }}>Forward estimates</p>
                  <div className="stat-grid">
                    <div className="stat-cell">
                      <span className="stat-k">Next Q EPS</span>
                      <span className="stat-v num">{f!.nextQEps != null ? `${cur}${f!.nextQEps.toFixed(2)}` : "—"}{gp(f!.nextQEpsGrowth)}</span>
                    </div>
                    <div className="stat-cell">
                      <span className="stat-k">Next Q rev</span>
                      <span className="stat-v num">{f!.nextQRevenue ? `${fmtMoney(f!.nextQRevenue, cur)}${gp(f!.nextQRevenueGrowth)}` : "—"}</span>
                    </div>
                    <div className="stat-cell">
                      <span className="stat-k">Next Y EPS</span>
                      <span className="stat-v num">{f!.nextYEps != null ? `${cur}${f!.nextYEps.toFixed(2)}` : "—"}{gp(f!.nextYEpsGrowth)}</span>
                    </div>
                    <div className="stat-cell">
                      <span className="stat-k">Next Y rev</span>
                      <span className="stat-v num">{f!.nextYRevenue ? `${fmtMoney(f!.nextYRevenue, cur)}${gp(f!.nextYRevenueGrowth)}` : "—"}</span>
                    </div>
                  </div>
                </>
              ) : null}
            </section>
          );
        })()}

        <section className="drawer-sec">
          <h3 className="drawer-sec-title">AI insight</h3>
          <div className="ai-card">
            <span className="ai-spark" aria-hidden="true">✦</span>
            <p className="ai-text">{aiText}</p>
            <p className="ai-disclaimer">Generated summary of scan metrics — not investment advice.</p>
          </div>
        </section>

        {detailLoaded && !detail.news?.length ? (
          <section className="drawer-sec">
            <h3 className="drawer-sec-title">News</h3>
            <p className="drawer-empty">
              {stock.symbol.endsWith(".TA") ? "No news available for TASE stocks" : "No recent news"}
            </p>
          </section>
        ) : null}
        {detail.news && detail.news.length > 0 && (
          <section className="drawer-sec">
            <h3 className="drawer-sec-title">News</h3>
            <div className="news-list">
              {detail.news.map((n, i) => (
                <article key={i} className="news-card">
                  <p className="news-title">{n.title}</p>
                  <p className="news-meta">
                    {n.source}{n.published ? ` · ${n.published}` : ""}
                  </p>
                </article>
              ))}
            </div>
          </section>
        )}
      </aside>
    </div>
  );
}
