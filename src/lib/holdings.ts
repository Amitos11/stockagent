/**
 * The owner's real holdings, managed by messaging the Telegram bot.
 *
 * Storage: a pinned message in the owner's Telegram chat, written by the bot
 * in a human-readable format that is also parsed back. It's free, private,
 * survives Render redeploys, and the owner always sees it at the top of the
 * chat. A local file (DATA_DIR) is only a fast cache.
 *
 * Privacy: holdings are never returned by any public endpoint — they only
 * flow into messages sent to the owner's own Telegram.
 */
import { readFileSync, writeFileSync, existsSync } from "fs";
import type { StockRow } from "./types";
import { ALL_TICKERS, oneListingEach, otherListing } from "./tickers";
import { dataPath } from "./dataDir";
import { tg, escapeHtml as esc } from "./telegram";
import { computeWeightedScore } from "./scoring";
import { healthTier } from "./signals";
import { DEFAULT_WEIGHTS } from "./types";

export interface Holding {
  symbol: string;
  qty: number;
  /** Average buy price in display units: USD, or shekels (₪) for .TA and funds. */
  avg: number | null;
  /** Index-tracking fund (not on Yahoo): the index it follows… */
  track?: string;
  /** …and fund price ÷ index level, captured when it was added. */
  k?: number;
}

/** Funds the owner can hold, by the index they track (Yahoo symbols). */
export const FUND_INDEX: Record<string, { index: string; label: string; exact: boolean }> = {
  TA125:   { index: "^TA125.TA", label: "קרן מחקה ת״א 125",       exact: true },
  DEFENSE: { index: "207.TA",    label: "קרן סל ת״א ביטחוניות",    exact: false },
};
interface Store {
  holdings: Holding[]; pinnedId: number | null; loaded: boolean;
  /** Israel date of the last morning brief — kept here so a redeploy can't cause a second one. */
  lastBrief?: string;
  /** Stocks followed with /watch (logic in watch.ts). */
  watches?: Watch[];
  /** Israel date of the last watchlist message. */
  lastAlert?: string;
}

export interface Watch {
  symbol: string;
  /** Score when added or last alerted on; a crossing is measured from it. */
  score: number;
  /** There was no analyst data behind that score. */
  noOutlook?: boolean;
  /** Report date already alerted on. */
  earnings?: string;
}

const FILE = dataPath(".holdings.json");
const g = globalThis as unknown as { __holdings?: Store };
const UNIVERSE = new Set<string>(ALL_TICKERS as readonly string[]);

// ── pinned-message format ─────────────────────────────────────────────────────
const HEADER = "📌 התיק שלי";
const BRIEF_MARK = "🕘 תקציר אחרון:";
const WATCH_MARK = "🔔 במעקב:";
const ALERT_MARK = "🔔 התראת מעקב אחרונה:";
const NO_OUTLOOK_MARK = "(ללא תחזית)";
function render({ holdings: h, lastBrief, watches, lastAlert }: Store): string {
  const [y, m, d] = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem" }).format(new Date()).split("-");
  const lines = [`${HEADER} · עודכן ${d}.${m}.${y}`];
  if (!h.length) lines.push("(ריק — שלח למשל: קניתי 10 NVDA ב-145)");
  for (const x of h) {
    lines.push(`• ${x.symbol} · ${x.qty} @ ${x.avg ?? "?"}${x.track && x.k ? ` ~ ${x.track}×${x.k.toPrecision(6)}` : ""}`);
  }
  if (watches?.length) {
    lines.push(WATCH_MARK);
    // "◦", not "•", so the holdings parser skips these lines.
    for (const w of watches) {
      lines.push(`◦ ${w.symbol} · ציון ${w.score}${w.noOutlook ? ` ${NO_OUTLOOK_MARK}` : ""}${w.earnings ? ` · דוח ${w.earnings}` : ""}`);
    }
  }
  if (lastAlert) lines.push(`${ALERT_MARK} ${lastAlert}`);
  if (lastBrief) lines.push(`${BRIEF_MARK} ${lastBrief}`);
  return lines.join("\n");
}
const parseDate = (text: string, mark: string) => text.match(new RegExp(`${mark} (\\d{4}-\\d{2}-\\d{2})`))?.[1];
function parseWatches(text: string): Watch[] {
  return text.split("\n").flatMap((line) => {
    const m = line.match(/^◦\s*([A-Z0-9.\-]+)\s*·\s*ציון ([\d.]+)( \(ללא תחזית\))?(?:\s*·\s*דוח (\d{4}-\d{2}-\d{2}))?/);
    return m ? [{ symbol: m[1], score: Number(m[2]), ...(m[3] ? { noOutlook: true } : {}), ...(m[4] ? { earnings: m[4] } : {}) }] : [];
  });
}
function parsePinned(text: string): Holding[] | null {
  if (!text.startsWith(HEADER)) return null;
  const out: Holding[] = [];
  for (const line of text.split("\n").slice(1)) {
    const m = line.match(/^•\s*([A-Z0-9.:\-]+)\s*·\s*([\d.]+)\s*@\s*([\d.]+|\?)(?:\s*~\s*(\S+)×([\d.e\-]+))?/);
    if (m) out.push({
      symbol: m[1], qty: Number(m[2]), avg: m[3] === "?" ? null : Number(m[3]),
      ...(m[4] && m[5] ? { track: m[4], k: Number(m[5]) } : {}),
    });
  }
  return out;
}

