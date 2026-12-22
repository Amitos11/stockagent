/**
 * Sends the morning brief from inside the server, at 09:00 Israel time on
 * weekdays. GitHub's cron used to do this and started 4–9 hours late; Render's
 * paid instance is always on, so a timer here is on time.
 *
 * It calls the app's own endpoints, which hold the once-a-day rule. A failed
 * try is repeated every 10 minutes, up to 4 tries, and never after 12:00.
 */
const TICK_MS = 60_000;
const RETRY_MS = 10 * 60_000;
const MAX_TRIES = 4;
const FROM_HOUR = 9, UNTIL_HOUR = 12;

const g = globalThis as unknown as { __briefTimer?: ReturnType<typeof setInterval> };

export function israelNow(now = new Date()) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Jerusalem", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", hourCycle: "h23", weekday: "short",
    }).formatToParts(now).map((x) => [x.type, x.value]),
  );
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour), weekend: p.weekday === "Sat" || p.weekday === "Sun" };
}

export const inWindow = (t: ReturnType<typeof israelNow>) => !t.weekend && t.hour >= FROM_HOUR && t.hour < UNTIL_HOUR;

async function runBrief(base: string): Promise<boolean> {
  // Refresh the scan (instant when the 2-hour cache is warm).
  const scan = await fetch(`${base}/api/scan/stream?limit=9999`, { signal: AbortSignal.timeout(300_000) });
  const reader = scan.body?.getReader();
  while (reader && !(await reader.read()).done) { /* drain */ }
  // Builds the month's AI portfolio only if there is none yet.
  await fetch(`${base}/api/ai-portfolio?auto=1`, { method: "POST", signal: AbortSignal.timeout(180_000) })
    .then((r) => r.arrayBuffer()).catch(() => null);
  const res = await fetch(`${base}/api/daily-brief`, { method: "POST", signal: AbortSignal.timeout(180_000) });
  const body = (await res.json()) as { sent?: boolean; skipped?: string; error?: string };
  console.log("[scheduler] brief:", res.status, JSON.stringify(body));
  return !!body.sent || body.skipped === "already_sent_today";
}

export function startScheduler() {
  if (g.__briefTimer) return;
  const base = `http://127.0.0.1:${process.env.PORT || 3000}`;
  let day = "", tries = 0, done = false, busy = false, nextTry = 0;
  g.__briefTimer = setInterval(async () => {
    const t = israelNow();
    if (t.date !== day) { day = t.date; tries = 0; done = false; nextTry = 0; }
    if (done || busy || !inWindow(t) || tries >= MAX_TRIES || Date.now() < nextTry) return;
    busy = true; tries += 1; nextTry = Date.now() + RETRY_MS;
    try { done = await runBrief(base); }
    catch (e) { console.error("[scheduler] brief failed:", e instanceof Error ? e.message : e); }
    finally { busy = false; }
  }, TICK_MS);
  console.log("[scheduler] morning brief timer started");
}
