"use client";

import type { StockRow, ScanWeights } from "@/lib/types";
import { fmtPrice } from "@/lib/formatters";
import { TiltCard, ScoreRing, RingLegend, CompanyLogo, DayChange } from "./primitives";

export interface AiPickData {
  symbol: string;
  headline: string;
  reasoning: string;
  risk: string;
  runnersUp: string[];
}

interface Props {
  pick: AiPickData;
  model?: string;
  rows: StockRow[];
  weights: ScanWeights;
  onOpen: (s: StockRow) => void;
}

const MODEL_NAMES: Record<string, string> = { "claude-haiku-5-5": "Claude Haiku 5.5", mock: "preview" };

/**
 * The AI's recommended stock of the day — Claude's opinion on top of the
 * objective ranking. The ring shows the stock's score breakdown, so the
 * recommendation and the numbers behind it sit side by side.
 */
export function AiPickCard({ pick, model, rows, weights, onOpen }: Props) {
  const stock = rows.find((r) => r.symbol === pick.symbol);
  if (!stock) return null;
  const runners = pick.runnersUp
    .map((s) => rows.find((r) => r.symbol === s))
    .filter((r): r is StockRow => !!r);

  return (
    <TiltCard className="ai-pick depth-2" disabled>
      <div className="ai-pick-ring">
        <ScoreRing stock={stock} weights={weights} size={132} stroke={12} />
        <RingLegend stock={stock} weights={weights} />
      </div>

      <div className="ai-pick-body">
        <p className="ai-pick-kicker">
          <span className="ai-spark" aria-hidden="true">✦</span>
          AI pick of the day
        </p>

        <div className="ai-pick-id">
          <CompanyLogo symbol={stock.symbol} sector={stock.sector} size={34} />
          <div className="ai-pick-id-text">
            <span className="ai-pick-sym num">{stock.symbol}</span>
            <span className="ai-pick-name">{stock.name}</span>
          </div>
          <span className="ai-pick-price num">{fmtPrice(stock.price, stock.symbol, stock.currency)}</span>
          <DayChange value={stock.dayChange} />
        </div>

        <h3 className="ai-pick-headline">{pick.headline}</h3>
        <p className="ai-pick-reason">{pick.reasoning}</p>
        <p className="ai-pick-risk"><b>Main risk:</b> {pick.risk}</p>

        <div className="ai-pick-actions">
          <button type="button" className="run-btn ai-pick-open" onClick={() => onOpen(stock)}>
            Open {stock.symbol}
          </button>
          {runners.length ? (
            <span className="ai-pick-runners">
              Also worth a look:
              {runners.map((r) => (
                <button key={r.symbol} type="button" className="seg-btn ai-pick-runner" onClick={() => onOpen(r)}>
                  {r.symbol}
                </button>
              ))}
            </span>
          ) : null}
        </div>

        <p className="ai-disclaimer">
          {MODEL_NAMES[model ?? ""] ?? "AI"}&rsquo;s opinion based on today&rsquo;s scan data. Refreshes daily. Not investment advice.
        </p>
      </div>
    </TiltCard>
  );
}
