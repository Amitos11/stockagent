/**
 * GET /api/telegram/setup — points the bot at /api/telegram/webhook and sets
 * its command menu. Safe to call repeatedly (it always registers the same
 * URL and secret); returns no token or chat details.
 */
import { NextResponse } from "next/server";
import { tg, webhookSecret } from "@/lib/telegram";

export const dynamic = "force-dynamic";

const APP_URL = process.env.APP_URL || "https://stockagent-zudp.onrender.com";

export async function GET() {
  if (!process.env.TELEGRAM_BOT_TOKEN || !process.env.TELEGRAM_CHAT_ID) {
    return NextResponse.json({ ok: false, error: "not_configured" }, { status: 503 });
  }
  const webhook = await tg("setWebhook", {
    url: `${APP_URL}/api/telegram/webhook`,
    secret_token: await webhookSecret(),
    allowed_updates: ["message"],
    drop_pending_updates: true,
  });
  const commands = await tg("setMyCommands", {
    commands: [
      { command: "portfolio", description: "מצב התיק שלי" },
      { command: "watch", description: "מעקב אחרי ציון של מניה" },
      { command: "unwatch", description: "הסרה מהמעקב" },
      { command: "help", description: "איך משתמשים בבוט" },
    ],
  });
  return NextResponse.json({ ok: webhook === true, commands: commands === true });
}
