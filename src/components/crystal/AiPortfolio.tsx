"use client";

import { useEffect, useMemo, useState } from "react";
import type { StockRow, ScanWeights } from "@/lib/types";
import { fmtPrice } from "@/lib/formatters";
import { downloadCsv } from "@/lib/csv";
import { CompanyLogo, SectorChip, ScoreRing, TableScroll } from "./primitives";

interface Pick {
  symbol: string; name: string; sector: string;
  weight: number; reason: string; reasonEn?: string;
  entryPrice: number | null; currency: string;
}
interface Portfolio {
  month: string; builtOn: string; createdAt: number; model: string;
  strategy: string; strategyEn?: string; picks: Pick[];
}

/** Older portfolios only have Hebrew text. */
const HEBREW = { dir: "rtl", lang: "he" } as const;

const ERRORS: Record<string, string> = {
  no_data: "Run a scan first. The portfolio is built from the latest scan results.",
  no_credit: "The OpenAI credit ran out. Top it up at platform.openai.com → Billing.",
  bad_key: "The OpenAI key on Render isn't valid. Check OPENAI_API_KEY.",
  rate_limited: "OpenAI is busy right now. Try again in a minute.",
  already_built_today: "Already built today. You can rebuild tomorrow.",
};

function chg(entry: number | null, now?: number | null) {
  if (!entry || !now) return null;
  return now / entry - 1;
}

function exportCsv(p: Portfolio) {
  downloadCsv(`stockagent-ai-portfolio-${p.builtOn}.csv`, [
    ["Built on", "Symbol", "Name", "Sector", "Weight %", "Entry price", "Currency"],
    ...p.picks.map((k) => [p.builtOn, k.symbol, k.name, k.sector, k.weight, k.entryPrice, k.currency]),
  ]);
}

/**
 * The AI-built model portfolio: 8–12 diversified picks with weights, entry
 * prices and reasons. Performance since the build is computed live from the
 * current scan prices — the user does the long-term measuring themselves.
 */
