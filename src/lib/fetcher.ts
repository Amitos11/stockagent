/**
 * Data fetcher — delegates to yf_fetch.py via Python subprocess.
 * Identical data pipeline to the original Streamlit app.
 */

import { execFile } from "child_process";
import { join } from "path";
import { COST, withPythonSlot } from "./pythonPool";
import type {
  StockRow, NewsItem, Management, QuarterlyData,
  ForwardEstimates, EarningsHistory, CandleData, AnalystData, LookupError,
} from "./types";

// ── subprocess helper ──────────────────────────────────────────────────────────

const SCRIPT = join(process.cwd(), "src", "scripts", "yf_fetch.py");
const PYTHON = process.platform === "win32" ? "python" : "python3";

// Identical calls made while one is running share its result.
const inFlight = new Map<string, Promise<unknown>>();

function runPython(cmd: string, arg: string, timeoutMs = 30_000): Promise<unknown> {
  const key = `${cmd} ${arg}`;
  let job = inFlight.get(key);
  if (!job) {
    const cost = cmd === "candles" ? COST.light : COST.yfinance;
    job = withPythonSlot(cost, () => execPython(cmd, arg, timeoutMs))
      .finally(() => inFlight.delete(key));
    inFlight.set(key, job);
  }
  return job;
}

function execPython(cmd: string, arg: string, timeoutMs: number): Promise<unknown> {
  return new Promise((resolve, reject) => {
    execFile(
      PYTHON,
      [SCRIPT, cmd, arg],
      { timeout: timeoutMs, maxBuffer: 10 * 1024 * 1024 },
      (err, stdout, stderr) => {
        if (err) {
          // Try to parse whatever stdout we got first
          const trimmed = stdout?.trim();
          if (trimmed) {
            try { return resolve(JSON.parse(trimmed)); } catch { /* fall through */ }
          }
          return reject(new Error(stderr?.slice(0, 200) ?? err.message));
        }
        try {
          resolve(JSON.parse(stdout.trim()));
        } catch {
          reject(new Error(`JSON parse error: ${stdout.slice(0, 200)}`));
        }
      }
    );
  });
}

/** HTTP status for a failed single-stock lookup. */
export const ERROR_STATUS: Record<LookupError, number> = { unknown_symbol: 404, rate_limited: 429, upstream: 502 };

// ── public API ─────────────────────────────────────────────────────────────────

export async function fetchStock(symbol: string): Promise<StockRow> {
  try {
    const data = await runPython("stock", symbol, 25_000) as StockRow;
    data.asOf = new Date().toISOString();
    return data;
  } catch (err) {
    console.error(`[stock] ${symbol}:`, String(err).slice(0, 200));
    return { symbol, error: "data source failed", errorCode: "upstream" };
  }
}

export async function fetchCandleHistory(symbol: string): Promise<CandleData[]> {
  try {
    const data = await runPython("candles", symbol, 20_000) as CandleData[];
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

export async function fetchEarningsBatch(symbols: string[]): Promise<Record<string, EarningsHistory>> {
  if (!symbols.length) return {};
  try {
    const data = await runPython("earnings_batch", symbols.join(","), 45_000) as Record<string, EarningsHistory>;
    return data && typeof data === "object" ? data : {};
  } catch {
    return {};
  }
}

export interface Enrichment {
  news: NewsItem[];
  management: Management;
  quarterly: QuarterlyData;
  forecasts: ForwardEstimates;
  lastEarnings: EarningsHistory;
  analyst: AnalystData;
  sector?: string;
  industry?: string;
}

/** Detail for one stock (news, officers, quarter, estimates, analysts) in one Python call. */
export async function fetchFullEnrich(symbol: string): Promise<Enrichment> {
  let data: Partial<Enrichment> = {};
  try { data = await runPython("enrich", symbol, 40_000) as Partial<Enrichment>; } catch { /* all empty */ }
  return {
    news:         data.news         ?? [],
    management:   data.management   ?? {},
    quarterly:    data.quarterly    ?? {},
    forecasts:    data.forecasts    ?? {},
    lastEarnings: data.lastEarnings ?? {},
    analyst:      data.analyst      ?? {},
    sector:       data.sector,
    industry:     data.industry,
  };
}
