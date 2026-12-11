/**
 * GET /api/ai-pick?market=All|US|IL
 *
 * The AI's recommended stock of the day: Claude reads the top candidates from
 * the latest scan and picks the single best one, with a short explanation.
 * It is a separate opinion layered on top of the objective score — it never
 * changes any score or ranking.
 *
 * Cost control: one Claude call per market per day (Israel time), cached in
 * memory and on disk, so at most three calls a day no matter how many people
 * load the page. Candidates are read from the server's own scan data, never
 * from the request, so the endpoint can't be fed arbitrary input.
 *
 * Needs ANTHROPIC_API_KEY. Without it the endpoint answers
 * { available: false, reason: "no_key" } and the UI simply hides the card.
 */

import { NextRequest, NextResponse } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { readFileSync, writeFileSync, existsSync } from "fs";
import { join } from "path";
import { getAllStocks } from "@/lib/stockCache";
import { computeWeightedScore, hasMinData } from "@/lib/scoring";
import { riskFlags, buildSectorPEMap, healthTier } from "@/lib/signals";
import { DEFAULT_WEIGHTS } from "@/lib/types";
import type { StockRow } from "@/lib/types";

export const dynamic = "force-dynamic";

const MODEL = "claude-haiku-5-5";
const CANDIDATES = 20;
const CACHE_FILE = join(process.cwd(), ".ai-pick-cache.json");

const PickSchema = z.object({
  symbol: z.string(),
  headline: z.string(),
  reasoning: z.string(),
  risk: z.string(),
  runnersUp: z.array(z.string()),
});
export type AiPick = z.infer<typeof PickSchema>;

interface CacheEntry { pick: AiPick; date: string; market: string; model: string; createdAt: string }

// ── cache (memory + disk; Render's disk resets on deploy, which is fine) ──────
const memCache = new Map<string, CacheEntry>();
const inFlight = new Map<string, Promise<CacheEntry | { error: string }>>();
try {
  if (existsSync(CACHE_FILE)) {
    for (const [k, v] of Object.entries(JSON.parse(readFileSync(CACHE_FILE, "utf-8")) as Record<string, CacheEntry>)) {
      memCache.set(k, v);
    }
  }
} catch { /* start empty */ }
function saveCache() {
  try { writeFileSync(CACHE_FILE, JSON.stringify(Object.fromEntries(memCache)), "utf-8"); } catch { /* ignore */ }
}

const todayInIsrael = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem" }).format(new Date()); // YYYY-MM-DD

// ── candidates ────────────────────────────────────────────────────────────────
function pickCandidates(market: string): StockRow[] {
  const rows = getAllStocks().filter((r) => !r.error && hasMinData(r) && r.qualityGrowth != null);
  const inMarket = rows.filter((r) =>
    market === "US" ? !r.symbol.endsWith(".TA") : market === "IL" ? r.symbol.endsWith(".TA") : true,
  );
  return inMarket
    .map((r) => ({ r, s: computeWeightedScore(r, DEFAULT_WEIGHTS) }))
    .sort((a, b) => b.s - a.s)
    .slice(0, CANDIDATES)
    .map(({ r, s }) => ({ ...r, score: s }));
}

const pct = (v?: number | null) => (v == null ? "n/a" : `${(v * 100).toFixed(0)}%`);
const num = (v?: number | null, d = 1) => (v == null ? "n/a" : v.toFixed(d));

function describe(r: StockRow, sectorPE: Record<string, number>): string {
  const flags = riskFlags(r, sectorPE).map((f) => f.label).join("; ") || "none";
  const upside = r.targetMeanPrice && r.price ? pct(r.targetMeanPrice / r.price - 1) : "n/a";
  const mix = r.analystBuy != null ? `${r.analystBuy} buy / ${r.analystHold ?? 0} hold / ${r.analystSell ?? 0} sell` : "no coverage";
  return [
    `${r.symbol} — ${r.name ?? ""} (${r.symbol.endsWith(".TA") ? "Tel Aviv" : "US"}, ${r.sector ?? "n/a"})`,
    `  composite score ${num(r.score, 0)}/100 | pillar quality: growth ${num(r.qualityGrowth, 0)}, profitability ${num(r.qualityProfitability, 0)}, valuation ${num(r.qualityValuation, 0)}, outlook ${num(r.qualityOutlook ?? null, 0)}, sentiment ${num(r.qualitySentiment ?? null, 0)}`,
    `  P/E ${num(r.peRatio)}, forward P/E ${num(r.forwardPE)}, revenue growth ${pct(r.revenueGrowth)}, earnings growth ${pct(r.earningsGrowth)}, operating margin ${pct(r.operatingMargin)}, ROE ${pct(r.roe)}, debt/equity ${num(r.debtToEquity, 0)}%`,
    `  next-year estimates: revenue ${pct(r.fwdRevenueGrowth)}, EPS ${pct(r.fwdEpsGrowth)}; upside to analyst target ${upside}; analysts ${mix}`,
    `  price trend: 1 month ${pct(r.momentum1m)}, 3 months ${pct(r.momentum3m)}, vs 200-day average ${pct(r.priceVsMa200)}, vs 52-week high ${pct(r.offHigh)}`,
    `  balance sheet: ${healthTier(r).label}; risk flags: ${flags}`,
  ].join("\n");
}

