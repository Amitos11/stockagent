/**
 * GET /api/scan/stream?growth=25&profitability=25&valuation=20&outlook=15&sentiment=15&limit=500
 *
 * Streams a scan via SSE: `start`, one `stock` per ticker, then `complete`.
 * A cached scan arrives as a single `complete` carrying the ranked rows.
 * Sharing, queueing and caching of scans live in lib/scanManager.
 */
import { NextRequest } from "next/server";
import { ALL_TICKERS, ISRAELI_TICKERS } from "@/lib/tickers";
import { getScan, rankScan, scoreRow } from "@/lib/scanManager";
import { parseWeights } from "@/lib/types";

export const dynamic = "force-dynamic";

const enc = new TextEncoder();
const sse = (type: string, data?: unknown) => enc.encode(`data: ${JSON.stringify({ type, data })}\n\n`);

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const weights = parseWeights((k) => sp.get(k));

  // How many tickers to scan: clamped to [1, full universe], default all.
  const rawLimit = Number(sp.get("limit"));
  const limit = Number.isFinite(rawLimit) && rawLimit > 0
    ? Math.min(Math.floor(rawLimit), ALL_TICKERS.length)
    : ALL_TICKERS.length;
  // Israeli stocks sit at the tail of the universe, so always add them back.
  const symbols = Array.from(new Set([...ALL_TICKERS.slice(0, limit), ...ISRAELI_TICKERS]));

  let closed = false;
  // A scan keeps running if its client leaves: others may be sharing it, and
  // finishing (~15s) fills the cache for the next visit.
  req.signal.addEventListener("abort", () => { closed = true; });

  const stream = new ReadableStream({
    async start(controller) {
      const send = (chunk: Uint8Array) => {
        if (closed) return;
        try { controller.enqueue(chunk); } catch { closed = true; }
      };
      // Render's proxy drops silent connections; a queued request has no rows yet.
      const ping = setInterval(() => send(enc.encode(": waiting\n\n")), 10_000);
      let received = 0;
      try {
        send(sse("start", { total: symbols.length }));
        const result = await getScan(symbols, (row) => {
          received++;
          if (!closed) send(sse("stock", { row: scoreRow(row, weights), received, total: symbols.length }));
        }, () => !closed);
        if (result && !closed) {
          // Live clients already have every row; only a cached scan carries them.
          send(sse("complete", result.live
            ? { scannedAt: result.scan.scannedAt, weights }
            : rankScan(result.scan, weights)));
        }
      } catch (err) {
        send(sse("error", { message: err instanceof Error ? err.message : "scan failed" }));
      } finally {
        clearInterval(ping);
        try { controller.close(); } catch { /* client already gone */ }
      }
    },
    cancel() { closed = true; },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-store, no-cache, must-revalidate",
      "Connection": "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
