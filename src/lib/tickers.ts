// ~590 ticker universe — US large/mid-cap by sector + Israeli NASDAQ + TASE.
//
// The universe is defined ONCE, grouped by sector, in `UNIVERSE` below.
// `TICKERS`, `SECTOR_MAP`, and `ALL_TICKERS` are all derived from it, so adding
// a symbol in one place keeps the ticker list and its sector colour in sync.

export type SectorKey =
  | "Tech"
  | "Semis"
  | "Software"
  | "Healthcare"
  | "Consumer"
  | "Finance"
  | "Energy"
  | "Industrial"
  | "Comms"
  | "Real Estate"
  | "Israel"
  | "TASE"    // Tel Aviv stock whose industry Yahoo doesn't give
  | "Other";  // looked up on demand, industry unknown

// ── Sector-grouped universe (US + Israeli NASDAQ) ───────────────────────────────
// First sector a symbol appears in wins (dedup is handled in the derivation step).

const UNIVERSE: Partial<Record<SectorKey, string[]>> = {
  // Mega-cap tech & networking hardware
  Tech: [
    "AAPL", "MSFT", "GOOGL", "GOOG", "META", "AMZN", "TSLA",
    "CSCO", "IBM", "DELL", "HPQ", "HPE",
    "NTAP", "STX", "WDC", "GLW", "FFIV", "ANET", "MSI", "GEN",
    "GRMN", "KEYS", "ZBRA", "TDY", "TRMB", "PTC", "CIEN",
    "WDAY",
  ],

  // Telecom, media, entertainment & advertising
  Comms: [
    "NFLX", "DIS", "CMCSA", "T", "VZ", "TMUS", "TTWO", "EA", "WBD", "PSKY",
    "FOXA", "FOX", "OMC", "LYV", "NWSA", "MTCH",
  ],

  // Semiconductors & semiconductor equipment
  Semis: [
    "NVDA", "AVGO", "AMD", "MU", "QCOM", "AMAT", "LRCX", "ASML", "KLAC",
    "TSM", "ARM", "INTC", "TXN", "MRVL", "ON", "MCHP", "ADI", "SWKS",
    "NXPI", "MPWR", "TER", "ENTG", "QRVO", "LSCC", "GFS", "SMCI", "STM",
    "ONTO", "AMKR", "UCTT", "FORM",
  ],

  // Software, cloud, security, internet & fintech-software
  Software: [
    "ORCL", "ADBE", "CRM", "NOW", "INTU", "PLTR", "CRWD", "NET", "DDOG",
    "ZS", "PANW", "FTNT", "SNOW", "MDB", "VEEV", "HUBS", "TWLO", "OKTA",
    "BILL", "GTLB", "TEAM", "DOCU", "ZM", "SHOP", "APP", "DUOL", "TTD",
    "RBLX", "SNAP", "PINS", "U", "PATH", "S", "FROG", "ESTC",
    "DBX", "BOX", "PCOR", "BRZE", "GWRE", "MANH", "TYL", "PEGA", "APPF",
    "FICO", "ADSK", "CDNS", "SNPS", "EPAM", "CTSH", "ACN", "AKAM",
    "FSLY", "DOCN", "AI", "GTM", "ASAN", "MSTR", "DT",
    "GDDY", "VRSN", "CDW", "GLOB", "BSY", "OTEX", "QTWO", "BLKB", 
  ],

  // Healthcare — pharma, biotech, devices, payers & services
  Healthcare: [
    "UNH", "LLY", "JNJ", "ABBV", "MRK", "PFE", "TMO", "ABT", "DHR", "BMY",
    "AMGN", "ISRG", "GILD", "VRTX", "REGN", "CVS", "CI", "ELV", "HUM",
    "CNC", "MCK", "COR", "CAH", "ZTS", "BSX", "MDT", "SYK", "EW", "BDX",
    "BAX", "A", "IDXX", "IQV", "RMD", "DXCM", "ALGN", "MTD", "WST", "STE",
    "RVTY", "BIO", "TECH", "PODD", "MRNA", "BIIB", "INCY", "HCA",
    "UHS", "DVA", "LH", "DGX", "CRL", "WAT", "COO", "ZBH", "GEHC", "SOLV",
    "VTRS", "MOH", "TFX", "BMRN", "NBIX", "HALO",
    "ENSG", "CHE", "MEDP", "RGEN", "TWST", "THC",
  ],

  // Consumer discretionary + consumer staples
  Consumer: [
    "HD", "LOW", "NKE", "MCD", "SBUX", "TGT", "LULU", "TJX", "BKNG",
    "ABNB", "CMG", "ROST", "ORLY", "AZO", "YUM", "MAR", "HLT", "RCL",
    "CCL", "NCLH", "DHI", "LEN", "NVR", "PHM", "F", "GM", "APTV", "BWA",
    "LVS", "WYNN", "MGM", "CZR", "EBAY", "ETSY", "W", "CHWY", "DPZ", "DRI",
    "EXPE", "KMX", "BBY", "ULTA", "TSCO", "POOL", "GPC", "LKQ", "WSM",
    "RL", "TPR", "DECK", "HAS", "MAT", "NWL",
    "WMT", "COST", "PG", "KO", "PEP", "PM", "MO", "MDLZ", "CL", "KMB",
    "GIS", "KHC", "SYY", "ADM", "HSY", "STZ", "KDP", "MNST", "KR", "CAG",
    "CPB", "HRL", "MKC", "CHD", "CLX", "TSN", "TAP", "BG", "EL", "KVUE",
    "DG", "DLTR", "DKNG", "CAVA", "WING", "TXRH", "CROX", "FND", "LAD",
    "YETI",
  ],

  // Financials — banks, payments, insurers, asset managers & exchanges
  Finance: [
    "JPM", "BAC", "WFC", "C", "GS", "MS", "V", "MA", "AXP", "BLK", "SCHW",
    "SPGI", "MRSH", "CB", "PGR", "AON", "ICE", "CME", "MCO", "PNC", "USB",
    "TFC", "COF", "BNY", "STT", "FITB", "HBAN", "RF", "CFG", "KEY", "MTB",
    "ALL", "TRV", "AFL", "MET", "PRU", "AIG", "ACGL", "HIG", "AJG", "BRO",
    "WTW", "FIS", "FISV", "GPN", "PYPL", "COIN", "HOOD", "SOFI", "AFRM",
    "XYZ", "NDAQ", "CBOE", "MKTX", "AMP", "RJF", "TROW", "BEN", "IVZ",
    "NTRS", "SYF", "FDS", "CINF", "WRB", "MKL", "GL", "AIZ",
    "JKHY", "EWBC", "WAL", "ZION", "PNFP", "OZK", "RNR",
  ],

  // Energy — integrated, E&P, services & midstream
  Energy: [
    "XOM", "CVX", "COP", "SLB", "EOG", "MPC", "PSX", "VLO", "OXY", "WMB",
    "KMI", "OKE", "DVN", "FANG", "HAL", "BKR", "TRGP",
    "APA", "EQT", "LNG", "ET", "EPD", "MPLX", "PAA", "FSLR", "ENPH",
    "FE", "EIX",
  ],

  // Industrials, aerospace & defense, transports
  Industrial: [
    "CAT", "DE", "HON", "GE", "GEV", "RTX", "LMT", "BA", "NOC", "GD",
    "UNP", "UPS", "FDX", "CSX", "NSC", "MMM", "EMR", "ETN", "ITW", "PH",
    "ROK", "CMI", "PCAR", "GWW", "FAST", "URI", "JCI", "CARR", "OTIS",
    "TT", "IR", "DOV", "AME", "ROP", "FTV", "XYL", "PNR", "NDSN", "IEX",
    "GGG", "AOS", "LII", "WAB", "J", "PWR", "EME", "ACM", "JBHT", "ODFL",
    "CHRW", "EXPD", "LUV", "DAL", "UAL", "AAL", "ALK", "AXON", "TDG",
    "HWM", "HEI", "TXT", "LHX", "HII", "VRSK", "RSG", "WM", "ROL", "CTAS", "AA",
    "PAYX", "ADP", "EFX",
  ],

  // Israeli companies listed on US exchanges (NASDAQ/NYSE)
  Israel: [
    "CHKP", "NICE", "MNDY", "WIX", "GLBE", "TEVA", "RDNT", "SEDG",
    "FROG", "GTLB", "INMD", "NVMI", "CAMT", "ALAR",
  ],
};

