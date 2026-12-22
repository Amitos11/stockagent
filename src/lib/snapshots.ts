/**
 * Weekly snapshots, kept in the repo as seed/snapshots.json.
 *
 * .github/workflows/weekly-snapshot.yml asks /api/snapshot for a new one every
 * Saturday and commits it. That commit skips the Render deploy (a deploy wipes
 * runtime files such as the month's AI portfolio), so on Render the list is read
 * from GitHub, with the copy from the last deploy as a fallback.
 */
import { readFileSync } from "fs";
import { join } from "path";
import { getScan, rankScan } from "./scanManager";
import { ALL_TICKERS, ISRAELI_TICKERS, oneListingEach } from "./tickers";
import { DEFAULT_WEIGHTS } from "./types";
import type { Snapshot } from "./trackRecord";

const FILE = "seed/snapshots.json";
const REFRESH_MS = 30 * 60_000;
const BASKET = 10;
/** Fewer scored stocks than this means Yahoo was failing: don't rank on it. */
const MIN_SCORED = 400;

const g = globalThis as unknown as { __snapshots?: { list: Snapshot[]; at: number } };

function bundled(): Snapshot[] {
  try { return JSON.parse(readFileSync(join(process.cwd(), FILE), "utf-8")) as Snapshot[]; } catch { return []; }
}

export async function loadSnapshots(fresh = false): Promise<Snapshot[]> {
  if (!process.env.RENDER) return bundled();
  if (!fresh && g.__snapshots && Date.now() - g.__snapshots.at < REFRESH_MS) return g.__snapshots.list;
  let list = g.__snapshots?.list ?? bundled();
  try {
    const repo = process.env.RENDER_GIT_REPO_SLUG || "Amitos11/stockagent";
    const r = await fetch(`https://raw.githubusercontent.com/${repo}/main/${FILE}`, { cache: "no-store", signal: AbortSignal.timeout(8_000) });
    const remote = r.ok ? ((await r.json()) as Snapshot[]) : null;
    if (Array.isArray(remote)) list = remote;
  } catch { /* GitHub unreachable: keep what we have */ }
  g.__snapshots = { list, at: Date.now() };
  return list;
}

interface Closes { currency: string; days: { date: string; close: number }[] }

/** Daily closes for three months: split-adjusted, dividends not included. */
async function fetchCloses(symbol: string): Promise<Closes> {
  for (let attempt = 0; ; attempt++) {
    try {
      const r = await fetch(
        `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=3mo&interval=1d`,
        { headers: { "User-Agent": "Mozilla/5.0" }, cache: "no-store", signal: AbortSignal.timeout(10_000) },
      );
      const j = (await r.json()) as { chart?: { result?: {
        meta: { currency?: string; gmtoffset?: number }; timestamp?: number[];
        indicators: { quote: { close?: (number | null)[] }[] };
      }[] } };
      const res = j.chart?.result?.[0];
      if (!res?.timestamp) throw new Error(`no closes for ${symbol}`);
      const agorot = res.meta.currency === "ILA";
      const close = res.indicators.quote[0]?.close ?? [];
      const days = res.timestamp.flatMap((t, i) => {
        const c = close[i];
        if (!c) return [];
        return [{ date: new Date((t + (res.meta.gmtoffset ?? 0)) * 1000).toISOString().slice(0, 10), close: agorot ? c / 100 : c }];
      });
      return { currency: agorot ? "ILS" : res.meta.currency ?? "USD", days };
    } catch (e) {
      if (attempt >= 2) throw e;
      await new Promise((ok) => setTimeout(ok, 800 * (attempt + 1)));
    }
  }
}

/** The last close of a finished session before `date`. */
const closeBefore = (c: Closes, date: string) => c.days.filter((d) => d.date < date).at(-1)?.close;

const israelDate = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem" }).format(new Date());

/** This week's snapshot. Nothing is saved here: the GitHub job commits it. */
export async function buildSnapshot(): Promise<Snapshot> {
  const date = israelDate();
  const last = (await loadSnapshots(true)).at(-1);

  const symbols = Array.from(new Set([...ALL_TICKERS, ...ISRAELI_TICKERS]));
  const got = await getScan(symbols, () => {}, () => true);
  const ranked = got ? rankScan(got.scan, DEFAULT_WEIGHTS).valid : [];
  if (ranked.length < MIN_SCORED) throw new Error(`only ${ranked.length} stocks were scored`);
  const top = oneListingEach(ranked).slice(0, BASKET);

  const wanted = Array.from(new Set(["^GSPC", "^TA125.TA", ...top.map((r) => r.symbol), ...(last?.picks ?? []).map((p) => p.symbol)]));
  const closes = new Map<string, Closes>();
  await Promise.all(wanted.map(async (s) => {
    const c = await fetchCloses(s).catch(() => null);
    if (c) closes.set(s, c);
  }));
  const price = (s: string) => {
    const c = closes.get(s);
    const v = c && closeBefore(c, date);
    if (!v) throw new Error(`no close for ${s}`);
    return v;
  };

  const snap: Snapshot = {
    date,
    picks: top.map((r) => ({
      symbol: r.symbol, name: r.name ?? r.symbol, score: Math.round((r.score ?? 0) * 10) / 10,
      price: Math.round(price(r.symbol) * 1e4) / 1e4, currency: closes.get(r.symbol)!.currency,
    })),
    sp500: Math.round(price("^GSPC") * 100) / 100,
    ta125: Math.round(price("^TA125.TA") * 100) / 100,
  };

  if (last && last.date < date) {
    const returns: Record<string, number> = {};
    const missing: string[] = [];
    for (const p of last.picks) {
      const c = closes.get(p.symbol);
      const from = c && closeBefore(c, last.date), to = c && closeBefore(c, date);
      const ratio = from && to ? to / from : null;
      // Tel Aviv charts sometimes carry a corrupt price; a 3x week isn't real.
      if (ratio && ratio > 1 / 3 && ratio < 3) returns[p.symbol] = Math.round((ratio - 1) * 1e6) / 1e6;
      else missing.push(p.symbol);
    }
    if (missing.length > 2) throw new Error(`no return for ${missing.join(", ")}`);
    snap.previous = { date: last.date, returns, ...(missing.length ? { missing } : {}) };
  }
  return snap;
}
