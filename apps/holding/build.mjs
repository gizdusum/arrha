// Builds the holding site into dist/: copies src/ and fills in build-time settings.
//   pnpm --filter @arrha/holding build:site
// ARRHA_PRIVACY_CONTACT overrides the privacy contact address (default hello@arrha.app). An
// invalid address stops the build, so the privacy notice never ships a placeholder.
import { cpSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
export const DEFAULT_PRIVACY_CONTACT = "hello@arrha.app";
const EMAIL = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;

export function build(contact = DEFAULT_PRIVACY_CONTACT, outDir = join(here, "dist")) {
  if (typeof contact !== "string" || !EMAIL.test(contact)) {
    throw new Error("ARRHA_PRIVACY_CONTACT must be an email address");
  }
  rmSync(outDir, { recursive: true, force: true });
  cpSync(join(here, "src"), outDir, { recursive: true });
  for (const file of htmlFiles(outDir)) {
    const html = readFileSync(file, "utf8").replaceAll("{{PRIVACY_CONTACT}}", contact);
    if (html.includes("{{")) throw new Error(`Unfilled setting left in ${file}`);
    writeFileSync(file, html);
  }
  return outDir;
}

function htmlFiles(dir) {
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((e) => e.isFile() && e.name.endsWith(".html"))
    .map((e) => join(e.parentPath, e.name));
}

if (fileURLToPath(import.meta.url) === process.argv[1]) {
  try {
    const out = build(process.env.ARRHA_PRIVACY_CONTACT || DEFAULT_PRIVACY_CONTACT);
    process.stdout.write(`Built ${out}\n`);
  } catch (e) {
    process.stderr.write(`${e instanceof Error ? e.message : String(e)}\n`);
    process.exitCode = 1;
  }
}
