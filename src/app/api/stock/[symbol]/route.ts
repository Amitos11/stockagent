import { NextRequest, NextResponse } from "next/server";
import { fetchStock, fetchFullEnrich } from "@/lib/fetcher";
import { applyScores, generateInsight, isValuePlay } from "@/lib/scoring";
import { getStock, putStock } from "@/lib/stockCache";
import { getSector } from "@/lib/tickers";
import type { ScanWeights, StockRow } from "@/lib/types";
import { parseWeights } from "@/lib/types";

// A row counts as "fully enriched" only when it actually carries detail data.
// An empty `quarterly: {}` is truthy but useless, and Yahoo intermittently
// returns empty enrich — so we must not treat that as complete (it would stick
// in cache and never re-fetch the beat/miss + analyst data).
function isEnriched(r: StockRow): boolean {
  return (
    r.lastEarnings?.beat !== undefined ||
    !!r.analyst?.recommendationKey ||
    r.forecasts?.nextQEps != null ||
    (r.news?.length ?? 0) > 0
  );
  // (Not quarterly: scan rows now carry latest-quarter figures themselves,
  // so their presence no longer means the per-stock detail was fetched.)
}

/**
 * Latest-quarter figures: use the income-statement quarter only if it has
 * revenue; otherwise the scan's quarter (same Yahoo timeseries that feeds the
 * scores, so its fields are internally consistent). Never mix the two — they
 * can describe different quarters.
 */
function pickQuarterly(enrich?: StockRow["quarterly"], fallback?: StockRow["quarterly"]) {
  if (enrich?.qRevenue != null) return enrich;
  if (fallback && (fallback.qRevenue != null || fallback.qNetIncome != null)) return fallback;
  return enrich;
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ symbol: string }> }
) {
  const { symbol } = await params;
  const url = new URL(req.url);
  const weights: ScanWeights = parseWeights((k) => url.searchParams.get(k));

  const sym = symbol.toUpperCase();

  // Cache hit with real enriched detail — return immediately.
  const cached = getStock(sym);
  if (cached && !cached.sector) cached.sector = getSector(sym);
  if (cached && isEnriched(cached)) return NextResponse.json(cached);

  // Cached scan row without detail (or a poisoned empty enrich) — enrich now.
  if (cached) {
    const enrich = await fetchFullEnrich(sym);
    const merged = {
      ...cached,
      news:         enrich.news,
      management:   enrich.management,
      quarterly:    pickQuarterly(enrich.quarterly, cached.quarterly),
      forecasts:    enrich.forecasts,
      lastEarnings: enrich.lastEarnings,
      // Real analyst targets/recommendation override the scan's 52w fallback.
      analyst:      enrich.analyst,
      ...(enrich.analyst?.targetMean != null ? {
        targetMeanPrice:    enrich.analyst.targetMean,
        targetHighPrice:    enrich.analyst.targetHigh ?? cached.targetHighPrice,
        targetLowPrice:     enrich.analyst.targetLow ?? cached.targetLowPrice,
        numAnalysts:        enrich.analyst.numAnalysts ?? cached.numAnalysts,
        recommendationKey:  enrich.analyst.recommendationKey || cached.recommendationKey,
        recommendationMean: enrich.analyst.recommendationMean ?? cached.recommendationMean,
      } : {}),
    };
    // Only cache if the enrich actually produced detail — never poison the cache
    // with an empty result that would block future re-fetches.
    if (isEnriched(merged)) putStock(merged);
    return NextResponse.json(merged);
  }

  // Cache miss — fetch from yfinance (2 Python calls)
  const [row, enrich] = await Promise.all([
    fetchStock(sym),
    fetchFullEnrich(sym),
  ]);

  if (row.error) return NextResponse.json(row);

  // yfinance often returns an empty sector for on-demand lookups (same gap
  // the scan route backfills). Without this, an analyzed ticker outside the
  // scanned universe (e.g. typed into "Analyze any ticker") shows a blank
  // sector chip instead of a real one.
  if (!row.sector) row.sector = getSector(sym);

  let scored = applyScores(row, weights);
  scored.insight      = generateInsight(scored);
  scored.isValuePlay  = isValuePlay(scored);
  scored.news         = enrich.news;
  scored.management   = enrich.management;
  scored.quarterly    = pickQuarterly(enrich.quarterly, row.quarterly);
  scored.forecasts    = enrich.forecasts;
  scored.lastEarnings = enrich.lastEarnings;
  scored.analyst      = enrich.analyst;
  if (enrich.analyst?.targetMean != null) {
    scored.targetMeanPrice    = enrich.analyst.targetMean;
    scored.targetHighPrice    = enrich.analyst.targetHigh ?? scored.targetHighPrice;
    scored.targetLowPrice     = enrich.analyst.targetLow ?? scored.targetLowPrice;
    scored.numAnalysts        = enrich.analyst.numAnalysts ?? scored.numAnalysts;
    scored.recommendationKey  = enrich.analyst.recommendationKey || scored.recommendationKey;
    scored.recommendationMean = enrich.analyst.recommendationMean ?? scored.recommendationMean;
  }

  // Cache only when enrichment succeeded, so a flaky empty result is retried
  // on the next open instead of sticking for the full TTL.
  if (isEnriched(scored)) putStock(scored);
  return NextResponse.json(scored);
}
