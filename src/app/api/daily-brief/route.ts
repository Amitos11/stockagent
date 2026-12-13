/**
 * /api/daily-brief — the personal agent's morning message.
 *
 * GET   → today's early signals (rules only, free, no AI) + whether today's
 *         brief was sent. Handy to see what the agent is looking at.
 * POST  → build and send the brief to Telegram. Triggered every weekday
 *         morning by a GitHub Actions schedule (.github/workflows/daily-brief.yml).
 *         ?test=1 sends a test brief right away (max 2 a day).
 *
 * Safety: at most ONE real brief per day (Israel date) and only from 09:00
 * Israel time, so even if someone else calls this endpoint, the worst case is
 * the same single ~3¢ message to the owner's Telegram. No web search.
 *
 * Needs: OPENAI_API_KEY, TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID (optional
 * OPENAI_MODEL, APP_URL for the link in the message).
 */

import { NextRequest, NextResponse } from "next/server";
import OpenAI from "openai";
import { zodTextFormat } from "openai/helpers/zod";
import { z } from "zod";
import { readFileSync, writeFileSync, existsSync } from "fs";
import { join } from "path";
import { getAllStocks } from "@/lib/stockCache";
import { findEarlySignals, SIGNAL_LABELS } from "@/lib/earlySignals";
import type { EarlySignal } from "@/lib/earlySignals";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const MODEL = process.env.OPENAI_MODEL || "gpt-6.1-terra";
const APP_URL = process.env.APP_URL || "https://stockagent-zudp.onrender.com";
const STATE_FILE = join(process.cwd(), ".daily-brief.json");
const SEND_FROM_HOUR = 9;
const MAX_TESTS_PER_DAY = 2;

interface State { lastSent: string; tests: { date: string; count: number } }
const g = globalThis as unknown as { __dailyBrief?: State };
function state(): State {
  if (g.__dailyBrief) return g.__dailyBrief;
  let s: State = { lastSent: "", tests: { date: "", count: 0 } };
  try { if (existsSync(STATE_FILE)) s = JSON.parse(readFileSync(STATE_FILE, "utf-8")) as State; } catch { /* fresh */ }
  return (g.__dailyBrief = s);
}
function save() { try { writeFileSync(STATE_FILE, JSON.stringify(state()), "utf-8"); } catch { /* ignore */ } }

const israel = (opts: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem", ...opts }).format(new Date());
const israelDate = () => israel({ year: "numeric", month: "2-digit", day: "2-digit" });
const israelHour = () => Number(israel({ hour: "2-digit", hour12: false }));

function missingConfig(): string[] {
  return ["OPENAI_API_KEY", "TELEGRAM_BOT_TOKEN", "TELEGRAM_CHAT_ID"].filter((k) => !process.env[k]);
}

// ── AI write-up ───────────────────────────────────────────────────────────────
const BriefSchema = z.object({
  mood: z.string(),
  ideas: z.array(z.object({ symbol: z.string(), why: z.string(), risk: z.string() })),
});

const pct = (v?: number | null) => (v == null ? "n/a" : `${(v * 100).toFixed(0)}%`);
function describe(s: EarlySignal): string {
  const r = s.row;
  const upside = r.targetMeanPrice && r.price ? pct(r.targetMeanPrice / r.price - 1) : "n/a";
  return `${r.symbol} | ${r.name ?? ""} | ${r.symbol.endsWith(".TA") ? "Tel Aviv" : "US"} | ${r.sector ?? ""} | signals: ${s.signals.map((x) => SIGNAL_LABELS[x]).join("; ")} | score ${s.score.toFixed(0)} | 1m ${pct(r.momentum1m)} 3m ${pct(r.momentum3m)} vs50d ${pct(r.priceVsMa50)} vs200d ${pct(r.priceVsMa200)} vs high ${pct(r.offHigh)} | rev growth ${pct(r.revenueGrowth)} eps growth ${pct(r.earningsGrowth)} margin ${pct(r.operatingMargin)} P/E ${r.peRatio?.toFixed(1) ?? "n/a"} | next-yr rev ${pct(r.fwdRevenueGrowth)} upside ${upside} analysts buy ${r.analystBuy ?? "n/a"}`;
}

const INSTRUCTIONS = `You are a personal stock-research agent writing a short morning message (in Hebrew) for a private investor in Israel who trades US and Tel Aviv stocks.

You get a list of stocks that today's screener flagged with EARLY signals — changes the plain ranking doesn't show yet. Pick the 3 to 5 most interesting ideas worth researching today, favouring signals that look early (a turn, a fresh breakout, a gap between fundamentals and price) over stories that are already obvious. Include a Tel Aviv stock if one is genuinely among the best.

For each idea:
- "why": 1-2 short sentences in plain Hebrew explaining what changed and why it could be early, citing the key numbers.
- "risk": one short sentence in Hebrew on what could make it a false signal.
"mood": one sentence in Hebrew summarising what today's signals say overall.
Use only symbols exactly as listed and only the data given. Keep tickers and company names in English.`;

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

async function compose(signals: EarlySignal[], test: boolean): Promise<string | { error: string }> {
  const client = new OpenAI();
  const bySym = new Map(signals.map((s) => [s.row.symbol, s]));
  try {
    const res = await client.responses.parse({
      model: MODEL,
      instructions: INSTRUCTIONS,
      input: `Date: ${israelDate()}\n${signals.map(describe).join("\n")}`,
      text: { format: zodTextFormat(BriefSchema, "brief") },
    });
    const out = res.output_parsed;
    if (!out) return { error: "unparseable" };
    const ideas = out.ideas.filter((i) => bySym.has(i.symbol)).slice(0, 5);
    if (!ideas.length) return { error: "no_valid_ideas" };

    const [y, m, d] = israelDate().split("-");
    const lines = [
      `🤖 <b>StockAgent — תקציר בוקר</b> · ${d}.${m}.${y}${test ? " (בדיקה)" : ""}`,
      esc(out.mood),
      "",
    ];
    ideas.forEach((i, n) => {
      const s = bySym.get(i.symbol)!;
      const r = s.row;
      const label = s.signals.map((x) => SIGNAL_LABELS[x]).join(" + ");
      lines.push(`${n + 1}. <b>${esc(r.symbol)}</b> — ${esc(r.name ?? "")} · ציון ${s.score.toFixed(0)}`);
      lines.push(`📈 <i>${esc(label)}</i>`);
      lines.push(esc(i.why));
      lines.push(`⚠️ ${esc(i.risk)}`);
      lines.push("");
    });
    lines.push(`🔗 <a href="${APP_URL}">פתח את StockAgent</a> · לחץ על מניה ואז "What's next" לחדשות`);
    lines.push("<i>מידע לצורכי מחקר בלבד, לא ייעוץ השקעות.</i>");
    return lines.join("\n").slice(0, 4000);
  } catch (error) {
    if (error instanceof OpenAI.AuthenticationError) return { error: "bad_openai_key" };
    if (error instanceof OpenAI.APIError) {
      console.error(`[daily-brief] OpenAI ${error.status}: ${error.message}`);
      return { error: error.status === 402 || /quota|billing|credit/i.test(error.message) ? "no_credit" : "openai_error" };
    }
    console.error("[daily-brief] failed:", error);
    return { error: "failed" };
  }
}

async function sendTelegram(text: string): Promise<boolean> {
  const r = await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: process.env.TELEGRAM_CHAT_ID, text, parse_mode: "HTML", disable_web_page_preview: true }),
  });
  if (!r.ok) console.error("[daily-brief] telegram", r.status, (await r.text()).slice(0, 200));
  return r.ok;
}

