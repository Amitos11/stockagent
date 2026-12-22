/**
 * Telegram watchlist: /watch NVDA, /unwatch NVDA, /watch for the list.
 *
 * After every fresh scan, checkWatches() compares each watched stock with the
 * score stored when it was added or last alerted on. It writes when the score
 * crossed 70 or 50, or when earnings are within 3 days: at most one message a
 * day. Rules only, no AI, so it costs nothing.
 *
 * The list and the last alert date are kept on the owner's pinned message
 * (holdings.ts), so a redeploy neither loses the list nor sends twice.
 */
import { loadWatchlist, saveWatchlist } from "./holdings";
import type { Watch } from "./holdings";
import { israelNow } from "./scheduler";
import { isScored, lookupScore } from "./score";
import { applyScores } from "./scoring";
import { escapeHtml as esc, sendTelegram, telegramConfigured } from "./telegram";
import { ALL_TICKERS } from "./tickers";
import { DEFAULT_WEIGHTS } from "./types";
import type { StockRow } from "./types";

const LINES = [70, 50];
const EARNINGS_DAYS = 3;
const MAX_WATCHES = 20;
const MAX_PER_COMMAND = 5;
/** No messages at night. Whatever is due goes out after the next daytime scan. */
const FROM_HOUR = 8, UNTIL_HOUR = 23;

const APP_URL = process.env.APP_URL || "https://stockagent-zudp.onrender.com";
const UNIVERSE = new Set<string>(ALL_TICKERS as readonly string[]);

/** Rounded down, so 69.96 isn't stored as 70 and put on the wrong side of the line. */
const floor1 = (v: number) => Math.floor(v * 10) / 10;
const band = (score: number) => LINES.filter((l) => score >= l).length;
const dayMs = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
const heDate = (iso: string) => { const [, m, d] = iso.split("-"); return `${Number(d)}.${Number(m)}`; };

// ── commands ──────────────────────────────────────────────────────────────────
export function parseWatch(text: string): { kind: "watch" | "unwatch"; args: string[] } | null {
  const m = text.trim().match(/^\/(watch|unwatch)(?:@\w+)?(?:\s+([\s\S]*))?$/i);
  if (!m) return null;
  return { kind: m[1].toLowerCase() as "watch" | "unwatch", args: (m[2] ?? "").toUpperCase().split(/[\s,]+/).filter(Boolean) };
}

/** Tel Aviv stocks may be written without .TA. */
const resolve = (s: string) => (UNIVERSE.has(s) ? s : UNIVERSE.has(`${s}.TA`) ? `${s}.TA` : null);

const listText = (list: Watch[]) =>
  list.map((w) => `• <b>${esc(w.symbol)}</b> · ציון ${Math.round(w.score)}`).join("\n");

export async function handleWatch(cmd: { kind: "watch" | "unwatch"; args: string[] }): Promise<string> {
  const store = await loadWatchlist();
  if (!store) return "לא הצלחתי לקרוא את רשימת המעקב מטלגרם. נסה שוב בעוד דקה.";
  let list = [...store.list];

  if (!cmd.args.length) {
    if (cmd.kind === "unwatch") return "איזו מניה להסיר? למשל: <code>/unwatch NVDA</code>";
    return list.length
      ? `🔔 <b>במעקב</b> (הציון שממנו נמדד השינוי)\n${listText(list)}\n\nהסרה: <code>/unwatch NVDA</code>`
      : "אין מניות במעקב. להוספה: <code>/watch NVDA</code>";
  }

  const out: string[] = [];
  let changed = false;
  for (const arg of cmd.args.slice(0, MAX_PER_COMMAND)) {
    const symbol = resolve(arg);
    if (cmd.kind === "unwatch") {
      const had = list.some((w) => w.symbol === arg || w.symbol === symbol);
      if (had) { list = list.filter((w) => w.symbol !== arg && w.symbol !== symbol); changed = true; }
      out.push(had ? `✅ <b>${esc(symbol ?? arg)}</b> הוסרה מהמעקב.` : `${esc(arg)} לא במעקב.`);
      continue;
    }
    if (!symbol) { out.push(`⚠️ ${esc(arg)} לא נמצאת ברשימת הסריקה, ולכן אי אפשר לעקוב אחריה.`); continue; }
    if (list.some((w) => w.symbol === symbol)) { out.push(`<b>${esc(symbol)}</b> כבר במעקב.`); continue; }
    if (list.length >= MAX_WATCHES) { out.push(`אפשר לעקוב אחרי ${MAX_WATCHES} מניות לכל היותר.`); break; }
    const row = await lookupScore(symbol);
    if (row.error || !isScored(row) || row.score == null) { out.push(`⚠️ אין כרגע נתונים על ${esc(symbol)}. נסה שוב בעוד דקה.`); continue; }
    list.push({ symbol, score: floor1(row.score), ...(row.outlookMissing ? { noOutlook: true } : {}) });
    changed = true;
    out.push(`🔔 <b>${esc(symbol)}</b> במעקב · ציון ${Math.round(row.score)}${row.nextEarnings ? ` · דוח ${heDate(row.nextEarnings)}${row.nextEarningsConfirmed ? "" : " (משוער)"}` : ""}`);
  }
  if (cmd.args.length > MAX_PER_COMMAND) out.push(`טיפלתי רק ב-${MAX_PER_COMMAND} הראשונות. שלח את השאר בהודעה נוספת.`);
  if (changed) {
    await saveWatchlist({ ...store, list });
    if (cmd.kind === "watch") out.push("", "אעדכן כשהציון חוצה 70 או 50, או עד 3 ימים לפני דוח. הודעה אחת ביום לכל היותר.");
  }
  return out.join("\n");
}

