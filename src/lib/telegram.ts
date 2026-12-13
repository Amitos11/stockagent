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
