import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "StockAgent API", description: "Get any stock's StockAgent score as JSON." };

const EXAMPLE = `{
  "symbol": "NVDA",
  "name": "NVIDIA Corporation",
  "score": 76.4,
  "pillars": {
    "growth": 84.1,
    "profitability": 100,
    "valuation": 74.5,
    "outlook": 94.2,
    "sentiment": 9.3
  },
  "neutralPillars": [],
  "price": 139.97,
  "currency": "USD",
  "peRatio": 15.1,
  "revenueGrowth": 0.2041,
  "operatingMargin": 0.6623,
  "nextEarnings": "2027-02-24",
  "nextEarningsConfirmed": false,
  "asOf": "2026-12-22T11:30:00.000Z"
}`;

const FIELDS: [string, string][] = [
  ["score", "0 to 100, with the default weights. null when there is too little data to score, as with funds."],
  ["pillars", "The five ratings behind the score, each 0 to 100. High debt can lower the score below their weighted average."],
  ["neutralPillars", "Pillars with no data, counted as a neutral 50. Common for Tel Aviv stocks without analyst coverage."],
  ["price, currency", "Tel Aviv prices are in shekels (ILS), not agorot."],
  ["peRatio", "Trailing P/E without one-off gains. null when the company has no profit."],
  ["revenueGrowth, operatingMargin", "Fractions: 0.2 means 20%."],
  ["nextEarnings", "Date of the next report, or null. nextEarningsConfirmed is false while the date is an estimate."],
  ["asOf", "When the data was fetched, in UTC. Results are reused for up to 30 minutes."],
];

const ERRORS: [string, string][] = [
  ["404", "unknown_symbol: no such symbol on Yahoo Finance."],
  ["429", "rate_limited: wait the number of seconds in the Retry-After header."],
  ["502", "upstream: Yahoo Finance didn't answer. Try again later."],
];

export default function ApiDocs() {
  return (
    <main className="api-docs">
      <p><Link className="text-btn" href="/">Back to StockAgent</Link></p>
      <h1>StockAgent API</h1>
      <p>Get any stock&apos;s score as JSON. It&apos;s free and needs no key.</p>

      <h2>Request</h2>
      <pre><code>GET https://stockagent-zudp.onrender.com/api/score/NVDA</code></pre>
      <p>Use the US ticker, or add .TA for Tel Aviv: <a className="text-btn" href="/api/score/RATI.TA">/api/score/RATI.TA</a>.
        A stock that isn&apos;t cached takes a few seconds.</p>

      <h2>Response</h2>
      <pre><code>{EXAMPLE}</code></pre>
      <dl>{FIELDS.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>

      <h2>Errors</h2>
      <p>Errors are JSON too, with <code>error</code> and <code>errorCode</code>.</p>
      <dl>{ERRORS.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>

      <h2>Limits</h2>
      <p>60 requests a minute for each client, and 30 uncached stocks a minute for everyone together.</p>

      <p className="track-legal">Source: Yahoo Finance via yfinance. Scores are quantitative estimates, not investment advice.</p>
    </main>
  );
}
