/** GET /api/track-record: cumulative return of the weekly Top 10 against two indices. */
import { NextResponse } from "next/server";
import { loadSnapshots } from "@/lib/snapshots";
import { trackPoints } from "@/lib/trackRecord";

export const dynamic = "force-dynamic";

export async function GET() {
  const snaps = await loadSnapshots();
  return NextResponse.json({ points: trackPoints(snaps), basket: snaps.at(-1) ?? null });
}
