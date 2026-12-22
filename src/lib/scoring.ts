import type { StockRow, ScanWeights } from "./types";

// ── Raw pillar quality (0–1), independent of weight ─────────────────────────────

/**
 * Average a pillar's two metrics. If one is missing, it counts as NEUTRAL
 * (0.5) instead of being dropped — otherwise a single strong number would
 * decide the whole pillar, and stocks with gaps in their data would jump up
 * the rankings. Both missing → 0 (no evidence at all), as before.
 */
function pairWithNeutral(a: number | null, b: number | null): number {
  if (a == null && b == null) return 0;
  return ((a ?? 0.5) + (b ?? 0.5)) / 2;
}

function normGrowth(row: StockRow): number {
  const epsNorm = row.earningsGrowth != null ? Math.max(0, Math.min(1, row.earningsGrowth / 0.5)) : null;
  const revNorm = row.revenueGrowth != null ? Math.max(0, Math.min(1, row.revenueGrowth / 0.3)) : null;
  return pairWithNeutral(epsNorm, revNorm);
}

function normProfitability(row: StockRow): number {
  const omNorm = row.operatingMargin != null ? Math.max(0, Math.min(1, row.operatingMargin / 0.25)) : null;
  const roeNorm = row.roe != null ? Math.max(0, Math.min(1, row.roe / 0.25)) : null;
  return pairWithNeutral(omNorm, roeNorm);
}

function normValuation(row: StockRow): number {
  const pe = row.peRatio;
  if (pe == null || pe <= 0) return 0;
  if (pe <= 10) return 1.0;
  if (pe <= 20) return 1.0 - (pe - 10) * 0.05;
  if (pe <= 40) return 0.5 - (pe - 20) * 0.0225;
  return Math.max(0, 0.05 - (pe - 40) * 0.001);
}

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
/** Linear map: `lo` → 0, `hi` → 1, clamped. */
const ramp = (x: number, lo: number, hi: number) => clamp01((x - lo) / (hi - lo));
const avg = (xs: (number | null)[]): number | null => {
  const v = xs.filter((x): x is number => x != null && Number.isFinite(x));
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
};

/**
 * Future outlook (0–1) — what analysts expect from here: next-year revenue and
 * EPS growth, upside to the mean price target, and the buy/sell consensus.
 * Returns null when there's no analyst coverage (scored as neutral, see below).
 */
export function normOutlook(row: StockRow): number | null {
  const rev = row.fwdRevenueGrowth != null ? ramp(row.fwdRevenueGrowth, 0, 0.25) : null;
  const eps = row.fwdEpsGrowth != null ? ramp(row.fwdEpsGrowth, 0, 0.30) : null;
  const upside =
    row.targetMeanPrice != null && row.targetMeanPrice > 0 && row.price
      ? ramp(row.targetMeanPrice / row.price - 1, 0, 0.40)
      : null;
  // Yahoo scale: 1 = strong buy … 5 = strong sell.
  const consensus = row.recommendationMean != null ? ramp(4 - row.recommendationMean, 0, 3) : null;
  return avg([rev, eps, upside, consensus]);
}

/**
 * Market sentiment (0–1) — how the market is actually trading the stock:
 * long-term trend (vs 200-day average), 3-month and 1-month momentum, and
 * distance from the 52-week high. Strong fundamentals + low sentiment is the
 * "market is selling it anyway" case (e.g. a sector-wide sell-off).
 */
export function normSentiment(row: StockRow): number | null {
  return avg([
    row.priceVsMa200 != null ? ramp(row.priceVsMa200, -0.15, 0.15) : null,
    row.momentum3m   != null ? ramp(row.momentum3m, -0.20, 0.20) : null,
    row.momentum1m   != null ? ramp(row.momentum1m, -0.10, 0.10) : null,
    row.offHigh      != null ? ramp(row.offHigh, -0.40, 0) : null,
  ]);
}

export function scoreGrowth(row: StockRow, weight: number): number {
  return normGrowth(row) * weight;
}
export function scoreProfitability(row: StockRow, weight: number): number {
  return normProfitability(row) * weight;
}
export function scoreValuation(row: StockRow, weight: number): number {
  return normValuation(row) * weight;
}

/**
 * Financial-health guard (0.70–1.0). High leverage and weak liquidity drag the
 * composite down so a cheap-looking, fast-growing but debt-laden company (e.g.
 * a post-acquisition rollup) can't top the rankings on growth alone. Missing
 * data → no penalty (we don't punish absent fundamentals).
 */
export function financialHealthFactor(row: StockRow): number {
  let f = 1;
  const de = row.debtToEquity; // stored as a percentage (150 = 150%)
  if (de != null) {
    if (de > 300)      f *= 0.80;
    else if (de > 200) f *= 0.88;
    else if (de > 120) f *= 0.94;
  }
  const cr = row.currentRatio;
  if (cr != null) {
    if (cr < 0.5)    f *= 0.90;
    else if (cr < 1) f *= 0.96;
  }
  return f;
}

/**
 * Recompute the weighted composite score (0–100 when weights sum to 100)
 * from the raw pillar quality already stored on the row. Used for instant
 * client-side re-ranking when the user changes weights after a scan.
 */
export function computeWeightedScore(row: StockRow, weights: ScanWeights): number {
  return weightedParts(
    row.qualityGrowth ?? 0, row.qualityProfitability ?? 0, row.qualityValuation ?? 0,
    row.qualityOutlook ?? null, row.qualitySentiment ?? null, weights,
  ).base * (row.healthFactor ?? financialHealthFactor(row));
}

