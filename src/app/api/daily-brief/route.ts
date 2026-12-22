/**
 * /api/daily-brief — the personal agent's morning message.
 *
 * GET   → today's early signals (rules only, free, no AI) + whether today's
 *         brief was sent. Handy to see what the agent is looking at.
 * POST  → build and send the brief to Telegram. Triggered every weekday at
 *         09:00 Israel time by the server's own scheduler (src/lib/scheduler.ts).
 *         ?test=1 sends a test brief right away (max 2 a day).
 *
 * No repeats: a stock sent in the last REPEAT_DAYS days isn't written up
 * again unless it gained a new signal. If nothing is new, a short free
 * message (no AI call) lists what's still on the radar.
 *
 * Safety: at most ONE real brief per day (Israel date) and only from 09:00
 * Israel time, so even if someone else calls this endpoint, the worst case is
 * the same single ~3¢ message to the owner's Telegram. No web search.
 *
 * Needs: OPENAI_API_KEY, TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID (optional
 * OPENAI_MODEL, APP_URL for the link in the message).
 */

import { dataPath } from "@/lib/dataDir";
import { NextRequest, NextResponse } from "next/server";
import OpenAI from "openai";
import { zodTextFormat } from "openai/helpers/zod";
import { z } from "zod";
import { readFileSync, writeFileSync, existsSync } from "fs";
import { join } from "path";
import { getAllStocks } from "@/lib/stockCache";
import { findEarlySignals, SIGNAL_LABELS } from "@/lib/earlySignals";
import type { EarlySignal, SignalId } from "@/lib/earlySignals";
import { sendTelegram, escapeHtml as esc } from "@/lib/telegram";
import { holdingsReport, lastBriefDate, markBriefSent } from "@/lib/holdings";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const MODEL = process.env.OPENAI_MODEL || "gpt-6.1-terra";
const APP_URL = process.env.APP_URL || "https://stockagent-zudp.onrender.com";
const STATE_FILE = dataPath(".daily-brief.json");
const SEND_FROM_HOUR = 9;
const MAX_TESTS_PER_DAY = 2;
const REPEAT_DAYS = 7;   // a stock sent within this window counts as a repeat
const FORGET_DAYS = 14;  // drop memory older than this

interface Seen { first: string; last: string; signals: SignalId[]; days: number }
interface State { lastSent: string; tests: { date: string; count: number }; recent?: Record<string, Seen> }
const g = globalThis as unknown as { __dailyBrief?: State };
function state(): State {
  if (g.__dailyBrief) return g.__dailyBrief;
  let s: State = { lastSent: "", tests: { date: "", count: 0 } };
  try { if (existsSync(STATE_FILE)) s = JSON.parse(readFileSync(STATE_FILE, "utf-8")) as State; } catch { /* fresh */ }
  return (g.__dailyBrief = s);
}
function save() { try { writeFileSync(STATE_FILE, JSON.stringify(state()), "utf-8"); } catch { /* ignore */ } }

const daysBetween = (a: string, b: string) =>
  Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);

/**
 * Split today's signals into genuinely new ideas and repeats. A repeat is a
 * stock sent within REPEAT_DAYS whose signals haven't gained anything new.
 */
function partition(signals: EarlySignal[], today: string) {
  const recent = state().recent ?? {};
  const fresh: EarlySignal[] = [];
  const watching: { sig: EarlySignal; seen: Seen }[] = [];
  for (const sig of signals) {
    const seen = recent[sig.row.symbol];
    const isRecent = seen && daysBetween(seen.last, today) <= REPEAT_DAYS;
    const gainedSignal = seen && sig.signals.some((x) => !seen.signals.includes(x));
    if (isRecent && !gainedSignal) watching.push({ sig, seen }); else fresh.push(sig);
  }
  return { fresh, watching };
}

function remember(sent: EarlySignal[], watched: EarlySignal[], today: string) {
  const s = state();
  const recent = (s.recent ??= {});
  for (const sig of [...sent, ...watched]) {
    const prev = recent[sig.row.symbol];
    const sameDay = prev?.last === today;
    recent[sig.row.symbol] = {
      first: prev?.first ?? today,
      last: today,
      signals: [...new Set([...(prev?.signals ?? []), ...sig.signals])],
      days: (prev?.days ?? 0) + (sameDay ? 0 : 1),
    };
  }
  for (const [sym, v] of Object.entries(recent)) {
    if (daysBetween(v.last, today) > FORGET_DAYS) delete recent[sym];
  }
  save();
}

function watchingLine(watching: { sig: EarlySignal; seen: Seen }[]): string {
  return watching
    .map(({ sig, seen }) => `<b>${esc(sig.row.symbol)}</b> (יום ${seen.days + 1})`)
    .join(", ");
}

/** The free message for days with nothing new — no AI call. */
function quietMessage(watching: { sig: EarlySignal; seen: Seen }[], test: boolean, portfolio: string | null): string {
  const [y, m, d] = israelDate().split("-");
  const lines = [
    `🤖 <b>StockAgent — תקציר בוקר</b> · ${d}.${m}.${y}${test ? " (בדיקה)" : ""}`,
    "אין היום סימנים מוקדמים חדשים — לא הופעל ניתוח AI (0 עלות).",
  ];
  if (watching.length) {
    lines.push("", `👀 ממשיכים לעקוב, התזה לא השתנתה: ${watchingLine(watching)}`);
  }
  if (portfolio) lines.push("", portfolio);
  lines.push("", `🔗 <a href="${APP_URL}">פתח את StockAgent</a>`);
  return lines.join("\n");
}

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

