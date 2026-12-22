"use client";

import { useState, useCallback, useMemo, useEffect, useRef } from "react";
import type { StockRow, ScanWeights, EarningsHistory, LookupError } from "@/lib/types";
import { DEFAULT_WEIGHTS } from "@/lib/types";
import { computeWeightedScore, hasMinData, isValuePlay } from "@/lib/scoring";
import { buildSectorPEMap } from "@/lib/signals";
import { downloadCsv } from "@/lib/csv";
import { ALL_TICKERS, BUFFETT_QUOTES, COMPANY_COUNT, oneListingEach } from "@/lib/tickers";

import { Hero }            from "@/components/crystal/Hero";
import { TopNav }          from "@/components/crystal/TopNav";
import { ControlsPanel }   from "@/components/crystal/ControlsPanel";
import { MetricCards }     from "@/components/crystal/MetricCards";
import { Tabs }            from "@/components/crystal/Tabs";
import type { TabId }      from "@/components/crystal/Tabs";
import { ResultsTable }    from "@/components/crystal/ResultsTable";
import { SectorBreakdown } from "@/components/crystal/SectorBreakdown";
import { Heatmap }         from "@/components/crystal/Heatmap";
import { StockDrawer }     from "@/components/crystal/StockDrawer";
import { EarningsWeek }    from "@/components/crystal/EarningsWeek";
import { AiPortfolio }     from "@/components/crystal/AiPortfolio";
import { TrackRecord }     from "@/components/crystal/TrackRecord";
import { DataAsOf, Footer, Methodology } from "@/components/crystal/Methodology";

const WATCHLIST_KEY = "stockagent-watchlist-v1";

function loadWatchlist(): Set<string> {
  if (typeof window === "undefined") return new Set();
  try { return new Set(JSON.parse(localStorage.getItem(WATCHLIST_KEY) ?? "[]")); }
  catch { return new Set(); }
}
function saveWatchlist(s: Set<string>) {
  localStorage.setItem(WATCHLIST_KEY, JSON.stringify([...s]));
}

const LOOKUP_ERRORS: Record<LookupError, (sym: string) => string> = {
  unknown_symbol: (s) => `Unknown symbol "${s}". Use the US ticker, or add .TA for Tel Aviv.`,
  rate_limited:   (s) => `Yahoo is limiting requests right now, so ${s} couldn't load. Try again in a minute.`,
  upstream:       (s) => `Yahoo Finance didn't return data for ${s}. The symbol may be fine — try again.`,
};

const WEIGHTS_KEY = "stockagent-weights-v1";

/** Saved weights, or null when there are none or they don't form a valid 100%. */
function loadWeights(): ScanWeights | null {
  try {
    const w = JSON.parse(localStorage.getItem(WEIGHTS_KEY) ?? "null") as ScanWeights | null;
    const keys = Object.keys(DEFAULT_WEIGHTS) as (keyof ScanWeights)[];
    if (!w || !keys.every((k) => Number.isFinite(w[k]) && w[k] >= 0)) return null;
    return keys.reduce((s, k) => s + w[k], 0) === 100 ? w : null;
  } catch { return null; }
}

function exportCsv(rows: StockRow[]) {
  const pct = (v?: number | null) => (v != null ? (v * 100).toFixed(1) : "");
  downloadCsv(`stockagent-${new Date().toISOString().slice(0, 10)}.csv`, [
    ["Symbol", "Name", "Sector", "Score", "Price", "Currency", "Day%", "P/E", "RevGrowth%", "OpMargin%", "MarketCap"],
    ...rows.map((r) => [
      r.symbol, r.name, r.sector, (r.score ?? 0).toFixed(1), r.price, r.currency, r.dayChange,
      r.peRatio, pct(r.revenueGrowth), pct(r.operatingMargin), r.marketCap,
    ]),
  ]);
}

