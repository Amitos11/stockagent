/**
 * GET /api/score/NVDA: a stock's score with the default weights, as JSON.
 * Public, no key. Documented for users on /api-docs: keep the two in step.
 */
import { NextRequest, NextResponse } from "next/server";
import { ERROR_STATUS } from "@/lib/fetcher";
import { hasMinData } from "@/lib/scoring";
import { cachedScore, lookupScore } from "@/lib/score";
import type { StockRow } from "@/lib/types";

export const dynamic = "force-dynamic";

const WINDOW_MS = 60_000;
const PER_CLIENT = 60;
/** Stocks not in the cache start a Python process each, so they're capped for everyone together. */
const LOOKUPS = 30;

interface Limits { start: number; clients: Map<string, number>; lookups: number }
const g = globalThis as unknown as { __scoreLimits?: Limits };

function limits(): Limits {
  if (!g.__scoreLimits || Date.now() - g.__scoreLimits.start >= WINDOW_MS) {
    g.__scoreLimits = { start: Date.now(), clients: new Map(), lookups: 0 };
  }
  return g.__scoreLimits;
}

const fail = (status: number, symbol: string, errorCode: string, error: string, headers?: HeadersInit) =>
  NextResponse.json({ symbol, error, errorCode }, { status, headers });

const tooMany = (symbol: string, l: Limits) => {
  const wait = Math.max(1, Math.ceil((l.start + WINDOW_MS - Date.now()) / 1000));
  return fail(429, symbol, "rate_limited", `Too many requests. Try again in ${wait} seconds.`, { "Retry-After": String(wait) });
};

const r1 = (v?: number | null) => (v == null ? null : Math.round(v * 10) / 10);
const r4 = (v?: number | null) => (v == null ? null : Math.round(v * 1e4) / 1e4);

function toJson(r: StockRow) {
  const ok = hasMinData(r);
  return {
    symbol: r.symbol,
    name: r.name ?? null,
    score: ok ? r1(r.score) : null,
    pillars: ok ? {
      growth: r1(r.qualityGrowth),
      profitability: r1(r.qualityProfitability),
      valuation: r1(r.qualityValuation),
      outlook: r1(r.qualityOutlook ?? 50),
      sentiment: r1(r.qualitySentiment ?? 50),
    } : null,
    neutralPillars: ok ? [...(r.outlookMissing ? ["outlook"] : []), ...(r.sentimentMissing ? ["sentiment"] : [])] : [],
    price: r.price ?? null,
    currency: r.currency ?? null,
    peRatio: r1(r.peRatio),
    revenueGrowth: r4(r.revenueGrowth),
    operatingMargin: r4(r.operatingMargin),
    nextEarnings: r.nextEarnings || null,
    nextEarningsConfirmed: r.nextEarnings ? !!r.nextEarningsConfirmed : null,
    asOf: r.asOf ?? null,
  };
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ symbol: string }> }) {
  const symbol = (await params).symbol.toUpperCase();
  const l = limits();
  const client = req.headers.get("cf-connecting-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "local";
  const used = (l.clients.get(client) ?? 0) + 1;
  l.clients.set(client, used);
  if (used > PER_CLIENT) return tooMany(symbol, l);

  if (!/^[A-Z0-9][A-Z0-9.\-]{0,11}$/.test(symbol)) return fail(404, symbol, "unknown_symbol", "unknown symbol");

  let row = cachedScore(symbol);
  if (!row) {
    if (++l.lookups > LOOKUPS) return tooMany(symbol, l);
    row = await lookupScore(symbol);
  }
  if (row.error) {
    const code = row.errorCode ?? "upstream";
    return fail(ERROR_STATUS[code], symbol, code, row.error);
  }
  return NextResponse.json(toJson(row));
}
