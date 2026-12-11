import type { ScanWeights } from "./types";

/**
 * The five scoring pillars — one source of truth for their names, colours and
 * order. The colours are the only saturated colours in the UI: they carry
 * meaning (which part of the score is which) wherever they appear — the
 * weight dials, the score ring and the drawer.
 */
export const PILLARS = [
  { key: "growth",        label: "Growth",           color: "#3ccfc0", hint: "Revenue and earnings growth" },
  { key: "profitability", label: "Profitability",    color: "#9d8cf2", hint: "Operating margin and return on equity" },
  { key: "valuation",     label: "Valuation",        color: "#e8b54a", hint: "Price compared to earnings" },
  { key: "outlook",       label: "Future outlook",   color: "#e77aa8", hint: "Analysts' growth estimates and price target" },
  { key: "sentiment",     label: "Market sentiment", color: "#5ea8ee", hint: "Price trend and momentum right now" },
] as const satisfies readonly { key: keyof ScanWeights; label: string; color: string; hint: string }[];

export type PillarKey = (typeof PILLARS)[number]["key"];

/** Ready-made weightings, so most people never need to touch the dials. */
export const PRESETS: { id: string; label: string; weights: ScanWeights }[] = [
  { id: "balanced", label: "Balanced",      weights: { growth: 25, profitability: 25, valuation: 20, outlook: 15, sentiment: 15 } },
  { id: "value",    label: "Value",         weights: { growth: 15, profitability: 30, valuation: 40, outlook: 10, sentiment: 5 } },
  { id: "growth",   label: "Growth",        weights: { growth: 40, profitability: 15, valuation: 10, outlook: 25, sentiment: 10 } },
  { id: "momentum", label: "Momentum",      weights: { growth: 20, profitability: 15, valuation: 10, outlook: 20, sentiment: 35 } },
];

export function matchPreset(w: ScanWeights): string | null {
  const hit = PRESETS.find((p) => PILLARS.every(({ key }) => p.weights[key] === w[key]));
  return hit ? hit.id : null;
}
