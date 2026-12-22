/**
 * One market scan at a time, shared by everyone who asks for it.
 *
 * The scan's raw rows don't depend on the scoring weights, so they're stored
 * once and scored per request. A request is served, in order of preference:
 *   1. from a cached scan covering its tickers (whatever weights that used),
 *   2. by joining the scan already running, if it covers its tickers,
 *   3. by waiting for the running scan to end and then starting its own.
 */
import { spawn } from "child_process";
import { existsSync, readFileSync } from "fs";
import { writeFile } from "fs/promises";
import { join } from "path";
import { dataPath } from "./dataDir";
import { COST, withPythonSlot } from "./pythonPool";
import { applyScores, generateInsight, hasMinData, isValuePlay } from "./scoring";
import { putStock } from "./stockCache";
import { getSector } from "./tickers";
import { DEFAULT_WEIGHTS } from "./types";
import type { ScanResult, ScanWeights, StockRow } from "./types";

export interface RawScan { symbols: string[]; rows: StockRow[]; scannedAt: string; expiresAt: number }
type RowListener = (row: StockRow) => void;
interface Running {
  symbols: Set<string>;
  rows: StockRow[];
  listeners: Set<RowListener>;
  done: Promise<RawScan>;
}
interface State { scans: RawScan[]; running: Running | null; loaded: boolean }

const SCRIPT = join(process.cwd(), "src", "scripts", "yf_fetch.py");
const CACHE_FILE = dataPath(".scan-cache.json");
// Bump when the shape or units of cached rows change; older files are ignored.
const CACHE_VERSION = 7;
const CACHE_TTL_MS = 120 * 60 * 1000;
const MAX_CACHED_SCANS = 2;

const g = globalThis as unknown as { __scanState?: State };
const state: State = (g.__scanState ??= { scans: [], running: null, loaded: false });

function load() {
  if (state.loaded) return;
  state.loaded = true;
  try {
    if (!existsSync(CACHE_FILE)) return;
    const f = JSON.parse(readFileSync(CACHE_FILE, "utf-8")) as { v?: number; scans?: RawScan[] };
    if (f.v === CACHE_VERSION && Array.isArray(f.scans)) state.scans = f.scans.slice(0, MAX_CACHED_SCANS);
  } catch { /* unreadable cache: start empty */ }
}

const covers = (have: Set<string>, want: string[]) => want.every((s) => have.has(s));

function findCached(symbols: string[]): RawScan | null {
  load();
  const now = Date.now();
  state.scans = state.scans.filter((s) => s.expiresAt > now);
  return state.scans.find((s) => covers(new Set(s.symbols), symbols)) ?? null;
}

function store(scan: RawScan) {
  const symbols = new Set(scan.symbols);
  // Newest first; drop older scans this one makes redundant.
  state.scans = [scan, ...state.scans.filter((s) => !covers(symbols, s.symbols))].slice(0, MAX_CACHED_SCANS);
  void writeFile(CACHE_FILE, JSON.stringify({ v: CACHE_VERSION, scans: state.scans }), "utf-8").catch(() => {});
}

export function scoreRow(row: StockRow, weights: ScanWeights): StockRow {
  if (!hasMinData(row)) return row;
  const s = applyScores(row, weights);
  return { ...s, insight: generateInsight(s), isValuePlay: isValuePlay(s) };
}

/** Let the per-stock routes and the daily agent see these rows. */
const share = (row: StockRow) => { if (!row.error) putStock(scoreRow(row, DEFAULT_WEIGHTS)); };

function runPythonScan(symbols: string[], onRow: RowListener): Promise<void> {
  return new Promise((resolve, reject) => {
    const py = spawn("python3", [SCRIPT, "stream", symbols.join(",")], { timeout: 300_000 });
    let buf = "";
    py.stdout.setEncoding("utf-8");
    py.stdout.on("data", (chunk: string) => {
      buf += chunk;
      const lines = buf.split("\n");
      buf = lines.pop() ?? "";
      for (const line of lines) {
        if (!line.trim()) continue;
        try { onRow(JSON.parse(line) as StockRow); } catch { /* skip non-JSON */ }
      }
    });
    py.stderr.on("data", (d: Buffer) => console.error("[yf_fetch stream]", d.toString().slice(0, 200)));
    py.on("error", reject);
    py.on("close", () => resolve());
  });
}

function start(symbols: string[]): Running {
  const run: Running = { symbols: new Set(symbols), rows: [], listeners: new Set(), done: null as never };
  run.done = withPythonSlot(COST.scan, () => runPythonScan(symbols, (row) => {
    row.sector = getSector(row.symbol);
    row.asOf = new Date().toISOString();
    run.rows.push(row);
    share(row);
    for (const l of run.listeners) l(row);
  })).then(() => {
    const scan: RawScan = {
      symbols, rows: run.rows, scannedAt: new Date().toISOString(), expiresAt: Date.now() + CACHE_TTL_MS,
    };
    // Never cache an empty or price-only scan; small scans get a lower bar.
    const min = Math.min(20, Math.max(5, Math.floor(symbols.length / 2)));
    if (run.rows.filter(hasMinData).length >= min) store(scan);
    // Watchlist alerts, off to the side: the scan's visitors don't wait for Telegram.
    void import("./watch").then((w) => w.checkWatches(scan.rows)).catch((e) => console.error("[watch]", e));
    return scan;
  }).finally(() => { if (state.running === run) state.running = null; });
  state.running = run;
  return run;
}

/**
 * Get a scan covering `symbols`. When it comes from a live scan, `onRow` gets
 * every row as it arrives (including those that arrived before joining).
 * `isActive` stops a request that was waiting its turn after its client left.
 */
export async function getScan(
  symbols: string[], onRow: RowListener, isActive: () => boolean,
): Promise<{ scan: RawScan; live: boolean } | null> {
  const want = new Set(symbols);
  const pick = (s: RawScan): RawScan => ({ ...s, rows: s.rows.filter((r) => want.has(r.symbol)) });
  while (isActive()) {
    const cached = findCached(symbols);
    if (cached) {
      const scan = pick(cached);
      scan.rows.forEach(share);
      return { scan, live: false };
    }
    const running = state.running;
    if (running && !covers(running.symbols, symbols)) {
      await running.done.catch(() => {});
      continue;
    }
    const run = running ?? start(symbols);
    const listener: RowListener = (r) => { if (want.has(r.symbol)) onRow(r); };
    run.rows.forEach(listener);
    run.listeners.add(listener);
    try {
      return { scan: pick(await run.done), live: true };
    } finally {
      run.listeners.delete(listener);
    }
  }
  return null;
}

/** Score and rank a scan for one set of weights. Built per request, never stored. */
export function rankScan(scan: RawScan, weights: ScanWeights): ScanResult {
  const valid = scan.rows
    .filter(hasMinData)
    .map((r) => scoreRow(r, weights))
    .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
    .map((r, i) => ({ ...r, rank: i + 1 }));
  return { valid, scannedAt: scan.scannedAt, weights };
}