/**
 * A stock's score split into its five pillar contributions under the given
 * weights, scaled by the health factor so the parts add up to the displayed
 * score. Powers the score ring.
 */
export function scoreParts(row: StockRow, weights: ScanWeights) {
  const qo = row.qualityOutlook ?? null;
  const qs = row.qualitySentiment ?? null;
  const p = weightedParts(
    row.qualityGrowth ?? 0, row.qualityProfitability ?? 0, row.qualityValuation ?? 0,
    qo, qs, weights,
  );
  const hf = row.healthFactor ?? financialHealthFactor(row);
  return {
    growth: p.sg * hf,
    profitability: p.sp * hf,
    valuation: p.sv * hf,
    outlook: p.so * hf,
    sentiment: p.ss * hf,
    total: p.base * hf,
  };
}

/** What a stock without outlook or sentiment data gets for that pillar. */
export const NEUTRAL_QUALITY = 50;

/**
 * Weighted blend of the pillar qualities (each 0–100). Every pillar always
 * counts, so no pillar can add more points than its weight. Missing outlook or
 * sentiment scores as neutral: dropping the pillar instead would hand its
 * weight to the others and lift stocks nobody covers above covered ones.
 * Missing fundamentals still score 0.
 */
function weightedParts(
  qg: number, qp: number, qv: number,
  qo: number | null, qs: number | null,
  w: ScanWeights,
) {
  const wo = w.outlook ?? 0;
  const ws = w.sentiment ?? 0;
  const den = w.growth + w.profitability + w.valuation + wo + ws;
  if (den <= 0) return { base: 0, sg: 0, sp: 0, sv: 0, so: 0, ss: 0 };
  const sg = (qg * w.growth) / den;
  const sp = (qp * w.profitability) / den;
  const sv = (qv * w.valuation) / den;
  const so = ((qo ?? NEUTRAL_QUALITY) * wo) / den;
  const ss = ((qs ?? NEUTRAL_QUALITY) * ws) / den;
  return { base: sg + sp + sv + so + ss, sg, sp, sv, so, ss };
}

/** Enough data to score meaningfully */
export function hasMinData(row: StockRow): boolean {
  if (row.error) return false;
  if (row.price == null || row.price <= 0) return false;
  const hasValuation     = row.peRatio != null && row.peRatio > 0;
  const hasGrowth        = row.earningsGrowth != null || row.revenueGrowth != null;
  const hasProfitability = row.operatingMargin != null || row.roe != null;
  // For FMP (PE only) accept PE alone; for yfinance accept any financial metric
  return hasValuation || hasGrowth || hasProfitability;
}

export function applyScores(row: StockRow, weights: ScanWeights): StockRow {
  const qg = normGrowth(row) * 100;
  const qp = normProfitability(row) * 100;
  const qv = normValuation(row) * 100;
  const no = normOutlook(row);
  const ns = normSentiment(row);
  const qo = no != null ? no * 100 : null;
  const qs = ns != null ? ns * 100 : null;
  const p = weightedParts(qg, qp, qv, qo, qs, weights);
  const hf = financialHealthFactor(row);
  return {
    ...row,
    qualityGrowth: qg,
    qualityProfitability: qp,
    qualityValuation: qv,
    qualityOutlook: qo,
    qualitySentiment: qs,
    outlookMissing: qo == null,
    sentimentMissing: qs == null,
    scoreGrowth: p.sg,
    scoreProfitability: p.sp,
    scoreValuation: p.sv,
    scoreOutlook: p.so,
    scoreSentiment: p.ss,
    healthFactor: hf,
    score: p.base * hf,
  };
}

export function generateInsight(row: StockRow): string {
  const parts: string[] = [];
  const { earningsGrowth: eps, revenueGrowth: rev, operatingMargin: om, peRatio: pe, debtToEquity: de } = row;

  if (eps != null && eps > 0.5) parts.push(`Earnings +${(eps * 100).toFixed(0)}% YoY`);
  else if (eps != null && eps > 0.2) parts.push(`Stable earnings (${(eps * 100).toFixed(0)}%)`);

  if (rev != null && rev > 0.3) parts.push(`Revenue +${(rev * 100).toFixed(0)}% YoY`);
  else if (rev != null && rev > 0.15) parts.push(`Growing revenue (${(rev * 100).toFixed(0)}%)`);

  if (om != null && om > 0.3) parts.push(`High margin (${(om * 100).toFixed(0)}%) — pricing power`);
  else if (om != null && om > 0.2) parts.push(`Solid profitability (${(om * 100).toFixed(0)}%)`);

  if (pe != null && pe > 0 && pe < 12) parts.push(`Low P/E (${pe.toFixed(1)}) — modest valuation`);
  else if (pe != null && pe > 0 && pe < 20) parts.push(`Fair P/E (${pe.toFixed(1)})`);

  if (de != null && de < 50) parts.push("Clean balance sheet");

  return parts.slice(0, 3).join(" • ") || "Balanced profile";
}

/** Value Investing: P/E < 20 AND Debt/Equity < 50 (yfinance stores D/E as %) */
export function isValuePlay(row: StockRow): boolean {
  const pe = row.peRatio;
  const de = row.debtToEquity;
  return pe != null && pe > 0 && pe < 20 && de != null && de < 50;
}
