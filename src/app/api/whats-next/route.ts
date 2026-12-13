/**
 * POST /api/whats-next?symbol=ELAL.TA
 *
 * "What's next" for one company: an AI model searches the web for what the
 * company itself has said about the coming quarters (guidance, launches,
 * contracts), upcoming events, and sector tailwinds/headwinds (fuel prices,
 * war/ceasefire, rates, budgets...), and returns a short brief with sources.
 *
 * It is an opinion layer next to the objective score — it never changes it.
 *
 * Cost control (OpenAI, paid per use):
 *  - runs only when the user presses the button for a stock (never in a scan)
 *  - each analysis is kept for 7 days and served free from cache after that
 *  - at most DAILY_LIMIT new analyses per day (Israel time), for everyone
 *  - at most MAX_SEARCHES web searches per analysis
 *
 * Needs OPENAI_API_KEY. Model can be overridden with OPENAI_MODEL.
 */

import { dataPath } from "@/lib/dataDir";
import { NextRequest, NextResponse } from "next/server";
import OpenAI from "openai";
import { readFileSync, writeFileSync, existsSync } from "fs";
import { join } from "path";
import { getStock } from "@/lib/stockCache";
import type { StockRow } from "@/lib/types";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const MODEL = process.env.OPENAI_MODEL || "gpt-6.1-terra";
const DAILY_LIMIT = 5;
const MAX_SEARCHES = 4;
const TTL_MS = 7 * 24 * 3600 * 1000;
const CACHE_FILE = dataPath(".whats-next-cache.json");

interface Item { text: string; url?: string; title?: string; when?: string }
interface Analysis {
  summary: string;
  companySaid: Item[];
  upcoming: Item[];
  tailwinds: Item[];
  headwinds: Item[];
}
interface Entry { analysis: Analysis; createdAt: number; model: string }
interface Store { entries: Record<string, Entry>; usage: { date: string; count: number } }

// ── persistence (Render's disk resets on deploy; that only clears the cache) ──
const g = globalThis as unknown as { __whatsNext?: Store };
function store(): Store {
  if (g.__whatsNext) return g.__whatsNext;
  let s: Store = { entries: {}, usage: { date: "", count: 0 } };
  try { if (existsSync(CACHE_FILE)) s = JSON.parse(readFileSync(CACHE_FILE, "utf-8")) as Store; } catch { /* fresh */ }
  g.__whatsNext = s;
  return s;
}
function save() { try { writeFileSync(CACHE_FILE, JSON.stringify(store()), "utf-8"); } catch { /* ignore */ } }

const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem" }).format(new Date());
function remainingToday(): number {
  const u = store().usage;
  return u.date === today() ? Math.max(0, DAILY_LIMIT - u.count) : DAILY_LIMIT;
}
function countUse() {
  const s = store();
  if (s.usage.date !== today()) s.usage = { date: today(), count: 0 };
  s.usage.count += 1;
}

// ── prompt ────────────────────────────────────────────────────────────────────
function context(sym: string, row: StockRow | null): string {
  if (!row) return `Ticker: ${sym}`;
  const pct = (v?: number | null) => (v == null ? "n/a" : `${(v * 100).toFixed(0)}%`);
  return [
    `Ticker: ${sym} — ${row.name ?? ""} (${sym.endsWith(".TA") ? "Tel Aviv Stock Exchange" : "US market"}, sector: ${row.sector ?? "n/a"}${row.industry ? `, ${row.industry}` : ""})`,
    `Recent numbers from the screener: revenue growth ${pct(row.revenueGrowth)}, earnings growth ${pct(row.earningsGrowth)}, operating margin ${pct(row.operatingMargin)}, price change 3 months ${pct(row.momentum3m)}, vs 52-week high ${pct(row.offHigh)}.`,
  ].join("\n");
}

const INSTRUCTIONS = `You are a research assistant for a private investor in Israel. Using web search, find FORWARD-LOOKING information about the company below — what could move the business and the stock in the next 3–12 months. Focus on:
1. companySaid: what the company itself announced or guided (guidance, product launches, new markets, contracts/orders, buybacks, expansions). Prefer the company's own reports, earnings releases, investor presentations, and for Tel Aviv companies their TASE/MAYA filings.
2. upcoming: dated or expected events (next earnings date, product launch, regulatory decision, tender result, major event like a sports tournament or election that affects this business). Put the date or period in "when".
3. tailwinds: external developments that help it (e.g. falling fuel prices for an airline, ceasefire for tourism, rising defense budgets for a defense contractor, rate cuts for banks/real estate).
4. headwinds: external developments that hurt it.

Rules:
- Use only public information you found in your searches, and only things from roughly the last 6 months. If you found nothing for a section, return an empty list — never invent.
- Every item must say concretely what happened or is expected, with numbers/dates when available, in 1–2 short sentences.
- For each item, put the URL of the source page you used in "url" (exactly as found) and its title in "title".
- At most 4 items per section, most important first.
- "summary": 2 sentences — the single most important forward-looking point, then the main risk.
- Write all text in Hebrew (plain, everyday language; keep company names and tickers in English).

Reply with ONLY a JSON object, no markdown fences:
{"summary": string, "companySaid": [{"text": string, "url": string, "title": string}], "upcoming": [{"when": string, "text": string, "url": string, "title": string}], "tailwinds": [{"text": string, "url": string, "title": string}], "headwinds": [{"text": string, "url": string, "title": string}]}`;