// Tel Aviv Stock Exchange (".TA" suffix — handled separately by the data layer).
// Expanded 2026-08-11 from the official TA-125 index composition (source:
// Globes' live "הרכב מדד" table, cross-checked against the Israeli market's
// own quoted prices) — every added symbol below was verified live against
// both Yahoo's price feed AND this app's own scoring pipeline (real name,
// price, fundamentals, score) before being added. A handful of TA-125 names
// couldn't be resolved to a working Yahoo ticker and were left out (Dmri
// Group, Sella Real Estate, Carasso Motors) rather than guessed.
export const TASE_TICKERS = [
  "POLI.TA", "LUMI.TA", "DSCT.TA", "MZTF.TA", "FIBI.TA",
  "ICL.TA", "AZRG.TA", "DLEKG.TA", "ORL.TA",
  "ESLT.TA", "NICE.TA", "TEVA.TA", "NVMI.TA", "CAMT.TA",
  "ACRO.TA", "AFPR.TA", "AFRE.TA", "ALHE.TA", "AMOT.TA",
  "AMPA.TA", "ARGO.TA", "ARPT.TA", "ARYT.TA", "ASHG.TA",
  "AURA.TA", "AYAL.TA", "AZRM.TA", "BEZQ.TA", "BIG.TA",
  "BSEN.TA", "CEL.TA", "CLIS.TA", "DELG.TA", "DNYA.TA",
  "DORL.TA", "ELAL.TA", "ELCO.TA", "ELCRE.TA", "ELTR.TA",
  "ENLT.TA", "ENOG.TA", "ENRG.TA", "EQTL.TA", "FORTY.TA",
  "FOX.TA", "FTAL.TA", "GILT.TA", "GVYM.TA", "HARL.TA",
  "HLAN.TA", "IBI.TA", "IDIN.TA", "ILCO.TA", "INRM.TA",
  "ISCD.TA", "ISRA.TA", "ISRO.TA", "KEN.TA", "MGDL.TA",
  "MGOR.TA", "MLSR.TA", "MMHD.TA", "MTAV.TA", "MTRX.TA",
  "NOFR.TA", "NVPT.TA", "NWMD.TA", "NYAX.TA", "OPCE.TA",
  "ORA.TA", "PAZ.TA", "PHOE.TA", "PRTC.TA", "PTNR.TA",
  "RATI.TA", "RIT1.TA", "RLCO.TA", "SAE.TA", "SKBN.TA",
  "SMT.TA", "SPEN.TA", "STRS.TA", "TASE.TA", "TMRP.TA",
  "TSEM.TA",

  // Added 2026-08-11 from 4 TASE sector indices not fully covered by TA-125:
  // Insurance (ת"א ביטוח), Defense/Security (ת"א ביטחוניות),
  // Technology (ת"א טכנולוגיה), Real Estate (ת"א נדל"ן) — source: Globes'
  // live "הרכב מדד" composition pages, cross-referenced against the existing
  // 86-symbol list above to exclude duplicates, then verified live against
  // Yahoo's chart API (exact agorot-price match to the Globes snapshot)
  // before being added. See PR description for the full candidate list,
  // including names that were checked but left out (dupes, no resolvable
  // Yahoo ticker, or illiquid micro-caps).
  "WESR.TA", "LBRA.TA",       // Insurance: Wesure Global Tech, Libra Insurance
  "TSG.TA", "CMER.TA", "NXSN.TA", "PCBT.TA", "TATT.TA",
  // Defense: TSG IT Advanced Systems, Mer Group, NextVision, PCB Technologies, TAT Technologies
  "AUDC.TA", "ELRN.TA", "PERI.TA", "ALLT.TA",
  // Technology: AudioCodes, Elron Ventures, Perion Network, Allot
  "GCT.TA", "PTBL.TA", "DISI.TA",
  // Real Estate: G City, Property & Building, Discount Investment Corp
  "THES.TA",
  // Defense/Technology: ThirdEye Systems (עין שלישית מערכות) — added after
  // user follow-up; initially skipped as a small-cap but verified live
  // (exact agorot-price match) and worth including for a defense-tech name.
] as const;

