/** The published build must load in plain Node, without type stripping. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { after, it } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { z } from "zod";
import * as source from "../src/index.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
mkdirSync(join(root, "dist"), { recursive: true });
// Inside the package, so the build finds its dependencies; not dist/esm, which others may use.
const out = mkdtempSync(join(root, "dist", "test-"));
after(() => rmSync(out, { recursive: true, force: true }));

it("builds to JavaScript with the same exports as the sources", () => {
  const tsc = join(dirname(createRequire(import.meta.url).resolve("typescript")), "tsc.js");
  execFileSync(process.execPath, [tsc, "-p", "tsconfig.build.json", "--outDir", out], {
    cwd: root,
  });
  const url = pathToFileURL(join(out, "index.js")).href;
  const names = execFileSync(
    process.execPath,
    [
      "--no-experimental-strip-types",
      "--input-type=module",
      "--eval",
      `console.log(JSON.stringify(Object.keys(await import(${JSON.stringify(url)}))))`,
    ],
    { encoding: "utf8" },
  );
  assert.deepEqual(JSON.parse(names), Object.keys(source));

  // `pnpm pack` swaps `exports` for these; inside the workspace the sources stay the entry.
  const pkg = z
    .object({
      exports: z.record(z.string(), z.string()),
      publishConfig: z.object({
        exports: z.record(z.string(), z.object({ types: z.string(), default: z.string() })),
      }),
    })
    .parse(JSON.parse(readFileSync(join(root, "package.json"), "utf8")));
  assert.deepEqual(Object.keys(pkg.publishConfig.exports), Object.keys(pkg.exports));
  for (const [name, src] of Object.entries(pkg.exports)) {
    const built = pkg.publishConfig.exports[name];
    assert.equal(built?.default, src.replace("./src/", "./dist/esm/").replace(".ts", ".js"));
    assert.equal(built.types, built.default.replace(".js", ".d.ts"));
    readFileSync(join(out, built.default.replace("./dist/esm/", "")));
  }
});
