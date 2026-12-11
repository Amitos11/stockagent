/**
 * Shared in-memory stock cache.
 * Populated by the scan stream; read by individual stock lookups.
 * TTL: 30 minutes.
 */
import type { StockRow } from "./types";

const TTL_MS = 30 * 60 * 1000;

interface Entry {
  row: StockRow;
  expiresAt: number;
}

// Next.js may bundle each API route with its own copy of this module, which
// would give every route a separate, empty Map. Keeping the Map on globalThis
// makes it one cache shared by the scan, stock-lookup and AI-pick routes.
const g = globalThis as unknown as { __stockAgentCache?: Map<string, Entry> };
const cache: Map<string, Entry> = (g.__stockAgentCache ??= new Map<string, Entry>());

export function putStock(row: StockRow) {
  if (!row.symbol) return;
  cache.set(row.symbol.toUpperCase(), { row, expiresAt: Date.now() + TTL_MS });
}

export function getStock(symbol: string): StockRow | null {
  const entry = cache.get(symbol.toUpperCase());
  if (!entry) return null;
  if (entry.expiresAt < Date.now()) { cache.delete(symbol.toUpperCase()); return null; }
  return entry.row;
}

/** Every unexpired row — used to pick AI-recommendation candidates server-side. */
export function getAllStocks(): StockRow[] {
  const now = Date.now();
  const out: StockRow[] = [];
  for (const [k, e] of cache) {
    if (e.expiresAt < now) { cache.delete(k); continue; }
    out.push(e.row);
  }
  return out;
}
