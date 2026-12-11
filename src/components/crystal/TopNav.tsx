"use client";

import { PILLARS } from "@/lib/pillars";

/** Brand mark: the score ring in miniature — five pillar arcs. */
function BrandMark() {
  const size = 22, w = 4, r = (size - w) / 2, c = 2 * Math.PI * r, seg = c / PILLARS.length;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ transform: "rotate(-90deg)" }} aria-hidden="true">
      {PILLARS.map((p, i) => (
        <circle key={p.key} cx={size / 2} cy={size / 2} r={r} fill="none" stroke={p.color} strokeWidth={w}
          strokeDasharray={`${seg - 1.6} ${c - seg + 1.6}`} strokeDashoffset={-i * seg} />
      ))}
    </svg>
  );
}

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
  return (
    <header className="topnav">
      <div className="topnav-inner">
        <div className="brand">
          <BrandMark />
          <span className="brand-name">StockAgent</span>
        </div>

        <nav className="nav-controls" aria-label="Scan controls">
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
          <div className="seg seg-size" role="group" aria-label="How many stocks to scan">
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
          <button className="ghost-btn export-btn" disabled={!resultsCount} onClick={onExportCsv} title="Download the current list as a CSV file">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="7 10 12 15 17 10" />
              <line x1="12" y1="15" x2="12" y2="3" />
            </svg>
            Download CSV
          </button>
          <button
            className={`run-btn${scanning ? " scanning" : ""}`}
            onClick={onRunScan}
            disabled={scanning}
          >
            {scanning ? (
              <>
                <span className="live-dot" aria-hidden="true" />
                Scanning {Math.round(progress * 100)}%
              </>
            ) : (
              <>
                Run scan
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