You get a list of stocks that today's screener flagged with EARLY signals — changes the plain ranking doesn't show yet. Pick up to 5 of the most interesting ideas worth researching today (fewer if the list is short), favouring signals that look early (a turn, a fresh breakout, a gap between fundamentals and price) over stories that are already obvious. Include a Tel Aviv stock if one is genuinely among the best.

For each idea:
- "why": 1-2 short sentences in plain Hebrew explaining what changed and why it could be early, citing the key numbers.
- "risk": one short sentence in Hebrew on what could make it a false signal.
"mood": one sentence in Hebrew summarising what today's signals say overall.
Use only symbols exactly as listed and only the data given. Keep tickers and company names in English.`;


async function compose(
  signals: EarlySignal[], watching: { sig: EarlySignal; seen: Seen }[], test: boolean,
  portfolio: string | null,
): Promise<{ text: string; sent: EarlySignal[] } | { error: string }> {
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
    if (watching.length) {
      lines.push(`👀 ממשיכים לעקוב, ללא שינוי: ${watchingLine(watching)}`);
      lines.push("");
    }
    if (portfolio) { lines.push(portfolio); lines.push(""); }
    lines.push(`🔗 <a href="${APP_URL}">פתח את StockAgent</a> · לחץ על מניה ואז "What's next" לחדשות`);
    lines.push("<i>מידע לצורכי מחקר בלבד, לא ייעוץ השקעות.</i>");
    return { text: lines.join("\n"), sent: ideas.map((i) => bySym.get(i.symbol)!) };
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

// ── handlers ──────────────────────────────────────────────────────────────────
export async function GET() {
  const rows = getAllStocks();
  const signals = findEarlySignals(rows);
  return NextResponse.json({
    configured: missingConfig().length === 0,
    missing: missingConfig(),
    sentToday: state().lastSent === israelDate(),
    scannedStocks: rows.length,
    signals: (() => {
      const { watching } = partition(signals, israelDate());
      const rep = new Set(watching.map((w) => w.sig.row.symbol));
      return signals.map((s) => ({
        symbol: s.row.symbol, name: s.row.name, score: Math.round(s.score), signals: s.signals,
        repeat: rep.has(s.row.symbol),
      }));
    })(),
  });
}

let sending = false;
/** A paid write-up that Telegram didn't accept: resent as is, never paid for twice. */
let unsent: { date: string; text: string; sent: EarlySignal[]; watched: EarlySignal[] } | null = null;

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

  // Held for the whole request, so parallel triggers can't double-send. The day
  // is marked as sent only after Telegram accepts the message: any failure
  // leaves it open for the next try.
  sending = true;
  try {
    if (!test && (await lastBriefDate()) === today) {
      s.lastSent = today; save();
      return NextResponse.json({ skipped: "already_sent_today" });
    }
    const delivered = async (sent: EarlySignal[], watched: EarlySignal[]) => {
      if (!test) { s.lastSent = today; save(); await markBriefSent(today); }
      remember(sent, watched, today);
    };

    if (!test && unsent?.date === today) {
      if (!(await sendTelegram(unsent.text))) return NextResponse.json({ error: "telegram_failed" }, { status: 502 });
      const { sent, watched } = unsent;
      unsent = null;
      await delivered(sent, watched);
      return NextResponse.json({ sent: true, test, ai: false, resent: true });
    }

    const rows = getAllStocks();
    if (rows.length < 100) return NextResponse.json({ error: "no_scan_data", scannedStocks: rows.length }, { status: 409 });
    // No signals at all still sends the free quiet note (it carries the portfolio check).
    const { fresh, watching } = partition(findEarlySignals(rows), today);
    const watched = watching.map((w) => w.sig);
    // The owner's holdings (managed via the bot) — rules only, free.
    const portfolio = await holdingsReport(rows).catch(() => null);
    if (test) { s.tests.count += 1; save(); }

    // Nothing new: send the free "no change" note, skip the AI entirely.
    if (!fresh.length) {
      if (!(await sendTelegram(quietMessage(watching, test, portfolio)))) {
        return NextResponse.json({ error: "telegram_failed" }, { status: 502 });
      }
      await delivered([], watched);
      return NextResponse.json({ sent: true, test, ai: false, newIdeas: 0, watching: watching.length });
    }

    const result = await compose(fresh, watching, test, portfolio);
    if ("error" in result) return NextResponse.json(result, { status: 502 });
    if (!(await sendTelegram(result.text))) {
      if (!test) unsent = { date: today, text: result.text, sent: result.sent, watched };
      return NextResponse.json({ error: "telegram_failed" }, { status: 502 });
    }
    await delivered(result.sent, watched);
    return NextResponse.json({ sent: true, test, ai: true, newIdeas: result.sent.length, watching: watching.length });
  } catch (error) {
    console.error("[daily-brief] failed:", error);
    return NextResponse.json({ error: "failed" }, { status: 500 });
  } finally {
    sending = false;
  }
}