function parseAnalysis(text: string): Analysis | null {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const o = JSON.parse(text.slice(start, end + 1)) as Partial<Analysis>;
    const list = (v: unknown): Item[] =>
      Array.isArray(v)
        ? v.filter((x): x is Item => !!x && typeof (x as Item).text === "string" && (x as Item).text.trim() !== "").slice(0, 4)
        : [];
    if (typeof o.summary !== "string") return null;
    return {
      summary: o.summary,
      companySaid: list(o.companySaid),
      upcoming: list(o.upcoming),
      tailwinds: list(o.tailwinds),
      headwinds: list(o.headwinds),
    };
  } catch {
    return null;
  }
}

/** Keep only links that actually came out of the searches (no made-up URLs). */
function keepRealLinks(a: Analysis, seen: Set<string>): Analysis {
  const norm = (u: string) => u.replace(/[?#].*$/, "").replace(/\/$/, "");
  const known = new Set([...seen].map(norm));
  const fix = (items: Item[]) =>
    items.map((it) => (it.url && known.has(norm(it.url)) ? it : { ...it, url: undefined, title: undefined }));
  return { ...a, companySaid: fix(a.companySaid), upcoming: fix(a.upcoming), tailwinds: fix(a.tailwinds), headwinds: fix(a.headwinds) };
}

const inFlight = new Map<string, Promise<Entry | { error: string }>>();

async function research(sym: string): Promise<Entry | { error: string }> {
  const client = new OpenAI();
  try {
    const response = await client.responses.create({
      model: MODEL,
      tools: [{ type: "web_search", search_context_size: "medium" }],
      max_tool_calls: MAX_SEARCHES,
      include: ["web_search_call.action.sources"],
      instructions: INSTRUCTIONS,
      input: `${context(sym, getStock(sym))}\nToday's date: ${today()}.`,
    });

    // Collect every URL the searches actually returned or cited.
    const seen = new Set<string>();
    for (const item of response.output ?? []) {
      if (item.type === "web_search_call") {
        const action = (item as unknown as { action?: { sources?: { url?: string }[] } }).action;
        for (const s of action?.sources ?? []) if (s.url) seen.add(s.url);
      }
      if (item.type === "message") {
        for (const c of item.content ?? []) {
          if (c.type === "output_text") {
            for (const a of c.annotations ?? []) if (a.type === "url_citation") seen.add(a.url);
          }
        }
      }
    }

    const parsed = parseAnalysis(response.output_text ?? "");
    if (!parsed) {
      console.error("[whats-next] unparseable output:", (response.output_text ?? "").slice(0, 300));
      return { error: "unparseable" };
    }
    return { analysis: keepRealLinks(parsed, seen), createdAt: Date.now(), model: MODEL };
  } catch (error) {
    if (error instanceof OpenAI.AuthenticationError) return { error: "bad_key" };
    if (error instanceof OpenAI.RateLimitError) return { error: "rate_limited" };
    if (error instanceof OpenAI.APIError) {
      console.error(`[whats-next] OpenAI ${error.status}: ${error.message}`);
      return { error: error.status === 402 || /quota|billing|credit/i.test(error.message) ? "no_credit" : "api_error" };
    }
    console.error("[whats-next] failed:", error);
    return { error: "failed" };
  }
}

function lookup(sym: string): Entry | null {
  const e = store().entries[sym];
  if (!e) return null;
  if (Date.now() - e.createdAt > TTL_MS) { delete store().entries[sym]; return null; }
  return e;
}

/** GET: cached analysis only (free) + how many fresh analyses are left today. */
export async function GET(req: NextRequest) {
  const sym = (req.nextUrl.searchParams.get("symbol") ?? "").toUpperCase().trim();
  const enabled = !!process.env.OPENAI_API_KEY;
  const e = sym ? lookup(sym) : null;
  return NextResponse.json({ enabled, remaining: remainingToday(), ...(e ? { cached: true, ...e } : { cached: false }) });
}

/** POST: run a fresh analysis (counts against the daily limit) unless cached. */
export async function POST(req: NextRequest) {
  const sym = (req.nextUrl.searchParams.get("symbol") ?? "").toUpperCase().trim();
  if (!/^[A-Z0-9.\-]{1,15}$/.test(sym)) return NextResponse.json({ error: "bad_symbol" }, { status: 400 });
  if (!process.env.OPENAI_API_KEY) return NextResponse.json({ error: "no_key" }, { status: 503 });

  const cached = lookup(sym);
  if (cached) return NextResponse.json({ cached: true, remaining: remainingToday(), ...cached });

  let job = inFlight.get(sym);
  if (!job) {
    if (remainingToday() <= 0) {
      return NextResponse.json({ error: "daily_limit", remaining: 0 }, { status: 429 });
    }
    countUse(); // count before the call so parallel clicks can't exceed the limit
    save();
    job = research(sym);
    inFlight.set(sym, job);
  }
  const result = await job;
  inFlight.delete(sym);

  if ("error" in result) {
    // These failures happen before OpenAI bills anything — give the use back.
    if (["bad_key", "no_credit", "rate_limited"].includes(result.error)) {
      const u = store().usage;
      if (u.date === today() && u.count > 0) u.count -= 1;
      save();
    }
    return NextResponse.json({ error: result.error, remaining: remainingToday() }, { status: 502 });
  }
  store().entries[sym] = result;
  save();
  return NextResponse.json({ cached: false, remaining: remainingToday(), ...result });
}