// ── load / save ───────────────────────────────────────────────────────────────
export async function loadHoldings(): Promise<Holding[]> {
  const s = (g.__holdings ??= { holdings: [], pinnedId: null, loaded: false });
  if (s.loaded) return s.holdings;
  try {
    if (existsSync(FILE)) {
      const f = JSON.parse(readFileSync(FILE, "utf-8")) as Omit<Store, "loaded">;
      s.holdings = f.holdings; s.pinnedId = f.pinnedId; s.lastBrief = f.lastBrief;
      s.watches = f.watches; s.lastAlert = f.lastAlert; s.loaded = true;
      return s.holdings;
    }
  } catch { /* fall through to Telegram */ }
  // After a redeploy: recover from the pinned message in the chat.
  const chat = await tg<{ pinned_message?: { message_id: number; text?: string; from?: { is_bot?: boolean } } }>(
    "getChat", { chat_id: process.env.TELEGRAM_CHAT_ID },
  );
  if (!chat) return s.holdings; // Telegram unreachable: try again next time, don't settle on "empty"
  const pin = chat.pinned_message;
  const parsed = pin?.from?.is_bot && pin.text ? parsePinned(pin.text) : null;
  if (parsed) {
    const text = pin!.text!;
    s.holdings = parsed; s.pinnedId = pin!.message_id;
    s.lastBrief = parseDate(text, BRIEF_MARK); s.lastAlert = parseDate(text, ALERT_MARK); s.watches = parseWatches(text);
  }
  s.loaded = true;
  return s.holdings;
}

async function saveHoldings(h: Holding[]): Promise<void> {
  const s = (g.__holdings ??= { holdings: [], pinnedId: null, loaded: true });
  s.holdings = h;
  await savePinned(s);
}

/** Write the store to the pinned message, pinning a new one if there is none. */
async function savePinned(s: Store): Promise<void> {
  const text = render(s);
  const chatId = process.env.TELEGRAM_CHAT_ID;
  let edited = false;
  if (s.pinnedId) edited = !!(await tg("editMessageText", { chat_id: chatId, message_id: s.pinnedId, text }));
  if (!edited) {
    const msg = await tg<{ message_id: number }>("sendMessage", { chat_id: chatId, text, disable_notification: true });
    if (msg) {
      s.pinnedId = msg.message_id;
      await tg("pinChatMessage", { chat_id: chatId, message_id: msg.message_id, disable_notification: true });
    }
  }
  saveFile(s);
}

function saveFile(s: Store) {
  try {
    writeFileSync(FILE, JSON.stringify({ holdings: s.holdings, pinnedId: s.pinnedId, lastBrief: s.lastBrief, watches: s.watches, lastAlert: s.lastAlert }), "utf-8");
  } catch { /* ignore */ }
}

