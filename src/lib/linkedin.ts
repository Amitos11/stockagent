import type { Officer } from "./types";

// Yahoo lists some CEOs under a formal name nobody searches for.
const KNOWN_AS: Record<string, string> = { "Jen-Hsun Huang": "Jensen Huang" };

const HONORIFIC = /^(mr|ms|mrs|miss|dr|prof|sir|h\.e|adv|advocate)\.?\s+/i;
const CREDENTIAL = /[\s,]+(ph\.?d|c\.?p\.?a|j\.?d|m\.?b\.?a|c\.?f\.?a|f\.?s\.?a|b\.a|m\.d|cera|esq)\.?,?$/i;
const LEGAL_FORM = /[\s,-]+(incorporated|inc|corporation|corp|company|co|limited partnership|public limited company|limited|ltd|plc|llc|lp|l\.p|n\.v|s\.a|b\.m|ag|se|and)\.?$/i;

function stripEnd(text: string, pattern: RegExp): string {
  let out = text;
  while (pattern.test(out)) out = out.replace(pattern, "");
  return out.replace(/[\s,&-]+$/, "");
}

function personName(raw: string): string {
  const name = stripEnd(raw.replace(/\s+/g, " ").trim().replace(HONORIFIC, ""), CREDENTIAL);
  return KNOWN_AS[name] ?? name;
}

const INITIAL = /^[A-Z]\.$/;
// Middle words that belong to the surname (Ben David, van Dyke), so they stay.
const PARTICLE = /^(ben|bar|bat|abu|al|el|la|le|de|del|della|der|den|di|da|dos|du|van|von|st\.?|mac)$/i;

/**
 * First and last name. LinkedIn matches every word, and few profiles carry a
 * middle name or "Jr.". Longer names are left alone: which words are the
 * surname is a guess.
 */
function searchName(name: string): string {
  const words = name.replace(/,? (jr\.?|sr\.?|ii|iii|iv)$/i, "").split(" ");
  if (INITIAL.test(words[0])) return words.join(" ");
  const full = words.filter((w) => !INITIAL.test(w));
  return (full.length === 3 && !PARTICLE.test(full[1]) ? [full[0], full[2]] : full).join(" ");
}

/** Company name without a leading "The", years in brackets or legal suffixes. */
function companyName(company?: string): string {
  return stripEnd((company ?? "").replace(/^the /i, "").replace(/\([^)]*\)/g, " ").replace(/\s+/g, " ").trim(), LEGAL_FORM);
}

/** LinkedIn company search; null without a company name. */
export function companyLinkedIn(company?: string): string | null {
  // Bank Leumi's page does not carry the "le-Israel" of its legal name.
  const firm = companyName(company).replace(/ le-Israel$/i, "");
  return firm ? `https://www.linkedin.com/search/results/companies/?keywords=${encodeURIComponent(firm)}` : null;
}

/** CEO name, label and LinkedIn people search; null when Yahoo has no CEO. */
export function ceoLink(ceo: Officer | null | undefined, company?: string) {
  const name = personName(ceo?.name ?? "");
  if (!name) return null;
  const firm = companyName(company);
  const keywords = encodeURIComponent(`${searchName(name)} ${firm}`.trim());
  return {
    name,
    label: /\b(co-|joint )(ceo|chief executive)/i.test(ceo?.title ?? "") ? "Co-CEO" : "CEO",
    href: `https://www.linkedin.com/search/results/people/?keywords=${keywords}`,
  };
}
