import type { Officer } from "./types";

// Yahoo lists some CEOs under a formal name nobody searches for.
const KNOWN_AS: Record<string, string> = { "Jen-Hsun Huang": "Jensen Huang" };

const HONORIFIC = /^(mr|ms|mrs|miss|dr|prof|sir|advocate)\.?\s+/i;
const CREDENTIAL = /[\s,]+(ph\.?d|c\.?p\.?a|j\.?d|m\.?b\.?a|c\.?f\.?a|f\.?s\.?a|b\.a|m\.d|cera|esq)\.?,?$/i;
const LEGAL_FORM = /[\s,-]+(incorporated|inc|corporation|corp|company|co|limited partnership|public limited company|limited|ltd|plc|llc|lp|l\.p|n\.v|s\.a|ag|se)\.?$/i;

function stripEnd(text: string, pattern: RegExp): string {
  let out = text;
  while (pattern.test(out)) out = out.replace(pattern, "");
  return out.replace(/[\s,&-]+$/, "");
}

function personName(raw: string): string {
  const name = stripEnd(raw.replace(/\s+/g, " ").trim().replace(HONORIFIC, ""), CREDENTIAL);
  return KNOWN_AS[name] ?? name;
}

/** CEO name, label and LinkedIn people search; null when Yahoo has no CEO. */
export function ceoLink(ceo: Officer | null | undefined, company?: string) {
  const name = personName(ceo?.name ?? "");
  if (!name) return null;
  const firm = stripEnd((company ?? "").replace(/\([^)]*\)/g, " ").replace(/\s+/g, " ").trim(), LEGAL_FORM);
  // LinkedIn matches every word, and few profiles carry a middle initial.
  const words = name.split(" ");
  const searchName = /^[A-Z]\.$/.test(words[0]) ? name : words.filter((w) => !/^[A-Z]\.$/.test(w)).join(" ");
  const keywords = encodeURIComponent(`${searchName} ${firm}`.trim());
  return {
    name,
    label: /\b(co-|joint )(ceo|chief executive)/i.test(ceo?.title ?? "") ? "Co-CEO" : "CEO",
    href: `https://www.linkedin.com/search/results/people/?keywords=${keywords}`,
  };
}