// Industry of each Tel Aviv stock, from Yahoo's company profiles (2026-12-22),
// mapped by yahooSector() below. Utilities sit under Energy and materials under
// Industrial, as for the US names.
const TASE_SECTORS: Partial<Record<SectorKey, string>> = {
  Finance: `
    AYAL CLIS DSCT ELRN FIBI HARL IBI IDIN ISCD LBRA LUMI MGDL MMHD MTAV MZTF PHOE POLI TASE
    WESR`,
  "Real Estate": `
    ACRO AFPR AFRE ALHE AMOT ARGO ARPT ASHG AURA AZRG BIG DISI ELCRE GCT GVYM MGOR MLSR PTBL
    RIT1 SMT`,
  Energy: `
    DLEKG DORL ENLT ENOG ENRG EQTL ISRA KEN NOFR NVPT NWMD OPCE ORA ORL PAZ RATI TMRP`,
  Industrial: `
    AMPA ARYT BSEN DNYA ELAL ELCO ELTR ESLT ICL ILCO INRM NXSN SKBN SPEN TATT THES`,
  Software: `
    ALLT FORTY HLAN MTRX NICE NYAX TSG`,
  Tech: `
    AUDC CMER GILT PCBT PRTC RLCO`,
  Semis: `
    CAMT NVMI TSEM`,
  Comms: `
    BEZQ CEL PERI PTNR`,
  Consumer: `
    AZRM DELG FOX FTAL ISRO SAE STRS`,
  Healthcare: `
    TEVA`,
};

