/**
 * A paragraph holds no block: the browser ends the <p> before it, and React reports a hydration
 * error (docs/sealed-fixes.md, 25 Dec 2026). The guest wallet did it only with a real
 * transaction on screen, which the offline e2e tests never have, so this reads the source.
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const BLOCK = new Set(
  "address article aside blockquote details dialog div dl fieldset figure footer form h1 h2 h3 h4 h5 h6 header hr main menu nav ol p pre section table ul".split(
    " ",
  ),
);

const parse = (name: string, text: string) =>
  ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);

const tagOf = (n: ts.Node): string | null =>
  ts.isJsxElement(n)
    ? n.openingElement.tagName.getText()
    : ts.isJsxSelfClosingElement(n)
      ? n.tagName.getText()
      : null;

/** The outermost elements under a node, through fragments, conditions and `map`. */
function outermost(n: ts.Node, out: ts.Node[] = []): ts.Node[] {
  n.forEachChild((c) => {
    if (ts.isJsxOpeningElement(c) || ts.isJsxClosingElement(c)) return;
    if (tagOf(c) === null) outermost(c, out);
    else out.push(c);
  });
  return out;
}

/** What each component returns. */
function components(files: readonly ts.SourceFile[]): Map<string, ts.Node[]> {
  const roots = new Map<string, ts.Node[]>();
  const visit = (n: ts.Node) => {
    if (ts.isFunctionDeclaration(n) && n.name && /^[A-Z]/.test(n.name.text)) {
      const returned: ts.Node[] = [];
      const find = (x: ts.Node) => {
        if (ts.isFunctionLike(x)) return;
        if (ts.isReturnStatement(x)) outermost(x, returned);
        else x.forEachChild(find);
      };
      n.body?.forEachChild(find);
      roots.set(n.name.text, [...(roots.get(n.name.text) ?? []), ...returned]);
    }
    n.forEachChild(visit);
  };
  files.forEach(visit);
  return roots;
}

function blocksInParagraphs(files: readonly ts.SourceFile[]): string[] {
  const roots = components(files);
  const isBlock = (tag: string, seen: ReadonlySet<string> = new Set()): boolean =>
    BLOCK.has(tag) ||
    (!seen.has(tag) &&
      (roots.get(tag) ?? []).some((r) => isBlock(tagOf(r) ?? "", new Set([...seen, tag]))));
  // A component that puts its children in a <p> is one, for whoever uses it.
  const paragraphs = new Set(["p"]);
  const holdsChildren = (n: ts.Node): boolean =>
    (ts.isJsxExpression(n) && n.expression?.getText() === "children") ||
    n.getChildren().some(holdsChildren);
  const findParagraphs = (n: ts.Node, inside: string | null) => {
    const name = ts.isFunctionDeclaration(n) ? (n.name?.text ?? inside) : inside;
    if (name && ts.isJsxElement(n) && tagOf(n) === "p" && holdsChildren(n)) paragraphs.add(name);
    n.forEachChild((c) => {
      findParagraphs(c, name);
    });
  };
  files.forEach((f) => {
    findParagraphs(f, null);
  });

  const found: string[] = [];
  const within = (n: ts.Node, file: ts.SourceFile) => {
    for (const child of outermost(n)) {
      const tag = tagOf(child) ?? "";
      if (isBlock(tag)) {
        const { line } = file.getLineAndCharacterOfPosition(child.getStart());
        found.push(`${file.fileName}:${String(line + 1)} <${tag}>`);
      } else within(child, file);
    }
  };
  const visit = (n: ts.Node, file: ts.SourceFile) => {
    if (ts.isJsxElement(n) && paragraphs.has(tagOf(n) ?? "")) within(n, file);
    n.forEachChild((c) => {
      visit(c, file);
    });
  };
  files.forEach((f) => {
    visit(f, f);
  });
  return found;
}

test("the check sees a block in a paragraph, also through components", () => {
  const found = blocksInParagraphs([
    parse(
      "a.tsx",
      `function Proof() { return <details />; }
       function Note({ children }) { return <div><p>{children}</p></div>; }
       function Fine() { return <span />; }
       function Page({ on }) {
         return <div><p>{on && <Proof />}</p><p><b><Fine /></b></p><Note><Proof /></Note></div>;
       }`,
    ),
  ]);
  assert.deepEqual(found, ["a.tsx:5 <Proof>", "a.tsx:5 <Proof>"]);
});

test("no paragraph in the app holds a block", () => {
  const src = fileURLToPath(new URL("..", import.meta.url));
  const files = readdirSync(src, { recursive: true, encoding: "utf8" })
    .filter((f) => f.endsWith(".tsx"))
    .map((f) => parse(f, readFileSync(join(src, f), "utf8")));
  assert.ok(files.length > 50, "found the components");
  assert.deepEqual(blocksInParagraphs(files), []);
});