export default function DashboardPage() {
  const [partialRows, setPartialRows]     = useState<StockRow[]>([]);
  const [scanning, setScanning]           = useState(false);
  const [progress, setProgress]           = useState(0);
  const [selectedStock, setSelectedStock] = useState<StockRow | null>(null);
  const [newestSymbol, setNewestSymbol]   = useState("");
  const [activeTab, setActiveTab]         = useState<TabId>("top10");
  const [marketFilter, setMarketFilter]   = useState<string>("All");
  const [scanSize, setScanSize]           = useState<number | string>(500);
  const [buffett, setBuffett]             = useState(false);
  const [search, setSearch]               = useState("");
  const [heroCollapsed, setHeroCollapsed] = useState(false);
  const [watchlist, setWatchlist]         = useState<Set<string>>(new Set());
  const [weights, setWeightsState]        = useState<ScanWeights>(DEFAULT_WEIGHTS);
  const [analyzing, setAnalyzing]         = useState(false);
  const [analyzeError, setAnalyzeError]   = useState("");
  const [scannedAt, setScannedAt]         = useState<string | null>(null);
  const [showMethod, setShowMethod]       = useState(false);
  const [earningsMap, setEarningsMap]     = useState<Record<string, EarningsHistory>>({});

  useEffect(() => {
    setWatchlist(loadWatchlist());
    const saved = loadWeights();
    if (saved) setWeightsState(saved);
  }, []);

  const setWeights = useCallback((w: ScanWeights) => {
    setWeightsState(w);
    try { localStorage.setItem(WEIGHTS_KEY, JSON.stringify(w)); } catch { /* private mode */ }
  }, []);

  const dailyQuote = useMemo((): [string, string] | null => {
    const day = new Date().getDate();
    const q = BUFFETT_QUOTES[day % BUFFETT_QUOTES.length];
    return q ? [q.text, q.context] : null;
  }, []);

  const toggleWatch = useCallback((symbol: string) => {
    setWatchlist((prev) => {
      const next = new Set(prev);
      if (next.has(symbol)) next.delete(symbol); else next.add(symbol);
      saveWatchlist(next);
      return next;
    });
  }, []);

  const totalTickers = useMemo(() => {
    const limit = scanSize === "All" ? ALL_TICKERS.length : Number(scanSize);
    return Math.min(ALL_TICKERS.length, limit);
  }, [scanSize]);

  const runScan = useCallback(async () => {
    if (scanning) return;
    setScanning(true);
    setPartialRows([]);
    setProgress(0);
    setHeroCollapsed(true);

    const params = new URLSearchParams({
      growth:        String(weights.growth),
      profitability: String(weights.profitability),
      valuation:     String(weights.valuation),
      outlook:       String(weights.outlook),
      sentiment:     String(weights.sentiment),
      limit:         scanSize === "All" ? "9999" : String(scanSize),
    });

    const es = new EventSource(`/api/scan/stream?${params}`);
    const accumulated: StockRow[] = [];

    // Server sends unnamed SSE events — all arrive as "message" with {type, data}
    es.onmessage = (e) => {
      const { type, data } = JSON.parse(e.data) as { type: string; data?: unknown };

      if (type === "stock") {
        const row: StockRow = (data as { row: StockRow }).row;
        const idx = accumulated.findIndex((r) => r.symbol === row.symbol);
        if (idx >= 0) accumulated[idx] = row; else accumulated.push(row);
        const sorted = [...accumulated].sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
        setPartialRows(sorted);
        setNewestSymbol(row.symbol);
        const total = (data as { total?: number }).total ?? totalTickers;
        if (total > 0) setProgress(accumulated.length / total);
      } else if (type === "complete") {
        // Cache path: a cached result arrives as a SINGLE complete event with the
        // full ranked payload and no preceding stock events. Hydrate the table
        // from it, otherwise repeat scans of the same weights/size show nothing.
        if (accumulated.length === 0 && data) {
          const result = data as { valid?: StockRow[] };
          const rows = result.valid ?? [];
          if (rows.length) {
            accumulated.push(...rows);
            setPartialRows([...rows].sort((a, b) => (b.score ?? 0) - (a.score ?? 0)));
          }
        }
        setScannedAt((data as { scannedAt?: string } | undefined)?.scannedAt ?? null);
        es.close();
        setScanning(false);
        setProgress(1);
      } else if (type === "error") {
        es.close();
        setScanning(false);
      }
    };

    es.onerror = () => { es.close(); setScanning(false); };
  }, [scanning, weights, marketFilter, scanSize, totalTickers]);

  // Analyze any ticker on demand — even one the scan never covered.
  const analyzeTicker = useCallback(async (raw: string) => {
    const sym = raw.trim().toUpperCase();
    if (!sym || analyzing) return;
    setAnalyzing(true);
    setAnalyzeError("");
    try {
      const qs = new URLSearchParams({
        growth:        String(weights.growth),
        profitability: String(weights.profitability),
        valuation:     String(weights.valuation),
        outlook:       String(weights.outlook),
        sentiment:     String(weights.sentiment),
      });
      const res = await fetch(`/api/stock/${encodeURIComponent(sym)}?${qs}`);
      const row = (await res.json().catch(() => ({ errorCode: "upstream" }))) as StockRow;
      if (!res.ok || row.error || row.price == null) {
        setAnalyzeError(LOOKUP_ERRORS[row.errorCode ?? "upstream"](sym));
        return;
      }
      // Fold it into the result set so it stays available, then open the drawer.
      setPartialRows((prev) =>
        prev.some((r) => r.symbol === row.symbol) ? prev : [...prev, row]
      );
      setSelectedStock(row);
    } catch {
      setAnalyzeError(`Couldn't reach StockAgent to look up ${sym}. Check your connection and try again.`);
    } finally {
      setAnalyzing(false);
    }
  }, [analyzing, weights]);

  // Deep link: ?ticker=NVDA opens that stock straight away, no scan needed.
  const deepLinked = useRef(false);
  useEffect(() => {
    if (deepLinked.current) return;
    deepLinked.current = true;
    const t = new URLSearchParams(window.location.search).get("ticker")?.trim() ?? "";
    if (/^[A-Za-z0-9.\-]{1,12}$/.test(t)) void analyzeTicker(t);
  }, [analyzeTicker]);

  // Keep the URL in step with the open drawer so it can be shared.
  const openSymbol = selectedStock?.symbol;
  const hadOpen = useRef(false);
  useEffect(() => {
    if (!openSymbol && !hadOpen.current) return; // nothing opened yet: leave a pending link alone
    hadOpen.current = true;
    const url = new URL(window.location.href);
    if (openSymbol) url.searchParams.set("ticker", openSymbol); else url.searchParams.delete("ticker");
    window.history.replaceState(window.history.state, "", url);
  }, [openSymbol]);

  // Re-rank instantly when weights change — no server round-trip
  // Rows without enough data to score are left out, so nothing ranks at 0 for
  // lack of data.
  const scoredRows = useMemo(() => {
    if (!partialRows.length) return [];
    return partialRows
      .filter(hasMinData)
      .map((r) => ({ ...r, score: computeWeightedScore(r, weights) }))
      .sort((a, b) => b.score - a.score);
  }, [partialRows, weights]);
  // Rankings show a dual-listed company once; search and the watchlist see both.
  const liveRows = useMemo(() => oneListingEach(scoredRows), [scoredRows]);

  const query = search.trim().toLowerCase();
  const searchRows = useMemo(() => (
    query ? scoredRows.filter((r) =>
      r.symbol.toLowerCase().includes(query) || (r.name ?? "").toLowerCase().includes(query)) : []
  ), [scoredRows, query]);

  const filteredRows = useMemo(() => {
    if (query) return searchRows; // a search covers the whole scan, whatever the filters
    let rows = scoredRows;
    if (marketFilter !== "All") {
      rows = rows.filter((r) =>
        marketFilter === "US" ? !r.symbol.endsWith(".TA") : r.symbol.endsWith(".TA")
      );
    }
    rows = oneListingEach(rows); // after the market filter: Israel keeps TEVA.TA
    return buffett ? rows.filter((r) => isValuePlay(r)) : rows;
  }, [scoredRows, searchRows, query, marketFilter, buffett]);

  const top10Rows    = useMemo(() => filteredRows.slice(0, 10), [filteredRows]);
  const valuePlays   = useMemo(() => filteredRows.filter((r) => isValuePlay(r)), [filteredRows]);
  const watchlistRows = useMemo(() => scoredRows.filter((r) => watchlist.has(r.symbol)), [scoredRows, watchlist]);
  const sectorPEMap  = useMemo(() => buildSectorPEMap(liveRows), [liveRows]);

  const tabCounts = useMemo(() => ({
    top10:     top10Rows.length,
    all:       filteredRows.length,
    value:     valuePlays.length,
    watchlist: watchlistRows.length,
  }), [top10Rows, filteredRows, valuePlays, watchlistRows]);

  // Keep drawer stock data fresh as re-ranks arrive
  useEffect(() => {
    if (!selectedStock) return;
    const updated = scoredRows.find((r) => r.symbol === selectedStock.symbol);
    if (updated) setSelectedStock(updated);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scoredRows]);

  // Score the open stock with the weights in use. A looked-up row arrives scored
  // with the default weights, which used to show a different score than the table.
  const drawerStock = useMemo(
    () => selectedStock && { ...selectedStock, score: computeWeightedScore(selectedStock, weights) },
    [selectedStock, weights],
  );

  const tableRows =
    query                     ? searchRows :
    activeTab === "top10"     ? top10Rows :
    activeTab === "value"     ? valuePlays :
    activeTab === "watchlist" ? watchlistRows :
    filteredRows;

  // Lazy-load earnings beat/miss for the rows actually on screen (capped).
  // Earnings data is per-stock and slow, so we never fetch it for all 500 —
  // only the visible tab's first rows, and only symbols we haven't seen.
  const visibleSymbols = useMemo(
    () => tableRows.slice(0, 30).map((r) => r.symbol),
    [tableRows]
  );
  useEffect(() => {
    if (scanning) return;
    const missing = visibleSymbols.filter((s) => !(s in earningsMap));
    if (!missing.length) return;
    let cancelled = false;
    fetch(`/api/earnings?symbols=${encodeURIComponent(missing.join(","))}`)
      .then((r) => (r.ok ? r.json() : {}))
      .then((data: Record<string, EarningsHistory>) => {
        if (cancelled) return;
        // Record every requested symbol (even ones with no data) so we don't refetch.
        setEarningsMap((prev) => {
          const next = { ...prev };
          for (const s of missing) next[s] = data[s] ?? {};
          return next;
        });
      })
      .catch(() => { /* leave unmarked */ });
    return () => { cancelled = true; };
  }, [visibleSymbols, scanning]); // eslint-disable-line react-hooks/exhaustive-deps

  // Make sure this month's AI portfolio exists once a scan has finished. The
  // server builds only if the month has none yet (and sends it to Telegram),
  // so repeated scans or visitors don't add cost.
  const portfolioChecked = useRef(false);
  useEffect(() => {
    if (scanning || progress < 1 || portfolioChecked.current) return;
    portfolioChecked.current = true;
    fetch("/api/ai-portfolio?auto=1", { method: "POST" }).catch(() => { /* best effort */ });
  }, [scanning, progress]);

  const emptyHint =
    !liveRows.length && !scanning          ? "Run a scan to see results" :
    query && !searchRows.length            ? `No scanned stock matches "${search.trim()}". Use Analyze to look up any ticker.` :
    activeTab === "watchlist" && !watchlistRows.length ? "Star stocks to build your watchlist" :
    activeTab === "value" && !valuePlays.length ? "No value plays with current filters" :
    undefined;

  return (
    <>
      <div className="bg-glows" aria-hidden="true">
        <div className="bgg g1" /><div className="bgg g2" /><div className="bgg g3" />
      </div>

      <TopNav
        market={marketFilter}
        setMarket={setMarketFilter}
        scanSize={scanSize}
        setScanSize={setScanSize}
        onRunScan={runScan}
        scanning={scanning}
        progress={progress}
        resultsCount={liveRows.length}
        onExportCsv={() => exportCsv(filteredRows)}
      />

      <main className="main-layout">
        <Hero collapsed={heroCollapsed} quote={dailyQuote} glow={scanning ? 1.4 : 1} />

        <ControlsPanel
          weights={weights}
          setWeights={setWeights}
          buffett={buffett}
          setBuffett={setBuffett}
          search={search}
          setSearch={(v) => { setSearch(v); setAnalyzeError(""); }}
          tilt
          onAnalyze={analyzeTicker}
          analyzing={analyzing}
          analyzeError={analyzeError}
          hasExactMatch={scoredRows.some((r) => r.symbol === search.trim().toUpperCase())}
        />

        {liveRows.length > 0 || scanning ? (
          <>
            <MetricCards rows={liveRows} scanning={scanning} tilt />
            {scannedAt && !scanning ? <EarningsWeek rows={liveRows} onSelect={setSelectedStock} /> : null}
            <Tabs tab={activeTab} setTab={setActiveTab} counts={tabCounts} />
            <DataAsOf scannedAt={scannedAt} scanning={scanning} onMethod={() => setShowMethod(true)} />
            {query && (activeTab === "top10" || activeTab === "value" || activeTab === "watchlist") ? (
              <p className="search-note">
                {searchRows.length} {searchRows.length === 1 ? "match" : "matches"} for “{search.trim()}” in the whole scan
              </p>
            ) : null}

            {activeTab === "aiport" ? (
              <AiPortfolio rows={liveRows} weights={weights} scanning={scanning} onSelect={setSelectedStock} />
            ) : activeTab === "sectors" ? (
              <SectorBreakdown rows={filteredRows} onSelect={setSelectedStock} />
            ) : activeTab === "heatmap" ? (
              <Heatmap rows={filteredRows} onSelect={setSelectedStock} />
            ) : (
              <ResultsTable
                rows={tableRows}
                weights={weights}
                onSelect={setSelectedStock}
                scanning={scanning}
                newest={newestSymbol}
                watchlist={watchlist}
                onToggleWatch={toggleWatch}
                sectorPEMap={sectorPEMap}
                emptyHint={emptyHint}
                earningsMap={earningsMap}
              />
            )}
          </>
        ) : (
          <div className="empty-state glass depth-1">
            <p className="empty-hint">Click <strong>Run Scan</strong> to scan {COMPANY_COUNT} companies</p>
          </div>
        )}
        <TrackRecord />
        <Footer onMethod={() => setShowMethod(true)} />
      </main>

      <Methodology open={showMethod} onClose={() => setShowMethod(false)} weights={weights} />

      {drawerStock && (
        <StockDrawer
          stock={drawerStock}
          weights={weights}
          sectorPEMap={sectorPEMap}
          onClose={() => setSelectedStock(null)}
          watched={watchlist.has(drawerStock.symbol)}
          onToggleWatch={() => toggleWatch(drawerStock.symbol)}
        />
      )}
    </>
  );
}