const SYSTEM = `You are the stock-picking analyst inside StockAgent, a stock screener used by a private investor in Israel who buys both US stocks and Tel Aviv (TASE) stocks.

You receive today's strongest candidates from the screener, with their metrics. Choose the ONE stock you would most recommend researching as a long-term buy today.

How to choose:
- A high composite score alone is not enough. Prefer a stock whose strengths are broad (several pillars strong) and whose risks are limited.
- Weigh business quality (growth, profitability), valuation, analysts' forward estimates, the current price trend, and balance-sheet risk together.
- Be wary of a stock the market is selling hard, unless its fundamentals and outlook clearly justify buying into the weakness; say so if you pick one.
- "n/a" means the data is missing; don't treat it as good or bad.
- Use only the data given. Do not invent facts, news or events about the companies.

Write for a non-professional, in plain English:
- headline: under 12 words, why this stock.
- reasoning: 2-3 sentences citing the specific numbers that decided it, and why it beat the other strong candidates.
- risk: one sentence on the main thing that could make this a poor pick.
- runnersUp: up to 2 other symbols from the list worth a look (may be empty).
- symbol and runnersUp must be copied exactly from the candidate list.`;

async function generate(market: string, date: string): Promise<CacheEntry | { error: string }> {
  const candidates = pickCandidates(market);
  if (candidates.length < 3) return { error: "no_data" };
  const sectorPE = buildSectorPEMap(getAllStocks());
  const list = candidates.map((r) => describe(r, sectorPE)).join("\n\n");
  const scope = market === "US" ? "US stocks only" : market === "IL" ? "Tel Aviv (TASE) stocks only" : "US and Tel Aviv stocks";

  const client = new Anthropic();
  try {
    const response = await client.messages.parse({
      model: MODEL,
      max_tokens: 4000,
      system: SYSTEM,
      messages: [{
        role: "user",
        content: `Date: ${date}. Universe: ${scope}. Candidates (${candidates.length}), strongest composite score first:\n\n${list}`,
      }],
      output_config: { format: zodOutputFormat(PickSchema) },
    });

    if (response.stop_reason === "refusal") return { error: "refused" };
    const pick = response.parsed_output;
    if (!pick) return { error: "unparseable" };

    // The model must choose from the list it was given.
    const allowed = new Set(candidates.map((c) => c.symbol));
    if (!allowed.has(pick.symbol)) return { error: "invalid_symbol" };
    pick.runnersUp = pick.runnersUp.filter((s) => allowed.has(s) && s !== pick.symbol).slice(0, 2);

    return { pick, date, market, model: MODEL, createdAt: new Date().toISOString() };
  } catch (error) {
    if (error instanceof Anthropic.AuthenticationError) return { error: "bad_key" };
    if (error instanceof Anthropic.RateLimitError) return { error: "rate_limited" };
    if (error instanceof Anthropic.APIError) {
      console.error(`[ai-pick] API error ${error.status}: ${error.message}`);
      return { error: "api_error" };
    }
    console.error("[ai-pick] failed:", error);
    return { error: "failed" };
  }
}

// Local design preview only — never active in production.
function mockEntry(market: string, date: string): CacheEntry | null {
  const top = pickCandidates(market);
  if (!top.length) return null;
  return {
    date, market, model: "mock", createdAt: new Date().toISOString(),
    pick: {
      symbol: top[Math.min(2, top.length - 1)].symbol,
      headline: "Sample text — the real pick appears once an API key is set",
      reasoning: "This is placeholder text for previewing the design locally. With ANTHROPIC_API_KEY set, Claude writes 2–3 sentences here explaining which numbers decided the pick.",
      risk: "Placeholder: the main risk of the pick appears here.",
      runnersUp: top.slice(0, 2).map((r) => r.symbol),
    },
  };
}

export async function GET(req: NextRequest) {
  const raw = req.nextUrl.searchParams.get("market") ?? "All";
  const market = raw === "US" || raw === "IL" ? raw : "All";
  const date = todayInIsrael();
  const key = `${date}:${market}`;

  const cached = memCache.get(key);
  if (cached) return NextResponse.json({ available: true, ...cached });

  if (process.env.AI_PICK_MOCK === "1" && process.env.NODE_ENV !== "production") {
    const m = mockEntry(market, date);
    return NextResponse.json(m ? { available: true, ...m } : { available: false, reason: "no_data" });
  }

  if (!process.env.ANTHROPIC_API_KEY) {
    return NextResponse.json({ available: false, reason: "no_key" });
  }

  // One call per key even if several requests arrive at once.
  let job = inFlight.get(key);
  if (!job) {
    job = generate(market, date);
    inFlight.set(key, job);
  }
  const result = await job;
  inFlight.delete(key);

  if ("error" in result) {
    // "no_data" = the scan hasn't run yet on this server; the client retries after its scan.
    return NextResponse.json({ available: false, reason: result.error });
  }
  memCache.set(key, result);
  // Keep only today's entries.
  for (const k of memCache.keys()) if (!k.startsWith(date)) memCache.delete(k);
  saveCache();
  return NextResponse.json({ available: true, ...result });
}
