/**
 * Makes a beta code for the deployed app's beta gate (deploy/app/README.md, "Beta access gate").
 *
 *   pnpm beta:code [--label judges]
 *
 * For several labelled codes at once, prefer `node scripts/beta-codes-new.mjs` (it never
 * prints a code). This one prints the code once and the `label:hash` entry to add to
 * ARRHA_BETA_CODES, and appends
 * "label code created-date" to ~/.arrha/beta-codes.txt (outside the repository, mode 0600).
 * The code itself never goes into the repository or the server's env file.
 */
import { appendFileSync, chmodSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { LABEL, newCode, normalizeCode, sha256Hex } from "../src/lib/beta/gate.ts";

function label(argv: readonly string[]): string {
  const i = argv.indexOf("--label");
  if (i === -1) return "code";
  const value = argv[i + 1];
  if (value === undefined || value.startsWith("--")) {
    console.error("Usage: pnpm beta:code [--label <name>]");
    process.exit(2);
  }
  // The gate's label rule (lib/beta/gate.ts LABEL): a-z, 0-9 and hyphens.
  const l = value.trim().toLowerCase();
  if (!LABEL.test(l)) {
    console.error("A label is a-z, 0-9 and hyphens, 1 to 32 characters.");
    process.exit(2);
  }
  return l;
}

const name = label(process.argv.slice(2));
const code = newCode();
const hash = await sha256Hex(normalizeCode(code));

const dir = join(homedir(), ".arrha");
mkdirSync(dir, { recursive: true, mode: 0o700 });
const file = join(dir, "beta-codes.txt");
appendFileSync(file, `${name} ${code} ${new Date().toISOString().slice(0, 10)}\n`, {
  mode: 0o600,
});
chmodSync(file, 0o600);

console.log(`Code (${name}), shown once: ${code}`);
console.log(`Add this entry to ARRHA_BETA_CODES (comma-separated):`);
console.log(`${name}:${hash}`);
console.log(`Saved to ${file} (mode 600). Never commit it.`);
