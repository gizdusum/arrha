#!/usr/bin/env node
/**
 * Prints beta usage per code label (apps/web/src/lib/beta/usage.ts) as a table. Plain Node,
 * no dependencies, read only.
 *
 *   node apps/web/scripts/beta-usage.mjs [file]       # default: $ARRHA_BETA_USAGE_FILE,
 *                                                     # else /srv/arrha/app-data/beta-usage.json
 *   node apps/web/scripts/beta-usage.mjs -            # the file's JSON on stdin
 *   node apps/web/scripts/beta-usage.mjs --json file  # the same rows as JSON
 *
 * From your own machine, over ssh (the file is readable only by the arrha user):
 *
 *   ssh <server> 'sudo cat /srv/arrha/app-data/beta-usage.json' | node apps/web/scripts/beta-usage.mjs -
 */
import { readFileSync } from "node:fs";

const COLUMNS = [
  ["unlocks", "unlocks"],
  ["handoffs", "phone hand-offs"],
  ["desks", "desks"],
  ["requests", "requests"],
  ["wallets", "guest wallets"],
  ["approvals", "approved"],
  ["captures", "captures"],
  ["releases", "releases"],
];

const args = process.argv.slice(2);
const asJson = args.includes("--json");
const source =
  args.find((a) => a !== "--json") ??
  process.env.ARRHA_BETA_USAGE_FILE ??
  "/srv/arrha/app-data/beta-usage.json";

let text;
try {
  text = source === "-" ? readFileSync(0, "utf8") : readFileSync(source, "utf8");
} catch (e) {
  if (e.code === "ENOENT") {
    console.log(
      `No usage yet (${source} does not exist: nobody has unlocked since it was set up).`,
    );
    process.exit(0);
  }
  console.error(`beta-usage: cannot read ${source}: ${e.message}`);
  process.exit(1);
}

let data;
try {
  data = JSON.parse(text);
} catch {
  console.error("beta-usage: not JSON");
  process.exit(1);
}
if (data?.version !== 1 || typeof data.labels !== "object" || data.labels === null) {
  console.error("beta-usage: not a beta usage file (version 1)");
  process.exit(1);
}

const when = (iso) => (typeof iso === "string" ? iso.slice(0, 16).replace("T", " ") : "never");
const rows = Object.entries(data.labels)
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([label, l]) => ({
    label,
    firstUnlock: l.firstUnlock ?? null,
    lastSeen: l.lastSeen ?? null,
    ...Object.fromEntries(COLUMNS.map(([k]) => [k, Number(l.counts?.[k] ?? 0)])),
  }));

if (asJson) {
  console.log(JSON.stringify(rows, null, 2));
  process.exit(0);
}
if (rows.length === 0) {
  console.log("No usage yet.");
  process.exit(0);
}

const header = ["label", "first unlock (UTC)", "last seen (UTC)", ...COLUMNS.map(([, h]) => h)];
const table = rows.map((r) => [
  r.label,
  when(r.firstUnlock),
  when(r.lastSeen),
  ...COLUMNS.map(([k]) => String(r[k])),
]);
const widths = header.map((h, i) => Math.max(h.length, ...table.map((row) => row[i].length)));
const line = (cells) =>
  cells.map((c, i) => (i < 3 ? c.padEnd(widths[i]) : c.padStart(widths[i]))).join("  ");
console.log(line(header));
console.log(widths.map((w) => "-".repeat(w)).join("  "));
for (const row of table) console.log(line(row));
const used = rows.filter((r) => r.approvals > 0 || r.captures > 0 || r.requests > 0).length;
console.log("");
console.log(
  `${String(used)} of ${String(rows.length)} labels went past the door (a request, approval or capture).`,
);
