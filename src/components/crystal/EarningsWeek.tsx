"use client";

import { useMemo } from "react";
import type { StockRow } from "@/lib/types";
import { fmtDay } from "@/lib/formatters";
import { CompanyLogo, ScorePill } from "./primitives";

const DAYS = 7;
/** Local calendar date, `add` days from today, as YYYY-MM-DD. */
const isoDay = (add = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + add);
  return d.toLocaleDateString("en-CA");
};

/** Scanned stocks reporting in the next 7 days, by date and then by score. */
export function EarningsWeek({ rows, onSelect }: { rows: StockRow[]; onSelect: (r: StockRow) => void }) {
  const { week, next } = useMemo(() => {
    const today = isoDay(), until = isoDay(DAYS);
    const coming = rows
      .filter((r) => r.nextEarnings && r.nextEarnings >= today)
      .sort((a, b) => a.nextEarnings!.localeCompare(b.nextEarnings!) || (b.score ?? 0) - (a.score ?? 0));
    return { week: coming.filter((r) => r.nextEarnings! <= until), next: coming.find((r) => r.nextEarnings! > until) };
  }, [rows]);

  if (!week.length && !next) return null; // the source gave no dates at all
  return (
    <section className="earn-week" aria-labelledby="earn-week-title">
      <h2 id="earn-week-title" className="earn-week-title">
        Earnings this week <span className="num">{week.length}</span>
      </h2>
      {week.length ? (
        <ul className="earn-week-list" tabIndex={0} aria-label="Companies reporting in the next 7 days">
          {week.map((r) => (
            <li key={r.symbol}>
              <button type="button" className="earn-card" onClick={() => onSelect(r)}>
                <CompanyLogo symbol={r.symbol} sector={r.sector} />
                <span className="earn-card-text">
                  <span className="sym num">{r.symbol}</span>
                  <span className="earn-card-when">
                    {fmtDay(r.nextEarnings!, false)}
                    {r.nextEarningsTime === "before" ? ", before open" : r.nextEarningsTime === "after" ? ", after close" : ""}
                    {r.nextEarningsConfirmed ? "" : " (est.)"}
                  </span>
                </span>
                <ScorePill score={r.score ?? 0} />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {week.length < 3 && next ? (
        <p className="earn-week-note">
          {week.length ? "After that" : "No scanned company reports in the next 7 days. Next up"}: {next.symbol}, {fmtDay(next.nextEarnings!, false)}.
        </p>
      ) : null}
    </section>
  );
}