export function AiPortfolio({
  rows, weights, scanning, onSelect,
}: { rows: StockRow[]; weights: ScanWeights; scanning: boolean; onSelect: (r: StockRow) => void }) {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [portfolio, setPortfolio] = useState<Portfolio | null>(null);
  const [canBuild, setCanBuild] = useState(false);
  const [building, setBuilding] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch("/api/ai-portfolio")
      .then((r) => r.json())
      .then((d) => { setEnabled(!!d.enabled); setPortfolio(d.portfolio ?? null); setCanBuild(!!d.canBuild); })
      .catch(() => setEnabled(false));
  }, []);

  const bySym = useMemo(() => new Map(rows.map((r) => [r.symbol, r])), [rows]);

  const perf = useMemo(() => {
    if (!portfolio) return null;
    let sum = 0, w = 0;
    for (const p of portfolio.picks) {
      const c = chg(p.entryPrice, bySym.get(p.symbol)?.price);
      if (c != null) { sum += c * p.weight; w += p.weight; }
    }
    return w > 0 ? sum / w : null;
  }, [portfolio, bySym]);

  const build = async () => {
    setBuilding(true);
    setError("");
    try {
      const r = await fetch("/api/ai-portfolio", { method: "POST" });
      const d = await r.json();
      if (!r.ok || d.error) {
        setError(ERRORS[d.error] ?? "Building the portfolio didn't finish. Try again later.");
        if (d.portfolio) setPortfolio(d.portfolio);
      } else {
        setPortfolio(d.portfolio);
        setCanBuild(false);
      }
    } catch {
      setError("Building the portfolio didn't finish. Try again later.");
    } finally {
      setBuilding(false);
    }
  };

  if (enabled === null) return <div className="table-wrap glass depth-2"><div className="table-empty">Loading…</div></div>;
  if (!enabled) {
    return <div className="table-wrap glass depth-2"><div className="table-empty">Add OPENAI_API_KEY on Render to enable the AI portfolio.</div></div>;
  }

  const ready = rows.length > 0 && !scanning;
  const buildBtn = (label: string) => (
    <button type="button" className="run-btn" onClick={build} disabled={building || !ready}>
      {building ? <><span className="live-dot" aria-hidden="true" /> Building… (up to a minute)</> : label}
    </button>
  );

  if (!portfolio) {
    return (
      <div className="ap-panel glass depth-2">
        <p className="ap-intro">
          The AI reads the latest scan (the strongest stocks of every sector) and builds a diversified model portfolio
          of 8–12 stocks, with a weight and a reason for each. Entry prices are recorded so you can track how it does.
        </p>
        {buildBtn("✦ Build this month's portfolio")}
        <p className="ai-disclaimer">
          {ready ? "About 3–5¢ per build, from your OpenAI credit." : "Waiting for the scan to finish…"}
        </p>
        {error ? <p className="analyze-error" role="alert">{error}</p> : null}
      </div>
    );
  }

  const ilCount = portfolio.picks.filter((p) => p.symbol.endsWith(".TA")).length;
  const sectors = new Set(portfolio.picks.map((p) => p.sector)).size;

  return (
    <div className="ap-panel glass depth-2">
      <div className="ap-head">
        <div>
          <p className="ai-pick-kicker"><span className="ai-spark" aria-hidden="true">✦</span> StockAgent AI portfolio</p>
          <p className="ap-meta num">
            Built {portfolio.builtOn} · {portfolio.picks.length} stocks · {sectors} sectors · {ilCount} Israeli / {portfolio.picks.length - ilCount} US
          </p>
        </div>
        <div className="ap-perf">
          <span className="ap-perf-label">Since built</span>
          <span className={`ap-perf-val num ${perf == null ? "" : perf >= 0 ? "pos" : "neg"}`}>
            {perf == null ? "—" : `${perf >= 0 ? "+" : ""}${(perf * 100).toFixed(2)}%`}
          </span>
        </div>
      </div>

      <p className="ap-strategy" {...(portfolio.strategyEn ? {} : HEBREW)}>{portfolio.strategyEn ?? portfolio.strategy}</p>

      <TableScroll>
        <table className="results-table ap-table">
          <thead>
            <tr>
              <th>Company</th>
              <th>Sector</th>
              <th className="num-col">Weight</th>
              <th>Score</th>
              <th className="num-col">Entry</th>
              <th className="num-col">Now</th>
              <th className="num-col">Since built</th>
            </tr>
          </thead>
          <tbody>
            {portfolio.picks.map((p) => {
              const row = bySym.get(p.symbol);
              const c = chg(p.entryPrice, row?.price);
              return [
                <tr key={p.symbol} onClick={() => row && onSelect(row)} tabIndex={0}
                    onKeyDown={(e) => { if (e.key === "Enter" && row) onSelect(row); }}>
                  <td>
                    <span className="sym-cell">
                      <CompanyLogo symbol={p.symbol} sector={p.sector} />
                      <span className="sym-cell-text">
                        <span className="sym num">{p.symbol}</span>
                        <span className="sym-name">{p.name}</span>
                      </span>
                    </span>
                  </td>
                  <td><SectorChip sector={p.sector} /></td>
                  <td className="num-col num">{p.weight.toFixed(1)}%</td>
                  <td>{row ? <ScoreRing stock={row} weights={weights} size={38} /> : <span className="num dim">—</span>}</td>
                  <td className="num-col num dim">{fmtPrice(p.entryPrice, p.symbol, p.currency)}</td>
                  <td className="num-col num">{row ? fmtPrice(row.price, row.symbol, row.currency) : "—"}</td>
                  <td className={`num-col num ${c == null ? "dim" : c >= 0 ? "ap-pos" : "ap-neg"}`}>
                    {c == null ? "—" : `${c >= 0 ? "+" : ""}${(c * 100).toFixed(1)}%`}
                  </td>
                </tr>,
                <tr key={p.symbol + "-why"} className="ap-reason-row">
                  <td colSpan={7} {...(p.reasonEn ? {} : HEBREW)}>{p.reasonEn ?? p.reason}</td>
                </tr>,
              ];
            })}
          </tbody>
        </table>
      </TableScroll>

      <div className="ap-actions">
        <button type="button" className="ghost-btn" onClick={() => exportCsv(portfolio)}>Download CSV</button>
        {canBuild ? buildBtn("Rebuild portfolio") : null}
        <span className="ai-disclaimer">
          AI model portfolio for research, built from scan data. Not investment advice. You can rebuild at most once a day.
        </span>
      </div>
      {error ? <p className="analyze-error" role="alert">{error}</p> : null}
    </div>
  );
}
