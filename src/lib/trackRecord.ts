/**
 * Weekly Top-10 baskets and how they did. Types and maths only, so the browser
 * can use it too; reading and building snapshots is in snapshots.ts.
 */
export interface SnapshotPick { symbol: string; name: string; score: number; price: number; currency: string }
export interface Snapshot {
  date: string;
  /** Equal weights, at the last close before `date`. */
  picks: SnapshotPick[];
  sp500: number;
  ta125: number;
  /**
   * What the previous basket returned up to now. Both ends come from one price
   * request, so a stock split in between can't distort it.
   */
  previous?: { date: string; returns: Record<string, number>; missing?: string[] };
}
export interface TrackPoint { date: string; top10: number; sp500: number; ta125: number }

/** Cumulative returns since the first snapshot, as fractions. */
export function trackPoints(snaps: Snapshot[]): TrackPoint[] {
  let growth = 1;
  return snaps.map((s, i) => {
    if (i > 0) {
      const r = Object.values(s.previous?.returns ?? {});
      if (r.length) growth *= 1 + r.reduce((a, b) => a + b, 0) / r.length;
    }
    return { date: s.date, top10: growth - 1, sp500: s.sp500 / snaps[0].sp500 - 1, ta125: s.ta125 / snaps[0].ta125 - 1 };
  });
}
