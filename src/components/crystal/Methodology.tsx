"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import type { ScanWeights } from "@/lib/types";
import { DEFAULT_WEIGHTS } from "@/lib/types";

/** When the numbers on screen were fetched, and how to read them. */
export function DataAsOf({ scannedAt, scanning, onMethod }: {
  scannedAt: string | null; scanning: boolean; onMethod: () => void;
}) {
  const when = scannedAt
    ? new Date(scannedAt).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })
    : null;
  return (
    <p className="data-asof">
      {scanning ? "Fetching live data…" : when ? `Data as of ${when}` : "Data from a single lookup, not a full scan"}
      <button type="button" className="text-btn" onClick={onMethod}>How scores work</button>
    </p>
  );
}

export function Footer({ onMethod }: { onMethod: () => void }) {
  return (
    <footer className="site-footer">
      <p>Source: Yahoo Finance via yfinance. Quotes can be delayed.</p>
      <p>Scores are quantitative estimates, not investment advice.</p>
      <button type="button" className="text-btn" onClick={onMethod}>How scores work</button>
      <Link className="text-btn" href="/api-docs">API</Link>
    </footer>
  );
}

const PILLARS: { key: keyof ScanWeights; name: string; color: string; text: string }[] = [
  { key: "growth", name: "Growth", color: "#22d3ee",
    text: "Latest-quarter growth against a year earlier. Full marks at 50% for earnings per share and 30% for revenue." },
  { key: "profitability", name: "Profitability", color: "#a78bfa",
    text: "Operating margin and return on equity. Full marks at 25% for each." },
  { key: "valuation", name: "Valuation", color: "#fbbf24",
    text: "Trailing P/E. Full marks at 10 or less, half at 20, close to zero from 40. A company without a profit gets 0. One-off gains, such as selling a business, don't count as profit." },
  { key: "outlook", name: "Future outlook", color: "#f472b6",
    text: "What analysts expect: next-year revenue and earnings growth, upside to their price target, and their buy or sell rating." },
  { key: "sentiment", name: "Market sentiment", color: "#60a5fa",
    text: "How the stock has been trading: 1 and 3-month moves, distance from its 200-day average and from its 52-week high." },
];

const BANDS = [
  { range: "70 and up", name: "Strong", color: "#34d399", text: "Good on most pillars at once." },
  { range: "50 to 70", name: "Mixed", color: "#fbbf24", text: "Strong in places, held back in others." },
  { range: "Under 50", name: "Weak", color: "#f87171", text: "Weak on several pillars, or key figures are missing." },
];

export function Methodology({ open, onClose, weights }: { open: boolean; onClose: () => void; weights: ScanWeights }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  const custom = PILLARS.some((p) => weights[p.key] !== DEFAULT_WEIGHTS[p.key]);

  return (
    <dialog
      ref={ref}
      className="method"
      aria-labelledby="method-title"
      onClose={onClose}
      onClick={(e) => { if (e.target === ref.current) onClose(); }}
    >
      <div className="method-body">
        <header className="method-head">
          <h2 id="method-title" className="panel-title">How scores work</h2>
          <button className="drawer-close" onClick={onClose} aria-label="Close">✕</button>
        </header>
        <p>
          Every stock gets a score from 0 to 100. Five pillars are each rated 0 to 100, then combined by weight.
          A score of 85 means the company rates well on nearly everything measured here. It isn&apos;t a forecast
          of the share price.
        </p>

        <h3>Reading a score</h3>
        <ul className="method-bands">
          {BANDS.map((b) => (
            <li key={b.name}>
              <b style={{ color: b.color }}>{b.name}</b>
              <span className="num">{b.range}</span>
              <span>{b.text}</span>
            </li>
          ))}
        </ul>

        <h3>The five pillars</h3>
        <ul className="method-pillars">
          {PILLARS.map((p) => (
            <li key={p.key}>
              <div className="method-pillar-head">
                <b style={{ color: p.color }}>{p.name}</b>
                <span className="num">
                  {DEFAULT_WEIGHTS[p.key]}%{custom ? ` (yours: ${weights[p.key]}%)` : ""}
                </span>
              </div>
              <p>{p.text}</p>
            </li>
          ))}
        </ul>
        <p>You can change the weights with the sliders. The ranking updates at once.</p>

        <h3>When data is missing</h3>
        <p>
          No analyst coverage or no price history: that pillar is scored as neutral, 50 out of 100, and marked
          with a dash. One missing figure inside a pillar also counts as neutral. If both growth or both
          profitability figures are missing, that pillar gets 0. Companies with too little data to score are
          left out of the rankings.
        </p>

        <h3>Debt check</h3>
        <p>High debt or low cash against short-term bills lowers the final score by up to 28%.</p>

        <h3>Where the data comes from</h3>
        <p>
          Yahoo Finance, for US stocks and the Tel Aviv Stock Exchange. A scan is reused for up to two hours, so
          check the “Data as of” time. A company listed in both markets is ranked once, by its US listing.
        </p>
        <p className="method-legal">Scores are quantitative estimates, not investment advice.</p>
      </div>
    </dialog>
  );
}
