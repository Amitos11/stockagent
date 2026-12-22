/**
 * GET /api/snapshot: this week's Top 10 with prices and index levels, for the
 * weekly GitHub job to commit. Saves nothing, so calling it is harmless.
 */
import { NextResponse } from "next/server";
import { buildSnapshot } from "@/lib/snapshots";
import type { Snapshot } from "@/lib/trackRecord";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const TTL_MS = 10 * 60_000;
let cached: { at: number; job: Promise<Snapshot> } | null = null;

export async function GET() {
  if (!cached || Date.now() - cached.at > TTL_MS) cached = { at: Date.now(), job: buildSnapshot() };
  try {
    return NextResponse.json(await cached.job);
  } catch (e) {
    cached = null;
    console.error("[snapshot]", e);
    return NextResponse.json({ error: e instanceof Error ? e.message : "failed" }, { status: 502 });
  }
}
