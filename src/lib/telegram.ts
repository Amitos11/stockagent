/**
 * Send a message to the owner's Telegram (free — Telegram doesn't charge for
 * bot messages). Uses TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID; does nothing and
 * returns false when they aren't set. Long texts are split at line breaks to
 * stay under Telegram's 4,096-character limit.
 */
export function telegramConfigured(): boolean {
  return !!process.env.TELEGRAM_BOT_TOKEN && !!process.env.TELEGRAM_CHAT_ID;
}

export const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function chunks(text: string, max = 3900): string[] {
  const out: string[] = [];
  let cur = "";
  for (const line of text.split("\n")) {
    if (cur && cur.length + line.length + 1 > max) { out.push(cur); cur = ""; }
    cur = cur ? `${cur}\n${line}` : line;
  }
  if (cur) out.push(cur);
  return out;
}

export async function sendTelegram(text: string): Promise<boolean> {
  if (!telegramConfigured()) return false;
  for (const part of chunks(text)) {
    const r = await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: process.env.TELEGRAM_CHAT_ID, text: part,
        parse_mode: "HTML", disable_web_page_preview: true,
      }),
    });
    if (!r.ok) {
      console.error("[telegram]", r.status, (await r.text()).slice(0, 200));
      return false;
    }
  }
  return true;
}

/** Call any Telegram Bot API method; returns the `result` or null on failure. */
export async function tg<T = unknown>(method: string, body: Record<string, unknown>): Promise<T | null> {
  if (!process.env.TELEGRAM_BOT_TOKEN) return null;
  try {
    const r = await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const j = (await r.json()) as { ok: boolean; result?: T; description?: string };
    if (!j.ok) { console.error(`[telegram] ${method}:`, j.description); return null; }
    return j.result ?? null;
  } catch (e) {
    console.error(`[telegram] ${method} failed:`, e);
    return null;
  }
}

/** Secret Telegram echoes on every webhook call, derived from the bot token
 *  so no extra setting is needed. Proves a webhook request came from Telegram. */
export async function webhookSecret(): Promise<string> {
  const data = new TextEncoder().encode(`stockagent-webhook:${process.env.TELEGRAM_BOT_TOKEN ?? ""}`);
  const hash = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 48);
}
