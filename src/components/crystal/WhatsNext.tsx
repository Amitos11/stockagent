"use client";

import { useEffect, useState } from "react";

interface Item { text: string; url?: string; title?: string; when?: string }
interface Analysis {
  summary: string;
  companySaid: Item[];
  upcoming: Item[];
  tailwinds: Item[];
  headwinds: Item[];
}
interface State {
  enabled: boolean;
  remaining: number;
  analysis?: Analysis;
  createdAt?: number;
}

const ERRORS: Record<string, string> = {
  daily_limit: "Today's analyses are used up. More tomorrow.",
  no_credit: "The OpenAI credit ran out. Top it up at platform.openai.com → Billing.",
  bad_key: "The OpenAI key on Render isn't valid. Check OPENAI_API_KEY.",
  rate_limited: "OpenAI is busy right now. Try again in a minute.",
};

const SECTIONS: { key: keyof Omit<Analysis, "summary">; icon: string; label: string; tone: string }[] = [
  { key: "companySaid", icon: "💬", label: "מה החברה אומרת", tone: "#c7d2fe" },
  { key: "upcoming",    icon: "📅", label: "בקרוב",            tone: "#67e8f9" },
  { key: "tailwinds",   icon: "↗",  label: "רוח גבית",          tone: "#34d399" },
  { key: "headwinds",   icon: "⚠",  label: "סיכונים",           tone: "#fbbf24" },
];

function age(ts?: number) {
  if (!ts) return "";
  const days = Math.floor((Date.now() - ts) / 86_400_000);
  return days <= 0 ? "updated today" : days === 1 ? "updated yesterday" : `updated ${days} days ago`;
}

/**
 * On-demand forward-looking research for one stock. Nothing runs until the
 * button is pressed; a finished analysis is kept for 7 days and shown for
 * free after that.
 */
export function WhatsNext({ symbol }: { symbol: string }) {
  const [state, setState] = useState<State | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    setState(null);
    setError("");
    fetch(`/api/whats-next?symbol=${encodeURIComponent(symbol)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (!cancelled && d) setState(d as State); })
      .catch(() => { /* section stays hidden */ });
    return () => { cancelled = true; };
  }, [symbol]);

  if (!state?.enabled) return null;

  const run = async () => {
    setLoading(true);
    setError("");
    try {
      const r = await fetch(`/api/whats-next?symbol=${encodeURIComponent(symbol)}`, { method: "POST" });
      const d = await r.json();
      if (!r.ok || d.error) {
        setError(ERRORS[d.error] ?? "The research didn't finish. Try again later.");
        setState((s) => (s ? { ...s, remaining: d.remaining ?? s.remaining } : s));
      } else {
        setState({ enabled: true, remaining: d.remaining, analysis: d.analysis, createdAt: d.createdAt });
      }
    } catch {
      setError("The research didn't finish. Try again later.");
    } finally {
      setLoading(false);
    }
  };

  const a = state.analysis;

  return (
    <section className="drawer-sec">
      <h3 className="drawer-sec-title">What&rsquo;s next</h3>

      {!a ? (
        <div className="wn-card">
          <p className="wn-intro">
            AI searches the web for what the company has announced, upcoming events, and sector news that could
            help or hurt it in the coming months, with a link to every source.
          </p>
          <button type="button" className="run-btn wn-btn" onClick={run} disabled={loading || state.remaining <= 0}>
            {loading ? (
              <><span className="live-dot" aria-hidden="true" /> Researching… (up to a minute)</>
            ) : (
              <>🔮 Research what&rsquo;s next</>
            )}
          </button>
          <p className="ai-disclaimer">
            {state.remaining > 0
              ? `${state.remaining} of 5 left today · about 7¢ each · saved for 7 days`
              : "Today's analyses are used up. More tomorrow."}
          </p>
          {error ? <p className="analyze-error" role="alert">{error}</p> : null}
        </div>
      ) : (
        <div className="wn-card" dir="rtl" lang="he">
          <p className="wn-summary">{a.summary}</p>
          {SECTIONS.map((s) =>
            a[s.key].length ? (
              <div key={s.key} className="wn-group">
                <p className="wn-group-title" style={{ color: s.tone }}>
                  <span aria-hidden="true">{s.icon}</span> {s.label}
                </p>
                <ul className="wn-list">
                  {a[s.key].map((it, i) => (
                    <li key={i}>
                      {it.when ? <b className="wn-when">{it.when}: </b> : null}
                      {it.text}
                      {it.url ? (
                        <a className="wn-src" href={it.url} target="_blank" rel="noopener noreferrer" dir="ltr">
                          {it.title ? it.title.slice(0, 60) : "source"} ↗
                        </a>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null,
          )}
          <p className="ai-disclaimer" dir="ltr">
            AI summary of public web sources, {age(state.createdAt)}. It can be wrong; check the sources. Not investment advice.
          </p>
        </div>
      )}
    </section>
  );
}