/** Israel date of the last brief, recovered from the pinned message after a redeploy. */
export async function lastBriefDate(): Promise<string | undefined> {
  await loadHoldings();
  return g.__holdings?.lastBrief;
}

/** Note today's brief on the pinned message (silent edit; skipped when nothing is pinned). */
export async function markBriefSent(date: string): Promise<void> {
  await loadHoldings();
  const s = g.__holdings!;
  if (!s.loaded) return;
  s.lastBrief = date;
  if (s.pinnedId) {
    await tg("editMessageText", { chat_id: process.env.TELEGRAM_CHAT_ID, message_id: s.pinnedId, text: render(s) });
  }
  saveFile(s);
}

export interface Watchlist { list: Watch[]; lastAlert?: string }

/** null when it can't be read: Telegram is unreachable after a redeploy. */
export async function loadWatchlist(): Promise<Watchlist | null> {
  await loadHoldings();
  const s = g.__holdings;
  return s?.loaded ? { list: s.watches ?? [], lastAlert: s.lastAlert } : null;
}

export async function saveWatchlist(w: Watchlist): Promise<void> {
  const s = g.__holdings;
  if (!s?.loaded) throw new Error("holdings not loaded");
  s.watches = w.list; s.lastAlert = w.lastAlert;
  await savePinned(s);
}

// ── understanding the owner's messages (rules, no AI, free) ──────────────────
export type Command =
  | { kind: "set"; items: { symbol: string; qty: number; price: number | null; fund?: { key: string; now: number } }[]; bad: string[] }
  | { kind: "buy"; symbol: string; qty: number; price: number | null }
  | { kind: "sell"; symbol: string; qty: number | null }
  | { kind: "show" } | { kind: "help" } | { kind: "unknown"; reason: string };

function resolveSymbol(text: string): string | null {
  const stop = new Set(["AT", "BUY", "SELL", "BOUGHT", "SOLD", "OF", "THE", "SHARES", "USD", "ILS", "NIS"]);
  // English words that are also real tickers (ALL = Allstate, ON = onsemi…):
  // only treat them as the ticker if nothing else in the message is one.
  const ambiguous = new Set(["ALL", "ON", "IT", "A", "ARE", "NOW", "BE", "GO", "SO", "AN", "OR", "FOR", "MY", "NEW", "KEY", "TRUE", "TWO", "BIG"]);
  const found: string[] = [];
  for (const raw of text.toUpperCase().match(/[A-Z][A-Z0-9]{0,5}(?:\.TA)?/g) ?? []) {
    if (stop.has(raw)) continue;
    if (UNIVERSE.has(raw)) found.push(raw);
    else if (UNIVERSE.has(`${raw}.TA`)) found.push(`${raw}.TA`);
  }
  const clear = found.filter((f) => !ambiguous.has(f));
  if (clear.length) return clear[0];
  if (found.length) return found[0];
  // Not in the scan universe but looks like a ticker: accept as-is (US) —
  // it just won't have scan data.
  const any = text.toUpperCase().match(/\b[A-Z]{1,5}(?:\.TA)?\b/);
  return any && !stop.has(any[0]) ? any[0] : null;
}

function numbers(text: string): number[] {
  return (text.match(/\d[\d,]*(?:\.\d+)?/g) ?? [])
    .map((n) => Number(/,\d{3}(?!\d)/.test(n) ? n.replace(/,/g, "") : n.replace(",", ".")))
    .filter((n) => Number.isFinite(n));
}