// ── alerts ────────────────────────────────────────────────────────────────────
function crossing(w: Watch, r: StockRow): string | null {
  const now = floor1(r.score!);
  if (band(now) === band(w.score)) return null;
  // Yahoo sometimes drops the analyst data for a while, which moves the score to
  // neutral. That isn't news about the company.
  if (r.outlookMissing && !w.noOutlook) return null;
  const up = now > w.score;
  const line = up ? LINES.find((l) => now >= l)! : [...LINES].reverse().find((l) => now < l)!;
  const from = w.score.toFixed(1), to = now.toFixed(1);
  return `${up ? "📈" : "📉"} <b>${esc(w.symbol)}</b> ${up ? "עלתה מעל" : "ירדה מתחת ל-"}${up ? " " : ""}${line}: מציון ${from} לציון ${to}`;
}

function earnings(w: Watch, r: StockRow, today: string): string | null {
  const d = r.nextEarnings;
  if (!d) return null;
  const days = (dayMs(d) - dayMs(today)) / 86_400_000;
  if (days < 0 || days > EARNINGS_DAYS) return null;
  // An estimated date can move by a few days: still the same report.
  if (w.earnings && Math.abs(dayMs(d) - dayMs(w.earnings)) <= 14 * 86_400_000) return null;
  const when = days === 0 ? "היום" : days === 1 ? "מחר" : `בעוד ${days} ימים`;
  const time = r.nextEarningsTime === "before" ? ", לפני פתיחת המסחר" : r.nextEarningsTime === "after" ? ", אחרי הסגירה" : "";
  return `📅 <b>${esc(w.symbol)}</b> מפרסמת דוח ${when} (${heDate(d)}${time}${r.nextEarningsConfirmed ? "" : ", תאריך משוער"})`;
}

let checking = false;

/** Called after every fresh scan. Never throws. */
export async function checkWatches(rows: StockRow[]): Promise<void> {
  if (!telegramConfigured() || checking) return;
  checking = true;
  try {
    const now = israelNow();
    if (now.hour < FROM_HOUR || now.hour >= UNTIL_HOUR) return;
    const store = await loadWatchlist();
    if (!store?.list.length || store.lastAlert === now.date) return;

    const bySym = new Map(rows.map((r) => [r.symbol, r]));
    const lines: string[] = [];
    const list = store.list.map((w): Watch => {
      const raw = bySym.get(w.symbol);
      if (!raw || raw.error || !isScored(raw)) return w;
      const r = applyScores(raw, DEFAULT_WEIGHTS);
      const c = crossing(w, r), e = earnings(w, r, now.date);
      if (c) lines.push(c);
      if (e) lines.push(e);
      if (!c && !e) return w;
      return {
        symbol: w.symbol,
        ...(c ? { score: floor1(r.score!), ...(r.outlookMissing ? { noOutlook: true } : {}) }
              : { score: w.score, ...(w.noOutlook ? { noOutlook: true } : {}) }),
        ...(e ? { earnings: r.nextEarnings } : w.earnings ? { earnings: w.earnings } : {}),
      };
    });
    if (!lines.length) return;

    const sent = await sendTelegram([
      "🔔 <b>StockAgent — מעקב</b>", ...lines, "",
      `🔗 <a href="${APP_URL}">פתח את StockAgent</a>`,
      "<i>מידע לצורכי מחקר בלבד, לא ייעוץ השקעות.</i>",
    ].join("\n"));
    // Not delivered: leave everything as it was, and the next scan tries again.
    if (!sent) return;
    // Read again: a /watch may have changed the list while the message went out.
    const updated = new Map(list.map((w) => [w.symbol, w]));
    const current = (await loadWatchlist()) ?? store;
    await saveWatchlist({ list: current.list.map((w) => updated.get(w.symbol) ?? w), lastAlert: now.date });
  } catch (e) {
    console.error("[watch] check failed:", e instanceof Error ? e.message : e);
  } finally {
    checking = false;
  }
}
