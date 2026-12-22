/**
 * Every sentence a person can read exists in Turkish. Reads the source with the TypeScript
 * parser, so a new English sentence without a Turkish one fails here, not in front of a hotel.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { TR, TR_PARTS } from "./tr/index.ts";

const SRC = fileURLToPath(new URL("../../", import.meta.url));

/** Owner and developer pages, English on purpose; error fallbacks that render without a page. */
const ENGLISH_ONLY = [/^app\/design-system\//, /^app\/beta\/usage\//];
/** The same in both languages: names, codes, symbols. */
const NAMES =
  /^(Arrha|Arri|Stellar|USDC|EURC|XLM|EN|TR|GitHub|X|YouTube|Beta|Testnet|Face ID|Fystack|Soroban|Horizon|OpenZeppelin|Hotel Galata|FAQ|SDK|API|QR|Reflector|Circle|Discord|LinkedIn|Istanbul|TypeScript|Rust|Menu|Demo)$/i;
const PROPS = new Set(["aria-label", "title", "placeholder", "alt", "label", "aria-description"]);

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return p.endsWith("i18n/tr") ? [] : files(p);
    return /\.tsx?$/.test(e.name) && !/\.test\.tsx?$|\.d\.ts$/.test(e.name) ? [p] : [];
  });
}

interface Found {
  used: Map<string, string>;
  loose: string[];
}

function scan(): Found {
  const used = new Map<string, string>();
  const loose: string[] = [];
  for (const file of files(SRC)) {
    const name = relative(SRC, file);
    if (ENGLISH_ONLY.some((r) => r.test(name))) continue;
    const source = ts.createSourceFile(
      file,
      readFileSync(file, "utf8"),
      ts.ScriptTarget.Latest,
      true,
    );
    const at = (n: ts.Node) =>
      `${name}:${String(source.getLineAndCharacterOfPosition(n.getStart()).line + 1)}`;
    const readable = (s: string) =>
      /\p{L}{2,}/u.test(s) && !NAMES.test(s.trim().replace(/[.,:]$/, ""));
    const text = (n: ts.Node | undefined): string[] => {
      if (!n) return [];
      if (ts.isStringLiteralLike(n)) return [n.text];
      if (ts.isParenthesizedExpression(n)) return text(n.expression);
      if (ts.isConditionalExpression(n)) return [...text(n.whenTrue), ...text(n.whenFalse)];
      if (ts.isBinaryExpression(n)) {
        const op = n.operatorToken.kind;
        const joins = [
          ts.SyntaxKind.PlusToken,
          ts.SyntaxKind.BarBarToken,
          ts.SyntaxKind.QuestionQuestionToken,
        ].includes(op);
        // `a && "text"` shows the right side; a comparison shows nothing.
        if (op === ts.SyntaxKind.AmpersandAmpersandToken) return text(n.right);
        return joins ? [...text(n.left), ...text(n.right)] : [];
      }
      if (ts.isAsExpression(n) || ts.isSatisfiesExpression(n)) return text(n.expression);
      return [];
    };
    const visit = (n: ts.Node) => {
      if (ts.isCallExpression(n)) {
        const f = n.expression.getText(source);
        if (f === "t" || f === "msg" || f === "en") {
          const said = text(n.arguments[0]);
          said.forEach((s) => used.set(s, at(n)));
          if (n.arguments[0] && ts.isTemplateExpression(n.arguments[0]))
            loose.push(`${at(n)} a template inside ${f}(): use {name} and values`);
        }
        if (f === "rich") text(n.arguments[1]).forEach((s) => used.set(s, at(n)));
      }
      if (ts.isJsxText(n) && readable(n.text)) loose.push(`${at(n)} text "${n.text.trim()}"`);
      if (ts.isJsxExpression(n) && n.expression && !ts.isJsxAttribute(n.parent)) {
        const parts = ts.isTemplateExpression(n.expression)
          ? [n.expression.head.text, ...n.expression.templateSpans.map((s) => s.literal.text)]
          : text(n.expression);
        parts.filter(readable).forEach((s) => loose.push(`${at(n)} text "${s}"`));
      }
      if (ts.isJsxAttribute(n) && PROPS.has(n.name.getText(source)) && n.initializer) {
        const v = ts.isJsxExpression(n.initializer) ? n.initializer.expression : n.initializer;
        const parts =
          v && ts.isTemplateExpression(v)
            ? [v.head.text, ...v.templateSpans.map((s) => s.literal.text)]
            : text(v);
        parts
          .filter(readable)
          .forEach((s) => loose.push(`${at(n)} ${n.name.getText(source)}="${s}"`));
      }
      ts.forEachChild(n, visit);
    };
    visit(source);
  }
  return { used, loose };
}

const { used, loose } = scan();
const holes = (s: string) => [...new Set(s.match(/\{\w+\}|<\/?\w+>/g) ?? [])].sort();

test("no readable text outside t()", () => {
  assert.deepEqual(loose, [], `${String(loose.length)} loose texts`);
});

test("every sentence has a Turkish one", () => {
  const missing = [...used].filter(([s]) => !(s in TR)).map(([s, where]) => `${where} "${s}"`);
  assert.deepEqual(missing, [], `${String(missing.length)} missing`);
});

test("no Turkish entry without its English sentence", () => {
  assert.deepEqual(
    Object.keys(TR).filter((s) => !used.has(s)),
    [],
  );
});

test("values and drawn pieces survive the translation", () => {
  for (const [source, target] of Object.entries(TR)) {
    assert.deepEqual(holes(target), holes(source), source);
    assert.ok(target.trim() !== "", source);
    assert.doesNotMatch(target, /\u2014|##/, source);
  }
});

test("a sentence kept in two parts reads the same in both", () => {
  const seen = new Map<string, string>();
  for (const [part, entries] of Object.entries(TR_PARTS))
    for (const [source, target] of Object.entries(entries)) {
      const before = seen.get(source);
      assert.ok(before === undefined || before === target, `${part}: "${source}"`);
      seen.set(source, target);
    }
});