// ── handlers ──────────────────────────────────────────────────────────────────
export async function GET() {
  const rows = getAllStocks();
  const signals = findEarlySignals(rows);
  return NextResponse.json({
    configured: missingConfig().length === 0,
    missing: missingConfig(),
    sentToday: state().lastSent === israelDate(),
    scannedStocks: rows.length,
    signals: signals.map((s) => ({ symbol: s.row.symbol, name: s.row.name, score: Math.round(s.score), signals: s.signals })),
  });
}

let sending = false;

export async function POST(req: NextRequest) {
  const test = req.nextUrl.searchParams.get("test") === "1";
  const missing = missingConfig();
  if (missing.length) return NextResponse.json({ error: "not_configured", missing }, { status: 503 });

  const s = state();
  const today = israelDate();
  if (test) {
    if (s.tests.date !== today) s.tests = { date: today, count: 0 };
    if (s.tests.count >= MAX_TESTS_PER_DAY) return NextResponse.json({ skipped: "test_limit" }, { status: 429 });
  } else {
    if (s.lastSent === today) return NextResponse.json({ skipped: "already_sent_today" });
    if (israelHour() < SEND_FROM_HOUR) return NextResponse.json({ skipped: "before_9am_israel" });
  }
  if (sending) return NextResponse.json({ skipped: "in_progress" }, { status: 409 });

  const rows = getAllStocks();
  if (rows.length < 100) return NextResponse.json({ error: "no_scan_data", scannedStocks: rows.length }, { status: 409 });
  const signals = findEarlySignals(rows);
  if (!signals.length) return NextResponse.json({ skipped: "no_signals_today" });

  sending = true;
  try {
    // Claim the slot before the paid call so parallel triggers can't double-send.
    if (test) s.tests.count += 1; else s.lastSent = today;
    save();
    const text = await compose(signals, test);
    if (typeof text !== "string") {
      if (!test) { s.lastSent = ""; save(); } // let the next scheduled run retry
      return NextResponse.json(text, { status: 502 });
    }
    const ok = await sendTelegram(text);
    if (!ok) {
      if (!test) { s.lastSent = ""; save(); }
      return NextResponse.json({ error: "telegram_failed" }, { status: 502 });
    }
    return NextResponse.json({ sent: true, test, ideas: signals.length });
  } finally {
    sending = false;
  }
}
