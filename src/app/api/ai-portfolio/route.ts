/**
 * /api/ai-portfolio — the "StockAgent AI portfolio".
 *
 * An AI model reads the latest scan (≈80 strong candidates across every
 * sector) and builds a diversified model portfolio of 8–12 stocks with a
 * weight and a one-line reason for each. Entry prices and the build date are
 * recorded so the user can measure the portfolio's performance over time.
 *
 * GET  → this month's portfolio (if any), free.
 * POST → build it (or rebuild — at most once a day). ?auto=1 builds only if
 *        this month has no portfolio yet (used after scans and by the daily
 *        GitHub job). Every build is sent to Telegram as a permanent record.
 *        ~3–5¢ per build, using
 *        the same OPENAI_API_KEY as "What's next". No web search: it works
 *        from the scan data only.
 *
 * The server, not the model, enforces the rules: symbols must come from the
 * candidate list, at most 2 per sector, weights normalised to 100%.
 */

import { dataPath } from "@/lib/dataDir";
import { NextRequest, NextResponse } from "next/server";
import OpenAI from "openai";
import { zodTextFormat } from "openai/helpers/zod";
import { z } from "zod";
import { readFileSync, writeFileSync, existsSync } from "fs";
import { join } from "path";
import { getAllStocks } from "@/lib/stockCache";
import { oneListingEach } from "@/lib/tickers";
import { computeWeightedScore, hasMinData } from "@/lib/scoring";
import { riskFlags, buildSectorPEMap, healthTier } from "@/lib/signals";
import { DEFAULT_WEIGHTS } from "@/lib/types";
import type { StockRow } from "@/lib/types";
import { fmtPrice } from "@/lib/formatters";
import { sendTelegram, telegramConfigured, escapeHtml as esc } from "@/lib/telegram";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const MODEL = process.env.OPENAI_MODEL || "gpt-6.1-terra";
const CACHE_FILE = dataPath(".ai-portfolio.json");
const MAX_PER_SECTOR = 2;

const Schema = z.object({
  strategy: z.string(),
  strategyEn: z.string(),
  picks: z.array(z.object({ symbol: z.string(), weight: z.number(), reason: z.string(), reasonEn: z.string() })),
});

export interface PortfolioPick {
  symbol: string; name: string; sector: string;
  weight: number;
  /** Hebrew, for the owner's Telegram. */
  reason: string;
  /** English, for the site. Missing on portfolios built before it existed. */
  reasonEn?: string;
  entryPrice: number | null; currency: string;
}
export interface Portfolio {
  month: string; builtOn: string; createdAt: number; model: string;
  strategy: string; strategyEn?: string; picks: PortfolioPick[];
}

// ── persistence ───────────────────────────────────────────────────────────────
const g = globalThis as unknown as { __aiPortfolio?: Portfolio | null };
// The month's portfolio as committed to the repo (seed/ai-portfolio.json).
// Render wipes runtime files on every deploy; without a Disk, this keeps a
// redeploy from silently building a second, different portfolio mid-month.
const SEED_FILE = join(process.cwd(), "seed", "ai-portfolio.json");

function load(): Portfolio | null {
  if (g.__aiPortfolio !== undefined) return g.__aiPortfolio;
  let p: Portfolio | null = null;
  try { if (existsSync(CACHE_FILE)) p = JSON.parse(readFileSync(CACHE_FILE, "utf-8")) as Portfolio; } catch { /* ignore */ }
  if (!p) {
    try {
      const seed = existsSync(SEED_FILE) ? (JSON.parse(readFileSync(SEED_FILE, "utf-8")) as Portfolio) : null;
      if (seed && seed.month === thisMonth()) p = seed;
    } catch { /* ignore */ }
  }
  if (p) p.picks = p.picks.map(toShekels);
  g.__aiPortfolio = p;
  return p;
}
/** Portfolios saved before prices were normalised recorded TASE entries in agorot. */
function toShekels(k: PortfolioPick): PortfolioPick {
  return k.currency === "ILA" ? { ...k, entryPrice: k.entryPrice != null ? k.entryPrice / 100 : null, currency: "ILS" } : k;
}
function persist(p: Portfolio) {
  g.__aiPortfolio = p;
  try { writeFileSync(CACHE_FILE, JSON.stringify(p), "utf-8"); } catch { /* ignore */ }
}

