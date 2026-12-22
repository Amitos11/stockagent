export interface StockRow {
  symbol: string;
  name?: string;
  price?: number;
  currency?: string;
  sector?: string;
  industry?: string;
  marketCap?: number;
  marketCapDisplay?: string;
  // Valuation
  peRatio?: number;
  forwardPE?: number;
  pegRatio?: number;
  // Growth
  earningsGrowth?: number;
  revenueGrowth?: number;
  // Profitability
  operatingMargin?: number;
  profitMargin?: number;
  roe?: number;
  // Balance sheet
  debtToEquity?: number;
  currentRatio?: number;
  // Financials TTM
  financialCurrency?: string;
  totalRevenue?: number;
  grossProfits?: number;
  ebitda?: number;
  netIncomeTTM?: number;
  /** One-off gains inside netIncomeTTM; peRatio leaves them out. */
  oneOffGains?: number | null;
  opIncomeTTM?: number;
  // Analyst targets
  targetMeanPrice?: number;
  targetHighPrice?: number;
  targetLowPrice?: number;
  numAnalysts?: number;
  recommendationKey?: string;
  recommendationMean?: number;
  // Price action
  dayChange?: number;
  fiftyTwoWeekHigh?: number;
  fiftyTwoWeekLow?: number;
  /** Next report date, YYYY-MM-DD. */
  nextEarnings?: string;
  /** Before the US market opens or after it closes. Confirmed dates only. */
  nextEarningsTime?: "before" | "after";
  /** false = Yahoo's estimate of the date. */
  nextEarningsConfirmed?: boolean;
  // Market sentiment inputs (fractions, from a year of daily closes)
  momentum1m?: number;
  momentum3m?: number;
  momentum6m?: number;
  momentum12m?: number;
  priceVsMa50?: number;
  priceVsMa200?: number;
  offHigh?: number;          // price vs 52-week high (≤ 0)
  // Future outlook inputs (analyst consensus, next fiscal year)
  fwdRevenueGrowth?: number;
  fwdEpsGrowth?: number;
  analystBuy?: number;
  analystHold?: number;
  analystSell?: number;
  // Scores — weighted contributions (sum to `score`)
  scoreGrowth?: number;
  scoreProfitability?: number;
  scoreValuation?: number;
  score?: number;
  // Raw pillar quality on a 0–100 scale, independent of weight.
  // Used by the drawer pillars and for instant client-side re-ranking.
  qualityGrowth?: number;
  qualityProfitability?: number;
  qualityValuation?: number;
  // null/undefined = no data: the pillar is scored as neutral (50)
  qualityOutlook?: number | null;
  qualitySentiment?: number | null;
  outlookMissing?: boolean;
  sentimentMissing?: boolean;
  scoreOutlook?: number;
  scoreSentiment?: number;
  // Financial-health multiplier (0.70–1.0) applied to the composite score.
  healthFactor?: number;
  insight?: string;
  // Enrichment (Top 10 only)
  news?: NewsItem[];
  management?: Management;
  quarterly?: QuarterlyData;
  forecasts?: ForwardEstimates;
  lastEarnings?: EarningsHistory;
  analyst?: AnalystData;
  // Value investing flags
  isValuePlay?: boolean;
  rank?: number;
  /** When the row was fetched from Yahoo (ISO, UTC). */
  asOf?: string;
  error?: string;
  errorCode?: LookupError;
}

/** Why a single-stock lookup failed. */
export type LookupError = "unknown_symbol" | "rate_limited" | "upstream";

export interface NewsItem {
  title: string;
  link?: string;
  source?: string;
  published?: string;
  sentiment?: "positive" | "negative" | "neutral";
}

export interface Management {
  ceo?: Officer | null;
  cfo?: Officer | null;
}

export interface Officer {
  name: string;
  title?: string;
  age?: number;
}

export interface QuarterlyData {
  qDate?: string;
  qRevenue?: number;
  qOperatingIncome?: number;
  qNetIncome?: number;
}

export interface ForwardEstimates {
  nextQEps?: number;
  nextQEpsGrowth?: number;
  nextQRevenue?: number;
  nextQRevenueGrowth?: number;
  nextYEps?: number;
  nextYEpsGrowth?: number;
  nextYRevenue?: number;
  nextYRevenueGrowth?: number;
}

export interface EarningsHistory {
  reportDate?: string;
  epsActual?: number;
  epsEstimate?: number;
  epsDifference?: number;
  surprisePct?: number;
  beat?: boolean;
}

export interface AnalystData {
  targetMean?: number | null;
  targetHigh?: number | null;
  targetLow?: number | null;
  numAnalysts?: number | null;
  recommendationKey?: string;
  recommendationMean?: number | null;
}

export interface ScanWeights {
  growth: number;
  profitability: number;
  valuation: number;
  outlook: number;    // forward analyst estimates + target upside
  sentiment: number;  // market momentum / trend
}

export const DEFAULT_WEIGHTS: ScanWeights = {
  growth: 25, profitability: 25, valuation: 20, outlook: 15, sentiment: 15,
};

/** Parse weights from URL params; any missing param falls back to the default. */
export function parseWeights(get: (k: string) => string | null): ScanWeights {
  const n = (k: keyof ScanWeights) => {
    const raw = get(k);
    const v = Number(raw);
    return raw != null && Number.isFinite(v) && v >= 0 ? v : DEFAULT_WEIGHTS[k];
  };
  return {
    growth: n("growth"), profitability: n("profitability"), valuation: n("valuation"),
    outlook: n("outlook"), sentiment: n("sentiment"),
  };
}

export interface ScanResult {
  valid: StockRow[];
  scannedAt: string;
  weights: ScanWeights;
}

export interface CandleData {
  time: string;
  open: number;
  high: number;
  low: number;
  close: number;
}
