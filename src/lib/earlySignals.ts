import { oneListingEach } from "./tickers";
import type { StockRow } from "./types";
import { computeWeightedScore, hasMinData } from "./scoring";
import { fundamentalQuality, healthTier } from "./signals";
import { DEFAULT_WEIGHTS } from "./types";

/**
 * "Early" signals for the daily personal-agent brief. These look for change
 * that the plain ranking doesn't show yet — a quality stock turning up after
 * a sell-off, a fresh move above the 50-day average, analysts far ahead of
 * the price, strength pushing into new highs. Deterministic and free: the AI
 * only writes up what these rules found.
 */

export type SignalId = "reversal" | "ma50_cross" | "analyst_gap" | "breakout";

export const SIGNAL_LABELS: Record<SignalId, string> = {
  reversal:    "Turning up after a sell-off",
  ma50_cross:  "Just moved above its 50-day average",
  analyst_gap: "Analysts far ahead of the price",
  breakout:    "Pushing into new highs on strong numbers",
};

export interface EarlySignal {
  row: StockRow;
  score: number;
  signals: SignalId[];
  strength: number; // for ranking
}

export function findEarlySignals(rows: StockRow[], limit = 12): EarlySignal[] {
  const out: EarlySignal[] = [];
  for (const r of oneListingEach(rows)) {
    if (r.error || !hasMinData(r) || r.qualityGrowth == null || !r.price) continue;
    if (healthTier(r).level === "risk") continue; // skip balance-sheet red flags
    const score = computeWeightedScore(r, DEFAULT_WEIGHTS);
    const fq = fundamentalQuality(r);
    const m1 = r.momentum1m, m3 = r.momentum3m, ma50 = r.priceVsMa50, ma200 = r.priceVsMa200;
    const upside = r.targetMeanPrice && r.price ? r.targetMeanPrice / r.price - 1 : null;
    const signals: SignalId[] = [];
    let strength = 0;

    // 1. Quality business, sold off over 3 months, now turning up this month.
    if (fq >= 55 && m3 != null && m3 <= -0.10 && m1 != null && m1 >= 0.03) {
      signals.push("reversal");
      strength += fq / 100 + Math.min(0.5, -m3) + Math.min(0.3, m1);
    }
    // 2. Fresh move just above the 50-day average, long-term trend not broken.
    if (score >= 55 && ma50 != null && ma50 > 0 && ma50 <= 0.04 && m1 != null && m1 > 0 && (ma200 == null || ma200 > -0.05)) {
      signals.push("ma50_cross");
      strength += score / 100 + 0.2;
    }
    // 3. Analysts see big upside and expect growth, the market hasn't followed —
    //    and the selling has stopped (flat-to-up month), which is what makes it early
    //    rather than a falling knife.
    if (score >= 50 && upside != null && upside >= 0.40 && (r.analystBuy ?? 0) >= 5 &&
        (r.qualityOutlook ?? 0) >= 70 && (r.qualitySentiment ?? 100) < 40 &&
        m1 != null && m1 >= -0.02) {
      signals.push("analyst_gap");
      strength += Math.min(0.8, upside) + (r.qualityOutlook ?? 0) / 200;
    }
    // 4. Strong numbers and price pushing into new highs.
    if (score >= 65 && r.offHigh != null && r.offHigh > -0.03 && m1 != null && m1 >= 0.05) {
      signals.push("breakout");
      strength += score / 100 + Math.min(0.3, m1);
    }

    if (signals.length) out.push({ row: r, score, signals, strength: strength + signals.length * 0.25 });
  }
  return diversify(out.sort((a, b) => b.strength - a.strength), limit);
}

/**
 * Pick in rotation across signal types (max 4 per type) and cap each sector
 * at 3, so one crowded theme — e.g. a sector-wide sell-off — can't fill the
 * whole list.
 */
function diversify(sorted: EarlySignal[], limit: number): EarlySignal[] {
  const PER_SIGNAL = 4, PER_SECTOR = 3;
  const queues = new Map<SignalId, EarlySignal[]>();
  for (const s of sorted) {
    const primary = s.signals[0];
    if (!queues.has(primary)) queues.set(primary, []);
    queues.get(primary)!.push(s);
  }
  const picked: EarlySignal[] = [];
  const perSignal = new Map<SignalId, number>();
  const perSector = new Map<string, number>();
  let progress = true;
  while (picked.length < limit && progress) {
    progress = false;
    for (const [sig, q] of queues) {
      if ((perSignal.get(sig) ?? 0) >= PER_SIGNAL) continue;
      while (q.length) {
        const s = q.shift()!;
        // The owner favours Tel Aviv stocks: they're one group with more room,
        // whatever their industry.
        const sector = s.row.symbol.endsWith(".TA") ? "TASE" : s.row.sector ?? "Other";
        const cap = sector === "TASE" ? 5 : PER_SECTOR;
        if ((perSector.get(sector) ?? 0) >= cap) continue;
        picked.push(s);
        perSignal.set(sig, (perSignal.get(sig) ?? 0) + 1);
        perSector.set(sector, (perSector.get(sector) ?? 0) + 1);
        progress = true;
        break;
      }
      if (picked.length >= limit) break;
    }
  }
  return picked;
}
