// Checks a snapshot from /api/snapshot and appends it to seed/snapshots.json.
// Usage: node scripts/append-snapshot.mjs snapshot.json
import { readFileSync, writeFileSync } from "node:fs";

const FILE = "seed/snapshots.json";
const MIN_DAYS = 4; // one snapshot a week, even if the job is also run by hand

const s = JSON.parse(readFileSync(process.argv[2], "utf-8"));
const list = JSON.parse(readFileSync(FILE, "utf-8"));
const last = list.at(-1);
const stop = (msg, code = 1) => { console.log(msg); process.exit(code); };
const positive = (v) => typeof v === "number" && Number.isFinite(v) && v > 0;

if (!/^\d{4}-\d{2}-\d{2}$/.test(s.date ?? "")) stop(`Not a snapshot: ${JSON.stringify(s).slice(0, 200)}`);
if (last && (Date.parse(s.date) - Date.parse(last.date)) / 864e5 < MIN_DAYS) stop(`Skipped: last snapshot is from ${last.date}.`, 0);
if (s.picks?.length !== 10 || !s.picks.every((p) => p.symbol && positive(p.price) && positive(p.score))) stop("Rejected: needs 10 priced and scored picks.");
if (!positive(s.sp500) || !positive(s.ta125)) stop("Rejected: an index level is missing.");
if ((s.previous?.date ?? null) !== (last?.date ?? null)) stop(`Rejected: the app measured from ${s.previous?.date}, the file ends at ${last?.date}.`);

writeFileSync(FILE, JSON.stringify([...list, s], null, 1) + "\n");
console.log(`Added ${s.date}: ${s.picks.map((p) => p.symbol).join(", ")}`);