const israelDate = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem" }).format(new Date());
const thisMonth = () => israelDate().slice(0, 7);

// ── candidates: the best of every sector plus the best overall ────────────────
function candidates(): StockRow[] {
  const rows = oneListingEach(getAllStocks())
    .filter((r) => !r.error && hasMinData(r) && r.qualityGrowth != null && r.price)
    .map((r) => ({ ...r, score: computeWeightedScore(r, DEFAULT_WEIGHTS) }))
    .sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
  const picked = new Map<string, StockRow>();
  const perSector = new Map<string, number>();
  for (const r of rows) {
    const s = r.sector ?? "Other";
    if ((perSector.get(s) ?? 0) < 6) { picked.set(r.symbol, r); perSector.set(s, (perSector.get(s) ?? 0) + 1); }
  }
  for (const r of rows.slice(0, 30)) picked.set(r.symbol, r);
  return [...picked.values()].sort((a, b) => (b.score ?? 0) - (a.score ?? 0)).slice(0, 90);
}

const pct = (v?: number | null) => (v == null ? "n/a" : `${(v * 100).toFixed(0)}%`);
const n = (v?: number | null, d = 0) => (v == null ? "n/a" : v.toFixed(d));

function line(r: StockRow, sectorPE: Record<string, number>): string {
  const flags = riskFlags(r, sectorPE).map((f) => f.label).join("/") || "none";
  const upside = r.targetMeanPrice && r.price ? pct(r.targetMeanPrice / r.price - 1) : "n/a";
  return `${r.symbol} | ${r.name ?? ""} | ${r.symbol.endsWith(".TA") ? "IL" : "US"} | ${r.sector ?? "Other"} | score ${n(r.score)} | growth ${n(r.qualityGrowth)} profit ${n(r.qualityProfitability)} value ${n(r.qualityValuation)} outlook ${n(r.qualityOutlook ?? null)} sentiment ${n(r.qualitySentiment ?? null)} | P/E ${n(r.peRatio, 1)} fwdP/E ${n(r.forwardPE, 1)} | rev ${pct(r.revenueGrowth)} eps ${pct(r.earningsGrowth)} margin ${pct(r.operatingMargin)} | next-yr rev ${pct(r.fwdRevenueGrowth)} | upside ${upside} | 3m ${pct(r.momentum3m)} | health ${healthTier(r).label} | flags ${flags}`;
}

const INSTRUCTIONS = `You are the portfolio manager of "StockAgent", a stock screener used by a private investor in Israel who buys US stocks and Tel Aviv (TASE) stocks, and prefers Israeli stocks when they are genuinely strong.

From the candidate list (today's strongest stocks of every sector, one per line), build ONE diversified long-term model portfolio:
- 8 to 12 stocks, at most ${MAX_PER_SECTOR} from the same sector, covering at least 5 different sectors.
- Include Israeli (IL) stocks where they are among the strongest options — aim for roughly a third of the portfolio if quality allows, but never add a weak stock just to reach a quota.
- Prefer broad quality (several strong pillars), healthy balance sheets, reasonable valuation and positive analyst outlook. Be cautious with stocks under heavy selling pressure or with severe risk flags; if you include one, the reason must say why.
- Weights in percent, summing to 100; no single stock above 15%.
- Use only symbols exactly as they appear in the list. Use only the data given; don't invent facts.
- "strategy": 2-3 sentences in Hebrew describing the portfolio's overall logic and balance.
- Each "reason": one sentence in Hebrew citing the specific numbers that earned it a place (keep tickers/company names in English).
- "strategyEn" and each "reasonEn": the same text in plain English.`;

