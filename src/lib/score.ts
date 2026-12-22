/** One stock's score for /api/score and the Telegram watchlist: default weights, 30-minute cache. */
import { fetchStock } from "./fetcher";
import { applyScores, hasMinData } from "./scoring";
import { getStock } from "./stockCache";
import { DEFAULT_WEIGHTS } from "./types";
import type { StockRow } from "./types";

const TTL_MS = 30 * 60_000;
const MAX_ENTRIES = 1000;

const g = globalThis as unknown as { __scoreCache?: Map<string, StockRow> };
const cache = (g.__scoreCache ??= new Map<string, StockRow>());

const isFresh = (r?: StockRow | null): r is StockRow =>
  !!r && !r.error && !!r.asOf && Date.now() - Date.parse(r.asOf) < TTL_MS;

/** A P/E alone isn't enough: funds have one, and nothing else to score. */
export const isScored = (r: StockRow) =>
  hasMinData(r) && [r.revenueGrowth, r.earningsGrowth, r.operatingMargin, r.profitMargin, r.roe].some((v) => v != null);

const scored = (r: StockRow): StockRow => (hasMinData(r) ? applyScores(r, DEFAULT_WEIGHTS) : r);

/** A row under 30 minutes old, from here or from a recent scan. */
export function cachedScore(symbol: string): StockRow | null {
  const own = cache.get(symbol);
  if (isFresh(own)) return own;
  const scan = getStock(symbol);
  return isFresh(scan) ? scored(scan) : null;
}

/** Like cachedScore, but looks the stock up when needed. Failures come back with `error`. */
export async function lookupScore(symbol: string): Promise<StockRow> {
  const hit = cachedScore(symbol);
  if (hit) return hit;
  const row = await fetchStock(symbol);
  if (row.error) return row;
  const out = scored(row);
  if (cache.size >= MAX_ENTRIES) cache.delete(cache.keys().next().value!); // oldest first
  cache.delete(symbol);
  cache.set(symbol, out);
  return out;
}
