"use client";

import { useEffect, useRef, useState } from "react";

interface Props {
  market: string;
  setMarket: (v: string) => void;
  scanSize: number | string;
  setScanSize: (v: number | string) => void;
  onRunScan: () => void;
  scanning: boolean;
  progress: number;
  resultsCount: number;
  onExportCsv: () => void;
}

export function TopNav({
  market, setMarket,
  scanSize, setScanSize,
  onRunScan, scanning, progress,
  resultsCount, onExportCsv,
}: Props) {
  // Narrow screens keep one row: the filters and export fold behind this toggle.
  const [open, setOpen] = useState(false);
  const header = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => { if (!header.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <header className="topnav" ref={header}>
      <div className="topnav-inner">
        <div className="brand">
          <span className="brand-orb" aria-hidden="true" />
          <span className="brand-name">StockAgent</span>
          <span className="brand-tag">SCREENER</span>
        </div>

        <nav className="nav-controls" aria-label="Scan controls">
          <button
            className="ghost-btn nav-toggle"
            aria-expanded={open}
            aria-controls="nav-options"
            onClick={() => setOpen(!open)}
          >
            Options
          </button>
          <div id="nav-options" className={`nav-options${open ? " open" : ""}`}>
          <div className="seg" role="group" aria-label="Market filter">
            {(["All", "US", "IL"] as const).map((v) => (
              <button
                key={v}
                className={`seg-btn${market === v ? " on" : ""}`}
                onClick={() => setMarket(v)}
              >
                {v === "All" ? "All" : v === "US" ? "🇺🇸 US" : "🇮🇱 Israel"}
              </button>
            ))}
          </div>
          <div className="seg" role="group" aria-label="Scan size">
            {([100, 250, 500, "All"] as const).map((v) => (
              <button
                key={v}
                className={`seg-btn${scanSize === v ? " on" : ""}`}
                onClick={() => setScanSize(v)}
              >
                {v}
              </button>
            ))}
          </div>
          <button className="ghost-btn" disabled={!resultsCount} onClick={onExportCsv}>
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="7 10 12 15 17 10" />
              <line x1="12" y1="15" x2="12" y2="3" />
            </svg>
            Export CSV
          </button>
          </div>
          <button
            className={`run-btn${scanning ? " scanning" : ""}`}
            onClick={() => { setOpen(false); onRunScan(); }}
            disabled={scanning}
          >
            {scanning ? (
              <>
                <span className="live-dot" aria-hidden="true" />
                Scanning {Math.round(progress * 100)}%
              </>
            ) : (
              <>
                Run Scan<span className="run-arrow" aria-hidden="true">→</span>
              </>
            )}
          </button>
        </nav>
      </div>
      <div
        className="progress-beam"
        style={{
          transform: `scaleX(${scanning || progress > 0 ? progress : 0})`,
          opacity: scanning ? 1 : 0,
        }}
        aria-hidden="true"
      />
    </header>
  );
}