export function parseCommand(text: string): Command {
  const t = text.trim();
  // "/set" (or "התיק שלי:") followed by one holding per line replaces the
  // whole portfolio — e.g. pasted from a broker screenshot:
  //   /set
  //   POLI 500 74.25
  //   NVDA 10 145
  if (/^(\/set|התיק שלי\s*:)/i.test(t)) {
    const items: { symbol: string; qty: number; price: number | null; fund?: { key: string; now: number } }[] = [];
    const bad: string[] = [];
    for (const line of t.split("\n").slice(1).map((l) => l.trim()).filter(Boolean)) {
      // FUND <TA125|DEFENSE> <units> <average buy price ₪> <today's price ₪>
      const f = line.match(/^(?:FUND|קרן)\s+([A-Z0-9]+)\s+([\d.,]+)\s+([\d.]+)\s+([\d.]+)/i);
      if (f) {
        const key = f[1].toUpperCase();
        if (FUND_INDEX[key]) {
          items.push({ symbol: `FUND:${key}`, qty: Number(f[2].replace(/,/g, "")), price: Number(f[3]), fund: { key, now: Number(f[4]) } });
        } else bad.push(line);
        continue;
      }
      const symbol = resolveSymbol(line.replace(/[א-ת]+/g, " "));
      const nums = symbol ? numbers(line.replace(symbol.replace(/\.TA$/, ""), " ")) : [];
      if (symbol && nums.length) items.push({ symbol, qty: nums[0], price: nums[1] ?? null });
      else bad.push(line);
    }
    return { kind: "set", items, bad };
  }
  // (\b doesn't work next to Hebrew letters, so use explicit end/space checks.)
  if (/^\/(start|help)(?=\s|$)|עזרה|^help$/i.test(t)) return { kind: "help" };
  if (/^\/(portfolio|status)(?=\s|$)|^(התיק|תיק|מצב|מה המצב|portfolio|status)(?=[\s?!.]|$)/i.test(t)) return { kind: "show" };
  const isBuy = /קני|קנה|הוספ|buy|bought|add/i.test(t);
  const isSell = /מכר|מוכר|הורד|מחק|sell|sold|remove/i.test(t);
  if (!isBuy && !isSell) return { kind: "unknown", reason: "no_action" };
  const symbol = resolveSymbol(t.replace(/[א-ת]+/g, " "));
  if (!symbol) return { kind: "unknown", reason: "no_symbol" };
  const nums = numbers(t.replace(symbol.replace(/\.TA$/, ""), " "));
  if (isSell) return { kind: "sell", symbol, qty: nums[0] ?? null };
  if (!nums.length) return { kind: "unknown", reason: "no_qty" };
  return { kind: "buy", symbol, qty: nums[0], price: nums[1] ?? null };
}

/** TASE prices are stored in shekels, but the owner may paste agorot. Pick the
 *  unit that's closer to today's price (which is in shekels). */
function normalisePrice(symbol: string, price: number | null, row?: StockRow | null): number | null {
  if (price == null || !symbol.endsWith(".TA") || !row?.price) return price;
  const ils = row.price, ila = row.price * 100;
  return Math.abs(price - ila) < Math.abs(price - ils) ? price / 100 : price;
}

