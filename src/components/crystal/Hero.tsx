"use client";

import type { StockRow, ScanWeights } from "@/lib/types";
import { fmtPrice } from "@/lib/formatters";
import { ScoreRing, RingLegend, CompanyLogo } from "./primitives";

interface Props {
  top: StockRow | null;
  weights: ScanWeights;
  scanning: boolean;
  stockCount: number;
  onOpen: (s: StockRow) => void;
}

/**
 * Opens with the product's own output: the current #1 stock and the anatomy
 * of its score. The big ring is the same ring every row in the table uses,
 * so the hero doubles as the legend for reading the rest of the page.
 */
export function Hero({ top, weights, scanning, stockCount, onOpen }: Props) {
  const count = stockCount > 0 ? stockCount.toLocaleString("en-US") : "about 590";
  return (
    <section className="hero">
      <div className="hero-copy">
        <h1 className="hero-title">Find quality stocks. Spot the risk first.</h1>
        <p className="hero-sub">
          StockAgent scores {count} US and Israeli stocks on five things: growth, profitability,
          valuation, analysts&rsquo; outlook and market sentiment. You decide how much each one counts.
          The ring around every score shows what it&rsquo;s made of.
        </p>
      </div>

      <div className="anatomy" aria-live="polite">
        {top ? (
          <>
            <div className="anatomy-head">
              <span className="anatomy-caption">Top ranked right now</span>
              <button type="button" className="anatomy-open" onClick={() => onOpen(top)}>
                Open {top.symbol.replace(/\.TA$/, "")}
              </button>
            </div>
            <div className="anatomy-body">
              <ScoreRing stock={top} weights={weights} size={148} stroke={14} className="anatomy-ring" />
              <div className="anatomy-detail">
                <div className="anatomy-id">
                  <CompanyLogo symbol={top.symbol} sector={top.sector} size={28} />
                  <div>
                    <div className="anatomy-sym">{top.symbol.replace(/\.TA$/, "")}</div>
                    <div className="anatomy-name">{top.name}</div>
                  </div>
                  <span className="anatomy-price num">{fmtPrice(top.price, top.symbol, top.currency)}</span>
                </div>
                <RingLegend stock={top} weights={weights} />
              </div>
            </div>
          </>
        ) : (
          <div className="anatomy-empty">
            <span className={`anatomy-ring-skel${scanning ? " busy" : ""}`} aria-hidden="true" />
            <p>{scanning ? "Ranking stocks…" : "Run a scan to see today's top-ranked stock."}</p>
          </div>
        )}
      </div>
    </section>
  );
}
