"use client";

import { useState } from "react";
import type { ScanWeights } from "@/lib/types";
import { PILLARS, PRESETS, matchPreset } from "@/lib/pillars";

type Pillar = (typeof PILLARS)[number];

function WeightSlider({ meta, value, onChange }: { meta: Pillar; value: number; onChange: (v: number) => void }) {
  return (
    <div className="weight-row">
      <div className="weight-head">
        <span className="weight-label">
          <span className="weight-dot" style={{ background: meta.color }} />
          {meta.label}
        </span>
        <span className="weight-val num">{value}%</span>
      </div>
      <input
        type="range"
        min="0"
        max="100"
        step="5"
        value={value}
        aria-label={`${meta.label} weight`}
        style={{ "--wc": meta.color, "--wp": value + "%" } as React.CSSProperties}
        onChange={(e) => onChange(+e.target.value)}
      />
      <p className="weight-hint">{meta.hint}</p>
    </div>
  );
}

interface Props {
  weights: ScanWeights;
  setWeights: (w: ScanWeights) => void;
  buffett: boolean;
  setBuffett: (v: boolean) => void;
  search: string;
  setSearch: (v: string) => void;
  onAnalyze?: (symbol: string) => void;
  analyzing?: boolean;
  analyzeError?: string;
  hasExactMatch?: boolean;
}

export function ControlsPanel({
  weights, setWeights, buffett, setBuffett, search, setSearch,
  onAnalyze, analyzing, analyzeError, hasExactMatch,
}: Props) {
  const preset = matchPreset(weights);
  // Dials are tucked away behind the presets until someone wants them.
  const [showDials, setShowDials] = useState(false);
  const dialsOpen = showDials || preset == null;

  // Keep the total at 100: the other dials share the remainder in proportion
  // to their current values (in steps of 5); rounding drift lands on the largest.
  const change = (key: keyof ScanWeights, val: number) => {
    const others = PILLARS.map((m) => m.key).filter((k) => k !== key);
    const rest = 100 - val;
    const sumOthers = others.reduce((s, k) => s + (weights[k] ?? 0), 0);
    const next: ScanWeights = { ...weights, [key]: val };
    for (const k of others) {
      const share = sumOthers === 0 ? 1 / others.length : (weights[k] ?? 0) / sumOthers;
      next[k] = Math.max(0, Math.round((share * rest) / 5) * 5);
    }
    const drift = rest - others.reduce((s, k) => s + next[k], 0);
    if (drift !== 0) {
      const target = [...others].sort((a, b) => next[b] - next[a])[0];
      next[target] = Math.max(0, next[target] + drift);
    }
    setWeights(next);
  };

  return (
    <section className="controls panel" aria-labelledby="controls-title">
      <div className="controls-head">
        <h2 className="panel-title" id="controls-title">What matters to you</h2>
        <button
          className={`buffett-badge${buffett ? " on" : ""}`}
          onClick={() => setBuffett(!buffett)}
          aria-pressed={buffett}
          title="Only keep stocks with P/E under 20 and debt/equity under 50%"
        >
          Buffett filter
          <span className="buffett-rule num">P/E under 20, low debt</span>
        </button>
      </div>

      <div className="presets" role="group" aria-label="Scoring presets">
        {PRESETS.map((p) => (
          <button
            key={p.id}
            type="button"
            className={`preset-btn${preset === p.id ? " on" : ""}`}
            aria-pressed={preset === p.id}
            onClick={() => setWeights(p.weights)}
          >
            {p.label}
          </button>
        ))}
        <button
          type="button"
          className={`preset-btn custom${dialsOpen ? " on" : ""}`}
          aria-expanded={dialsOpen}
          onClick={() => setShowDials((v) => !v)}
        >
          {preset == null ? "Custom" : dialsOpen ? "Hide dials" : "Adjust dials"}
        </button>
      </div>

      <div className="weight-sum" aria-hidden="true">
        {PILLARS.map((m) => (
          <span key={m.key} style={{ width: weights[m.key] + "%", background: m.color }} />
        ))}
      </div>

      {dialsOpen ? (
        <div className="weights">
          {PILLARS.map((m) => (
            <WeightSlider key={m.key} meta={m} value={weights[m.key]} onChange={(v) => change(m.key, v)} />
          ))}
        </div>
      ) : (
        <ul className="weight-summary">
          {PILLARS.map((m) => (
            <li key={m.key}>
              <span className="weight-dot" style={{ background: m.color }} />
              {m.label} <span className="num">{weights[m.key]}%</span>
            </li>
          ))}
        </ul>
      )}

      <label className="search-wrap">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <circle cx="11" cy="11" r="7" />
          <line x1="21" y1="21" x2="16.5" y2="16.5" />
        </svg>
        <input
          className="search-input"
          placeholder="Filter the list, or type any ticker (NVDA, TEVA.TA) and press Enter"
          aria-label="Filter stocks or analyze a ticker"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && search.trim() && onAnalyze && !analyzing) {
              onAnalyze(search.trim().toUpperCase());
            }
          }}
        />
        {search.trim() && onAnalyze ? (
          <button
            type="button"
            className="analyze-btn"
            disabled={analyzing}
            onClick={() => onAnalyze(search.trim().toUpperCase())}
          >
            {analyzing ? "Analyzing…" : `${hasExactMatch ? "Refresh" : "Analyze"} ${search.trim().toUpperCase()}`}
          </button>
        ) : null}
      </label>
      {analyzeError ? <p className="analyze-error" role="alert">{analyzeError}</p> : null}
    </section>
  );
}