export async function applyCommand(
  cmd: Command, row?: StockRow | null, rowFor?: (symbol: string) => Promise<StockRow | null>,
): Promise<string> {
  if (cmd.kind === "set") {
    if (!cmd.items.length) return "לא זיהיתי אף שורה. פורמט: סימול כמות מחיר, שורה לכל מניה.";
    const merged = new Map<string, Holding>();
    for (const it of cmd.items) {
      if (it.fund) {
        const idx = rowFor ? await rowFor(FUND_INDEX[it.fund.key].index) : null;
        merged.set(it.symbol, {
          symbol: it.symbol, qty: it.qty, avg: it.price, track: FUND_INDEX[it.fund.key].index,
          ...(idx?.price ? { k: it.fund.now / idx.price } : {}),
        });
        continue;
      }
      const r = rowFor ? await rowFor(it.symbol) : null;
      const price = normalisePrice(it.symbol, it.price, r);
      const prev = merged.get(it.symbol);
      if (prev) {
        const qty = prev.qty + it.qty;
        const avg = prev.avg != null && price != null ? (prev.avg * prev.qty + price * it.qty) / qty : prev.avg ?? price;
        merged.set(it.symbol, { symbol: it.symbol, qty, avg: avg != null ? Math.round(avg * 100) / 100 : null });
      } else merged.set(it.symbol, { symbol: it.symbol, qty: it.qty, avg: price });
    }
    await saveHoldings([...merged.values()]);
    const lines = [`✅ התיק עודכן: ${merged.size} מניות.`];
    if (cmd.bad.length) lines.push(`⚠️ לא הבנתי ${cmd.bad.length} שורות: ${cmd.bad.map(esc).join(" | ")}`);
    lines.push("שלח <code>התיק</code> כדי לראות את המצב מול הנתונים.");
    return lines.join("\n");
  }
  const h = [...(await loadHoldings())];
  if (cmd.kind === "buy") {
    const price = normalisePrice(cmd.symbol, cmd.price, row);
    const i = h.findIndex((x) => x.symbol === cmd.symbol);
    if (i >= 0) {
      const old = h[i];
      const qty = old.qty + cmd.qty;
      const avg = old.avg != null && price != null ? (old.avg * old.qty + price * cmd.qty) / qty : old.avg ?? price;
      h[i] = { symbol: cmd.symbol, qty, avg: avg != null ? Math.round(avg * 100) / 100 : null };
    } else {
      h.push({ symbol: cmd.symbol, qty: cmd.qty, avg: price });
    }
    await saveHoldings(h);
    const cur = cmd.symbol.endsWith(".TA") ? "₪" : "$";
    return `✅ נוסף: <b>${esc(cmd.symbol)}</b> · ${cmd.qty}${price != null ? ` במחיר ${cur}${price}` : " (בלי מחיר קנייה — אפשר להוסיף: קניתי 10 X ב-145)"}`;
  }
  if (cmd.kind === "sell") {
    const i = h.findIndex((x) => x.symbol === cmd.symbol);
    if (i < 0) return `לא מצאתי את ${esc(cmd.symbol)} בתיק.`;
    if (cmd.qty == null || cmd.qty >= h[i].qty) {
      h.splice(i, 1);
      await saveHoldings(h);
      return `✅ <b>${esc(cmd.symbol)}</b> הוסרה מהתיק.`;
    }
    h[i] = { ...h[i], qty: h[i].qty - cmd.qty };
    await saveHoldings(h);
    return `✅ <b>${esc(cmd.symbol)}</b>: נשארו ${h[i].qty}.`;
  }
  return "";
}

export const HELP = [
  "🤖 <b>ניהול התיק</b>",
  "• <code>קניתי 10 NVDA ב-145</code> — הוספה (מחיר בשקלים למניות ת״א)",
  "• <code>מכרתי 5 NVDA</code> — מכירה חלקית, או <code>מכרתי NVDA</code> להסרה",
  "• <code>התיק</code> — מצב התיק עכשיו",
  "• <code>/set</code> ואחריו שורה לכל מניה (סימול כמות מחיר) — טעינת כל התיק בבת אחת",
  "• קרן מחקה בתוך /set: <code>FUND TA125 יחידות מחיר-קנייה מחיר-היום</code> (גם DEFENSE)",
  "",
  "🔔 <b>מעקב אחרי ציון</b>",
  "• <code>/watch NVDA</code> — התראה כשהציון חוצה 70 או 50, או עד 3 ימים לפני דוח",
  "• <code>/watch</code> — הרשימה · <code>/unwatch NVDA</code> — הסרה",
  "",
  "מניות ת״א אפשר לכתוב גם בלי .TA (למשל POLI).",
].join("\n");

// ── analysis: what's worth knowing about each holding today ──────────────────
let fx: { rate: number; at: number } | null = null;
async function usdIls(): Promise<number | null> {
  if (fx && Date.now() - fx.at < 6 * 3600_000) return fx.rate;
  try {
    const r = await fetch("https://query1.finance.yahoo.com/v8/finance/chart/USDILS=X?range=1d&interval=1d", {
      headers: { "User-Agent": "Mozilla/5.0" },
    });
    const j = (await r.json()) as { chart?: { result?: { meta?: { regularMarketPrice?: number } }[] } };
    const rate = j.chart?.result?.[0]?.meta?.regularMarketPrice;
    if (rate) { fx = { rate, at: Date.now() }; return rate; }
  } catch { /* ignore */ }
  return null;
}