async function build(): Promise<Portfolio | { error: string }> {
  const cands = candidates();
  if (cands.length < 15) return { error: "no_data" };
  const sectorPE = buildSectorPEMap(getAllStocks());
  const bySym = new Map(cands.map((c) => [c.symbol, c]));

  const client = new OpenAI();
  try {
    const response = await client.responses.parse({
      model: MODEL,
      instructions: INSTRUCTIONS,
      input: `Date: ${israelDate()}. Candidates (${cands.length}):\n${cands.map((c) => line(c, sectorPE)).join("\n")}`,
      text: { format: zodTextFormat(Schema, "portfolio") },
    });
    const out = response.output_parsed;
    if (!out) return { error: "unparseable" };

    // Enforce the rules server-side.
    const perSector = new Map<string, number>();
    const seen = new Set<string>();
    const kept = out.picks.filter((p) => {
      const row = bySym.get(p.symbol);
      if (!row || seen.has(p.symbol) || !(p.weight > 0)) return false;
      const s = row.sector ?? "Other";
      if ((perSector.get(s) ?? 0) >= MAX_PER_SECTOR) return false;
      perSector.set(s, (perSector.get(s) ?? 0) + 1);
      seen.add(p.symbol);
      return true;
    }).slice(0, 12);
    if (kept.length < 5) return { error: "too_few_valid" };

    const total = kept.reduce((s, p) => s + p.weight, 0);
    const picks: PortfolioPick[] = kept.map((p) => {
      const row = bySym.get(p.symbol)!;
      return {
        symbol: p.symbol, name: row.name ?? p.symbol, sector: row.sector ?? "Other",
        weight: Math.round((p.weight / total) * 1000) / 10,
        reason: p.reason, reasonEn: p.reasonEn,
        entryPrice: row.price ?? null, currency: row.currency ?? (p.symbol.endsWith(".TA") ? "ILS" : "USD"),
      };
    });

    return { month: thisMonth(), builtOn: israelDate(), createdAt: Date.now(), model: MODEL, strategy: out.strategy, strategyEn: out.strategyEn, picks };
  } catch (error) {
    if (error instanceof OpenAI.AuthenticationError) return { error: "bad_key" };
    if (error instanceof OpenAI.RateLimitError) return { error: "rate_limited" };
    if (error instanceof OpenAI.APIError) {
      console.error(`[ai-portfolio] OpenAI ${error.status}: ${error.message}`);
      return { error: error.status === 402 || /quota|billing|credit/i.test(error.message) ? "no_credit" : "api_error" };
    }
    console.error("[ai-portfolio] failed:", error);
    return { error: "failed" };
  }
}

/** Telegram record of a freshly built portfolio — the user's permanent copy. */
function telegramText(p: Portfolio): string {
  const [y, m, d] = p.builtOn.split("-");
  const il = p.picks.filter((k) => k.symbol.endsWith(".TA")).length;
  const lines = [
    `📊 <b>StockAgent — תיק ה-AI לחודש ${m}/${y}</b>`,
    `נבנה ב-${d}.${m}.${y} · ${p.picks.length} מניות · ${il} ישראליות / ${p.picks.length - il} אמריקאיות`,
    "",
    esc(p.strategy),
    "",
  ];
  p.picks.forEach((k, i) => {
    lines.push(`${i + 1}. <b>${esc(k.symbol)}</b> — ${esc(k.name)} · <b>${k.weight.toFixed(1)}%</b> · כניסה ${esc(fmtPrice(k.entryPrice, k.symbol, k.currency))}`);
    lines.push(`   ${esc(k.reason)}`);
  });
  lines.push("");
  lines.push("<i>שמור את ההודעה הזו כרישום — מחירי הכניסה כאן הם נקודת המדידה. מידע לצורכי מחקר, לא ייעוץ השקעות.</i>");
  return lines.join("\n");
}

let inFlight: Promise<Portfolio | { error: string }> | null = null;

export async function GET() {
  const p = load();
  return NextResponse.json({
    enabled: !!process.env.OPENAI_API_KEY,
    portfolio: p,
    canBuild: !p || p.builtOn !== israelDate(),
  });
}

export async function POST(req: NextRequest) {
  if (!process.env.OPENAI_API_KEY) return NextResponse.json({ error: "no_key" }, { status: 503 });
  const auto = req.nextUrl.searchParams.get("auto") === "1";
  const current = load();
  if (auto && current && current.month === thisMonth()) {
    return NextResponse.json({ skipped: "already_built_this_month", portfolio: current });
  }
  if (current && current.builtOn === israelDate()) {
    return NextResponse.json({ error: "already_built_today", portfolio: current }, { status: 429 });
  }
  if (!inFlight) inFlight = build();
  const result = await inFlight;
  inFlight = null;
  if ("error" in result) return NextResponse.json({ error: result.error }, { status: 502 });
  persist(result);
  const sent = telegramConfigured() ? await sendTelegram(telegramText(result)) : false;
  return NextResponse.json({ portfolio: result, canBuild: false, sentToTelegram: sent });
}
