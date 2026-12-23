/**
 * The README must show the code of the files in `examples`, which the typecheck compiles. Each README block marked `<!-- example: name -->` must equal the
 * `// #region name` ... `// #endregion name`, and every region must be shown.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const read = (rel: string): string => readFileSync(new URL(rel, import.meta.url), "utf8");
const example = [
  "merchant-quickstart.ts",
  "testnet-setup.ts",
  "hotel-stay.ts",
  "payment-provider.ts",
]
  .map((file) => read(`../examples/${file}`))
  .join("\n");
const readme = read("../README.md");

const normalize = (code: string): string => code.trim().replace(/\r\n/g, "\n");

const regions = new Map(
  [...example.matchAll(/\/\/ #region (\S+)\n([\s\S]*?)\/\/ #endregion \1/g)].map((m) => [
    m[1] ?? "",
    normalize(m[2] ?? ""),
  ]),
);
const blocks = new Map(
  [...readme.matchAll(/<!-- example: (\S+) -->\s*```ts\n([\s\S]*?)```/g)].map((m) => [
    m[1] ?? "",
    normalize(m[2] ?? ""),
  ]),
);

describe("README examples", () => {
  it("has regions and blocks to compare", () => {
    assert.ok(regions.size >= 5, "example regions");
    assert.ok(blocks.size >= 5, "README blocks");
  });

  for (const [name, code] of regions) {
    it(`shows the "${name}" example exactly`, () => {
      assert.equal(blocks.get(name), code, `README block "${name}" differs from the example`);
    });
  }

  it("shows no block that is not in the example", () => {
    assert.deepEqual(
      [...blocks.keys()].filter((name) => !regions.has(name)),
      [],
    );
  });
});