const pct = (v: number) => `${v >= 0 ? "+" : ""}${(v * 100).toFixed(1)}%`;

/** Raw Yahoo level and daily change. Shares on TASE come in agorot here; index
 *  levels are plain points and must stay unscaled (each fund's stored `k`
 *  is relative to them). */
async function indexQuote(symbol: string): Promise<{ price: number; day: number | null } | null> {
  try {
    const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=1d&interval=1d`,
      { headers: { "User-Agent": "Mozilla/5.0" } });
    const j = (await r.json()) as { chart?: { result?: { meta?: { regularMarketPrice?: number; chartPreviousClose?: number } }[] } };
    const m = j.chart?.result?.[0]?.meta;
    if (!m?.regularMarketPrice) return null;
    return { price: m.regularMarketPrice, day: m.chartPreviousClose ? m.regularMarketPrice / m.chartPreviousClose - 1 : null };
  } catch { return null; }
}

/** The "💼 your portfolio" section for Telegram. Rules only — free. */
export async function holdingsReport(rows: StockRow[], opts: { onlyAlerts?: boolean } = {}): Promise<string | null> {
  const h = await loadHoldings();
  if (!h.length) return null;
  const bySym = new Map(rows.map((r) => [r.symbol, r]));
  const rate = await usdIls();

  const lines: string[] = ["💼 <b>התיק שלך</b>"];
  const values: { symbol: string; sector: string; ils: number }[] = [];
  let alertsCount = 0;

  for (const x of h) {
    if (x.track) {
      // Index-tracking fund: estimate today's fund price from its index.
      const key = x.symbol.replace(/^FUND:/, "");
      const meta = FUND_INDEX[key];
      const q = await indexQuote(x.track);
      if (!q || !x.k) { lines.push(`• <b>${esc(meta?.label ?? x.symbol)}</b> — אין נתון מדד כרגע`); continue; }
      const now = x.k * q.price;
      const pl = x.avg ? now / x.avg - 1 : null;
      values.push({ symbol: meta?.label ?? x.symbol, sector: "Fund", ils: x.qty * now });
      const alerts: string[] = [];
      if (pl != null && pl <= -0.2) alerts.push(`הפסד של ${pct(pl)} מהקנייה`);
      if (q.day != null && Math.abs(q.day) >= 0.025) alerts.push(`המדד זז ${pct(q.day)} ביום`);
      alertsCount += alerts.length;
      if (opts.onlyAlerts && !alerts.length) continue;
      lines.push(`• <b>${esc(meta?.label ?? x.symbol)}</b>${pl != null ? ` · ${pct(pl)} מהקנייה` : ""}${meta && !meta.exact ? " (מוערך לפי המדד)" : ""}`);
      for (const a of alerts) lines.push(`   ⚠️ ${esc(a)}`);
      continue;
    }
    const r = bySym.get(x.symbol);
    if (!r?.price) {
      // Not in the scan universe (e.g. a penny stock): price-only tracking.
      const q = await indexQuote(x.symbol);
      if (!q) { lines.push(`• <b>${esc(x.symbol)}</b> — אין נתונים`); continue; }
      const now = x.symbol.endsWith(".TA") ? q.price / 100 : q.price;
      const pl = x.avg ? now / x.avg - 1 : null;
      if (rate) values.push({ symbol: x.symbol, sector: "Other", ils: x.qty * (x.symbol.endsWith(".TA") ? now : now * rate) });
      const alerts: string[] = [];
      if (pl != null && pl <= -0.2) alerts.push(`הפסד של ${pct(pl)} מהקנייה`);
      if (q.day != null && Math.abs(q.day) >= 0.05) alerts.push(`תזוזה חדה ${pct(q.day)} ביום`);
      alertsCount += alerts.length;
      if (opts.onlyAlerts && !alerts.length) continue;
      lines.push(`• <b>${esc(x.symbol)}</b>${pl != null ? ` · ${pct(pl)} מהקנייה` : ""} (מחוץ לסריקה — מחיר בלבד, בלי ציון)`);
      for (const al of alerts) lines.push(`   ⚠️ ${esc(al)}`);
      continue;
    }
    const now = r.price;
    const pl = x.avg ? now / x.avg - 1 : null;
    const score = computeWeightedScore(r, DEFAULT_WEIGHTS);
    if (rate) values.push({ symbol: x.symbol, sector: r.sector ?? "Other", ils: x.qty * (x.symbol.endsWith(".TA") ? now : now * rate) });

    const alerts: string[] = [];
    if (r.qualitySentiment != null && r.qualitySentiment < 25) alerts.push(`לחץ מכירה (3 חודשים ${pct(r.momentum3m ?? 0)})`);
    if (healthTier(r).level === "risk") alerts.push("מאזן בסיכון גבוה");
    if (r.fiftyTwoWeekLow && r.price <= r.fiftyTwoWeekLow * 1.05) alerts.push("קרוב לשפל השנתי");
    if (r.dayChange != null && Math.abs(r.dayChange) >= 5) alerts.push(`תזוזה חדה אתמול ${r.dayChange >= 0 ? "+" : ""}${r.dayChange.toFixed(1)}%`);
    if (score < 40) alerts.push(`ציון נמוך (${score.toFixed(0)})`);
    if (pl != null && pl <= -0.2) alerts.push(`הפסד של ${pct(pl)} מהקנייה`);
    alertsCount += alerts.length;

    if (opts.onlyAlerts && !alerts.length) continue;
    lines.push(`• <b>${esc(x.symbol)}</b> · ציון ${score.toFixed(0)}${pl != null ? ` · ${pct(pl)} מהקנייה` : ""}`);
    for (const a of alerts) lines.push(`   ⚠️ ${esc(a)}`);

    // A stronger stock from the same sector to look at, if this one weakens.
    // Skipped when the industry is unknown ("TASE" is only the market's name).
    if (alerts.length && r.sector !== "TASE") {
      const held = new Set(h.map((y) => y.symbol));
      const alt = oneListingEach(rows)
        .filter((o) => !otherListing(o.symbol)?.includes(` ${x.symbol} `))
        .filter((o) => o.sector === r.sector && !held.has(o.symbol) && o.qualityGrowth != null && o.price)
        .map((o) => ({ o, s: computeWeightedScore(o, DEFAULT_WEIGHTS) }))
        .filter(({ s }) => s >= score + 15)
        .sort((a, b) => b.s - a.s)[0];
      if (alt) lines.push(`   🔁 לבדיקה באותו ענף: <b>${esc(alt.o.symbol)}</b> (ציון ${alt.s.toFixed(0)})`);
    }
  }

  // Concentration across the whole portfolio (in shekels).
  const total = values.reduce((a, v) => a + v.ils, 0);
  if (total > 0 && values.length >= 2) {
    const top = [...values].sort((a, b) => b.ils - a.ils)[0];
    if (top.ils / total > 0.35) { lines.push(`⚖️ ${esc(top.symbol)} היא ${(top.ils / total * 100).toFixed(0)}% מהתיק — ריכוזיות גבוהה`); alertsCount++; }
    // "TASE" means the industry is unknown, so it doesn't count as a sector here.
    const bySector = new Map<string, number>();
    for (const v of values) if (v.sector !== "TASE" && v.sector !== "Fund") bySector.set(v.sector, (bySector.get(v.sector) ?? 0) + v.ils);
    const [sec, val] = [...bySector.entries()].sort((a, b) => b[1] - a[1])[0] ?? ["", 0];
    if (sec && val / total > 0.5) { lines.push(`⚖️ ${(val / total * 100).toFixed(0)}% מהתיק בענף אחד (${esc(sec)})`); alertsCount++; }
  }

  if (opts.onlyAlerts) {
    if (!alertsCount) return "💼 <b>התיק שלך</b>: אין התראות היום ✅";
    return lines.join("\n");
  }
  if (!alertsCount) lines.push("✅ אין התראות — שום שינוי מהותי בתיק.");
  return lines.join("\n");
}
