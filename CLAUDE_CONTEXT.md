# StockAgent — session context

A stock screener: scans 591 tickers (491 US, 100 Tel Aviv), scores each on five
pillars, and streams the ranking live. It also runs a personal daily agent that
sends a Hebrew morning brief to the owner's Telegram.

- **Live:** https://stockagent-zudp.onrender.com (Render Starter, **512MB RAM**, auto-deploys `main`)
- **Repo:** https://github.com/Amitos11/stockagent (public: never commit keys or holdings)
- **Stack:** Next.js 15 App Router, TypeScript, Tailwind v4, Python 3 + yfinance as a subprocess
- **Run:** `npm run dev`. Before a push: `npx tsc --noEmit` and `npm run build`

Render start command (installs the Python packages into `src/scripts/_pylibs`):

```
python3 -m pip install yfinance --target=./src/scripts/_pylibs -q --upgrade; npm start -- -p $PORT
```

## Scoring (`src/lib/scoring.ts`)

| Pillar | Default weight | Inputs |
|---|---|---|
| Growth | 25 | EPS and revenue growth |
| Profitability | 25 | Operating margin, ROE |
| Valuation | 20 | Trailing P/E |
| Future outlook | 15 | Next-year estimates, target upside, analyst consensus |
| Market sentiment | 15 | 200-day trend, 1/3-month momentum, distance from the high |

- Each pillar is 0–100. The weighted sum is multiplied by a financial-health factor.
- One missing metric inside a pillar counts as neutral (0.5).
- With no outlook or sentiment data at all, that pillar leaves the denominator.
- Weights live in the browser (`localStorage`). Changing them re-ranks without a new scan.

## API routes (`src/app/api`)

| Route | What it does |
|---|---|
| `GET scan/stream` | Scan over SSE: `start`, `stock` per ticker, `complete` |
| `GET stock/[symbol]` | One stock with news, analysts, estimates and latest quarter |
| `GET candles/[symbol]` | Six months of daily candles |
| `GET earnings?symbols=` | Last-quarter EPS beat/miss, up to 40 symbols |
| `whats-next` | On-demand OpenAI web research for one company (daily cap, 7-day cache) |
| `ai-portfolio` | Monthly AI model portfolio; `POST ?auto=1` builds only if the month has none |
| `daily-brief` | `POST` sends the morning brief, once a day, from 09:00 Israel time |
| `telegram/webhook`, `telegram/setup` | Bot commands for the owner's holdings |

A cached scan sends one `complete` with the ranked rows in `data.valid`. A live
one sends the rows as `stock` events and `complete` carries only `scannedAt` and `weights`.

## Memory: read before touching scans or Python calls

The service was OOM-killed on 2026-12-18. Peak RSS: scan ~190MB, any yfinance
command ~140MB, `candles` ~58MB. So:

- `src/lib/scanManager.ts`: one scan at a time. Requests join the running scan if
  it covers their tickers, otherwise they queue. Raw rows are cached once,
  without weights (2 hours, two scans at most), and scored per request.
- `src/lib/pythonPool.ts`: every Python child waits for room in a shared 250MB budget.
  Start new Python work through `runPython` in `fetcher.ts`, never a bare `spawn`.
- `yf_fetch.py` imports yfinance lazily so light commands stay light.

## Data (`src/scripts/yf_fetch.py`)

- Main source is Yahoo's chart and fundamentals-timeseries endpoints (no crumb).
  Analyst data comes from quoteSummary, cached 24h in `.outlook-cache.json`.
- Yahoo dropped P/E, market cap, EBITDA and total revenue from timeseries in late
  2026. They're computed here from shares, net income and operating revenue.
- **TASE prices leave this script in shekels** (`currency: "ILS"`). Yahoo quotes
  agorot (`ILA`). Code calling Yahoo directly (`holdings.ts`, the webhook) must
  convert shares itself and leave index levels unscaled.
- Some TASE companies report in USD: see `financialCurrency`.

## State

- Shared state sits on `globalThis`, because Next.js can bundle a module once per route.
- Runtime files (`dataPath()`) are wiped on every deploy. Holdings survive in a
  pinned Telegram message; the month's portfolio survives in `seed/ai-portfolio.json`
  (replace it when a new month's portfolio is built).

## UI (`src/app/page.tsx`, `src/components/crystal`)

- `TopNav`, `Hero` + `MarketGlobe`, `ControlsPanel` (weights, search), `MetricCards`, `Tabs`
- `ResultsTable`, `SectorBreakdown`, `Heatmap`, `AiPortfolio`
- `StockDrawer` with `WhatsNext`; `?ticker=NVDA` opens it directly
- `primitives.tsx`: `ScoreRing`, `TableScroll`, chips and badges

The owner likes this dark-glass look. Fix problems inside it; show a mockup
before any visual redesign.

## Environment variables

`OPENAI_API_KEY`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`. Optional:
`OPENAI_MODEL`, `APP_URL`, `DATA_DIR`, `FMP_API_KEY`, `PYTHON_BUDGET_MB`.

OpenAI credit is small: keep caps on every paid call.

## Schedule

`src/lib/scheduler.ts`, started by `src/instrumentation.ts` on Render only, sends the
brief at 09:00 Israel time on weekdays: a failed try repeats every 10 minutes, up to
4 tries, until 12:00. The day is marked as sent only after Telegram accepts the
message, and the date is also written on the pinned holdings message so a redeploy
can't send twice. `.github/workflows/daily-brief.yml` is for manual tests.
