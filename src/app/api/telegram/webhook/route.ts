/**
 * POST /api/telegram/webhook — messages the owner sends to the bot.
 *
 * Manages the owner's holdings ("קניתי 10 NVDA ב-145", "מכרתי 5 NVDA",
 * "התיק") and the watchlist (/watch NVDA). Rules only — no AI, so it's free. Registered with Telegram by
 * GET /api/telegram/setup.
 *
 * Security: only requests carrying the secret Telegram was given at setup
 * (derived from the bot token) are accepted, and only messages from
 * TELEGRAM_CHAT_ID are acted on; anyone else is silently ignored.
 */
import { NextRequest, NextResponse } from "next/server";
import { webhookSecret, sendTelegram } from "@/lib/telegram";
import { parseCommand, applyCommand, holdingsReport, loadHoldings, HELP } from "@/lib/holdings";
import { handleWatch, parseWatch } from "@/lib/watch";
import { getAllStocks, getStock } from "@/lib/stockCache";
import type { StockRow } from "@/lib/types";

export const dynamic = "force-dynamic";

const APP_URL = process.env.APP_URL || "https://stockagent-zudp.onrender.com";

interface Update { message?: { chat?: { id?: number }; text?: string } }

/** Scan data lives in memory; after a restart, refresh it before answering. */
async function ensureScanData(): Promise<StockRow[]> {
  let rows = getAllStocks();
  if (rows.length >= 100) return rows;
  try { await (await fetch(`${APP_URL}/api/scan/stream?limit=500`)).text(); } catch { /* ignore */ }
  rows = getAllStocks();
  return rows;
}

/** Today's price for one symbol (TASE shares in shekels, index levels as is). */
async function quickRow(symbol: string): Promise<StockRow | null> {
  const cached = getStock(symbol);
  if (cached?.price) return cached;
  try {
    const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=1d&interval=1d`,
      { headers: { "User-Agent": "Mozilla/5.0" } });
    const j = (await r.json()) as { chart?: { result?: { meta?: { regularMarketPrice?: number; currency?: string } }[] } };
    const meta = j.chart?.result?.[0]?.meta;
    const price = meta?.regularMarketPrice && meta.currency === "ILA" ? meta.regularMarketPrice / 100 : meta?.regularMarketPrice;
    return price ? ({ symbol, price } as StockRow) : null;
  } catch { return null; }
}

const UNKNOWN: Record<string, string> = {
  no_action: "לא הבנתי 🙂",
  no_symbol: "לא זיהיתי סימול מניה.",
  no_qty: "חסרה כמות.",
};

async function handle(text: string): Promise<void> {
  const watch = parseWatch(text);
  if (watch) { await sendTelegram(await handleWatch(watch)); return; }
  const cmd = parseCommand(text);
  if (cmd.kind === "help") { await sendTelegram(HELP); return; }
  if (cmd.kind === "unknown") { await sendTelegram(`${UNKNOWN[cmd.reason] ?? "לא הבנתי."}\n\n${HELP}`); return; }
  if (cmd.kind === "show") {
    const holdings = await loadHoldings();
    if (!holdings.length) { await sendTelegram(`התיק ריק.\n\n${HELP}`); return; }
    await sendTelegram("⏳ בודק את התיק מול הנתונים העדכניים…");
    const rows = await ensureScanData();
    await sendTelegram((await holdingsReport(rows)) ?? "התיק ריק.");
    return;
  }
  const row = cmd.kind === "buy" ? await quickRow(cmd.symbol) : null;
  await sendTelegram(await applyCommand(cmd, row, quickRow));
}

export async function POST(req: NextRequest) {
  if (req.headers.get("x-telegram-bot-api-secret-token") !== (await webhookSecret())) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }
  const update = (await req.json().catch(() => ({}))) as Update;
  const chatId = String(update.message?.chat?.id ?? "");
  const text = update.message?.text?.trim();
  if (chatId && chatId === process.env.TELEGRAM_CHAT_ID && text) {
    // Answer Telegram right away (or it retries), then do the work.
    void handle(text).catch((e) => console.error("[telegram webhook]", e));
  }
  return NextResponse.json({ ok: true });
}