// ── One company, two listings ───────────────────────────────────────────────────

/**
 * Second listings of a company that is also in the universe → the listing we
 * rank. Both are scanned (the owner may hold either one, and prices differ),
 * but rankings show a company once.
 */
const SECOND_LISTING: Record<string, string> = {
  "TEVA.TA": "TEVA", "NICE.TA": "NICE", "CAMT.TA": "CAMT", "NVMI.TA": "NVMI",
  GOOG: "GOOGL", FOX: "FOXA",
};

/** Drop second listings whose main listing is also in the list. */
export function oneListingEach<T extends { symbol: string }>(rows: T[]): T[] {
  const have = new Set(rows.map((r) => r.symbol));
  return rows.filter((r) => !have.has(SECOND_LISTING[r.symbol] ?? ""));
}

/** "Also listed as TEVA.TA (Tel Aviv)", or null when there's a single listing. */
export function otherListing(symbol: string): string | null {
  const other = SECOND_LISTING[symbol]
    ?? Object.keys(SECOND_LISTING).find((k) => SECOND_LISTING[k] === symbol);
  if (!other) return null;
  const market = other.endsWith(".TA") ? "Tel Aviv" : symbol.endsWith(".TA") ? "US" : "other share class";
  return `Also listed as ${other} (${market})`;
}

// ── Derivation — dedup, first-sector-wins ───────────────────────────────────────

const SECTOR_ORDER: SectorKey[] = [
  "Tech", "Semis", "Software", "Healthcare",
  "Consumer", "Finance", "Energy", "Industrial",
  "Comms", "Israel",
];

const _sectorMap: Record<string, SectorKey> = {};
const _usSymbols: string[] = [];

for (const sector of SECTOR_ORDER) {
  for (const sym of UNIVERSE[sector] ?? []) {
    if (sym in _sectorMap) continue; // dedup — first sector wins
    _sectorMap[sym] = sector;
    _usSymbols.push(sym);
  }
}
for (const sym of TASE_TICKERS) _sectorMap[sym] = "TASE";
for (const [sector, list] of Object.entries(TASE_SECTORS)) {
  for (const t of list.trim().split(/\s+/)) _sectorMap[`${t}.TA`] = sector as SectorKey;
}

/** All US/NASDAQ-listed symbols (excludes ".TA"). */
export const TICKERS = _usSymbols;

