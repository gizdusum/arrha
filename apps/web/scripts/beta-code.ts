/**
 * Makes a beta code for the deployed app's beta gate (deploy/app/README.md, "Beta access gate").
 *
 *   pnpm beta:code [--label judges]
 *
 * Prints the code once and the hash to add to ARRHA_BETA_CODES, and appends
 * "label, code, created date" to ~/.arrha/beta-codes.txt (outside the repository, mode 0600).
 * The code itself never goes into the repository or the server's env file.
 */
import { appendFileSync, chmodSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { newCode, normalizeCode, sha256Hex } from "../src/lib/beta/gate.ts";

function label(argv: readonly string[]): string {
  const i = argv.indexOf("--label");
  if (i === -1) return "unlabelled";
  const value = argv[i + 1];
  if (value === undefined || value.startsWith("--")) {
    console.error("Usage: pnpm beta:code [--label <name>]");
    process.exit(2);
  }
  // One line of the file, one field: no commas or line breaks.
  return (
    value
      .replace(/[,\s]+/g, " ")
      .trim()
      .slice(0, 60) || "unlabelled"
  );
}

const name = label(process.argv.slice(2));
const code = newCode();
const hash = await sha256Hex(normalizeCode(code));

const dir = join(homedir(), ".arrha");
mkdirSync(dir, { recursive: true, mode: 0o700 });
const file = join(dir, "beta-codes.txt");
appendFileSync(file, `${name}, ${code}, ${new Date().toISOString().slice(0, 10)}\n`, {
  mode: 0o600,
});
chmodSync(file, 0o600);

console.log(`Code (${name}), shown once: ${code}`);
console.log(`Add this hash to ARRHA_BETA_CODES (comma-separated):`);
console.log(hash);
console.log(`Saved to ${file} (mode 600). Never commit it.`);