/** Full scan universe — US symbols followed by TASE symbols. */
export const ALL_TICKERS = [...TICKERS, ...TASE_TICKERS] as const;

/** Companies in a full scan, counting a dual-listed one once. */
export const COMPANY_COUNT = ALL_TICKERS.length - Object.keys(SECOND_LISTING).length;

export type Ticker = (typeof ALL_TICKERS)[number];

export const SECTOR_MAP: Record<string, SectorKey> = _sectorMap;

/** Israeli stocks — NASDAQ-listed + TASE. They sit at the tail of ALL_TICKERS,
 *  so a partial scan (e.g. 500) drops them; the scan always unions these in. */
export const ISRAELI_TICKERS: string[] = ALL_TICKERS.filter(
  (s) => _sectorMap[s] === "Israel" || s.endsWith(".TA")
);

export function getSector(symbol: string): SectorKey {
  return SECTOR_MAP[symbol] ?? (symbol.endsWith(".TA") ? "TASE" : "Other");
}

/** Yahoo's sector + industry → ours, for tickers outside the scan universe. */
export function yahooSector(sector?: string, industry = ""): SectorKey | null {
  if (sector === "Technology") {
    if (/semicond/i.test(industry)) return "Semis";
    return /software|information technology/i.test(industry) ? "Software" : "Tech";
  }
  const map: Record<string, SectorKey> = {
    "Financial Services": "Finance", "Real Estate": "Real Estate", Industrials: "Industrial",
    "Basic Materials": "Industrial", Energy: "Energy", Utilities: "Energy",
    "Consumer Cyclical": "Consumer", "Consumer Defensive": "Consumer",
    "Communication Services": "Comms", Healthcare: "Healthcare",
  };
  return map[sector ?? ""] ?? null;
}

export const BUFFETT_QUOTES = [
  { text: "Price is what you pay. Value is what you get.", context: "On value investing" },
  { text: "Be fearful when others are greedy and greedy when others are fearful.", context: "On market timing" },
  { text: "It's far better to buy a wonderful company at a fair price than a fair company at a wonderful price.", context: "On quality" },
  { text: "Our favorite holding period is forever.", context: "On long-term thinking" },
  { text: "The stock market is a device for transferring money from the impatient to the patient.", context: "On patience" },
  { text: "Risk comes from not knowing what you're doing.", context: "On risk management" },
  { text: "In the short run, the market is a voting machine, but in the long run it is a weighing machine.", context: "On market behavior" },
  { text: "Time is the friend of the wonderful company, the enemy of the mediocre.", context: "On holding quality" },
  { text: "Never invest in a business you cannot understand.", context: "On circle of competence" },
  { text: "The most important quality for an investor is temperament, not intellect.", context: "On psychology" },
  { text: "Diversification is protection against ignorance. It makes little sense if you know what you are doing.", context: "On concentration" },
  { text: "I will tell you how to become rich. Close the doors. Be fearful when others are greedy. Be greedy when others are fearful.", context: "On contrarian investing" },
  { text: "Someone's sitting in the shade today because someone planted a tree a long time ago.", context: "On compounding" },
  { text: "Only buy something that you'd be perfectly happy to hold if the market shut down for 10 years.", context: "On conviction" },
  { text: "Rule No.1: Never lose money. Rule No.2: Never forget rule No.1.", context: "On capital preservation" },
  { text: "The difference between successful people and really successful people is that really successful people say no to almost everything.", context: "On focus" },
  { text: "We simply attempt to be fearful when others are greedy and to be greedy only when others are fearful.", context: "On contrarian approach" },
  { text: "Wide diversification is only required when investors do not understand what they are doing.", context: "On knowledge" },
  { text: "The best investment you can make is in yourself.", context: "On self-improvement" },
  { text: "An investor should act as though he had a lifetime decision card with just 20 punches on it.", context: "On selectivity" },
  { text: "It takes 20 years to build a reputation and five minutes to ruin it.", context: "On integrity" },
  { text: "Look at market fluctuations as your friend rather than your enemy; profit from folly rather than participate in it.", context: "On volatility" },
];
