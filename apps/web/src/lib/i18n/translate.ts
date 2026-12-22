import type { Locale } from "./locale.ts";

/**
 * Translation by whole English sentence: the English text in the code is the key, and the
 * Turkish dictionary (./tr) maps it to Turkish. `{name}` marks a value, `<b>…</b>` a piece that
 * is drawn by the component (`rich`). English needs no dictionary, so a missing Turkish entry
 * shows English, never a key; `coverage.test.ts` fails on a missing or unused one.
 *
 * One English word that needs two Turkish ones carries a note after `##`: `t("Release##verb")`.
 * The note is never shown.
 *
 * Money in values is written the reader's way by itself: `t("Charge {amount}", { amount:
 * formatMoney(a) })` gives "Charge $140" and "140 $ tahsil et".
 */
export type Vars = Readonly<Record<string, string | number>>;
export type Dictionary = Readonly<Record<string, string>>;

export interface T {
  (text: string, vars?: Vars): string;
  readonly locale: Locale;
  /**
   * A sentence that arrives already filled in (an error from the relay, a thrown message):
   * finds the entry it was made from, values included. Unknown text comes back unchanged.
   */
  readonly message: (text: string) => string;
  /** An amount shown on its own: `t.money(formatMoney(a))` is "$1,200.50" or "1.200,50 $". */
  readonly money: (text: string) => string;
  /** A bare number from `formatUsdc`: "1,200.50" or "1.200,50". */
  readonly number: (text: string) => string;
}

/** Marks an English sentence kept in a constant, so the coverage test sees it. Returns it. */
export const msg = <S extends string>(text: S): S => text;

const bare = (text: string): string => text.replace(/##[^#]*$/, "");

export function fill(source: string, vars?: Vars): string {
  const text = bare(source);
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (whole, name: string) =>
    name in vars ? String(vars[name]) : whole,
  );
}

/** "$1,200.50" -> "1.200,50 $" and "15.00 USDC" -> "15,00 USDC", inside any sentence. */
export function localizeMoney(text: string): string {
  return text
    .replace(/\d[\d,]*(?:\.\d+)?(?= (?:test )?(?:USDC|EURC|XLM)\b)/g, localizeNumber)
    .replace(
      /(-?)\$(\d[\d,]*(?:\.\d+)?)/g,
      (_, sign: string, n: string) => `${sign}${localizeNumber(n)}\u00a0$`,
    );
}

/** "1,200.50" -> "1.200,50". */
export const localizeNumber = (text: string): string =>
  text.replace(/\d[\d,]*(?:\.\d+)?/g, (n) => n.replace(/[.,]/g, (c) => (c === "," ? "." : ",")));

interface Pattern {
  re: RegExp;
  names: string[];
  target: string;
}

function patternsOf(dictionary: Dictionary): Pattern[] {
  const out: (Pattern & { fixed: number })[] = [];
  for (const [source, target] of Object.entries(dictionary)) {
    if (!/\{\w+\}/.test(source) || source.includes("</")) continue;
    // A pattern that is mostly holes would match anything.
    const fixed = source.replace(/\{\w+\}/g, "").replace(/[^\p{L}]/gu, "").length;
    if (fixed < 8) continue;
    const names: string[] = [];
    const re = source
      .split(/(\{\w+\})/)
      .map((part) => {
        const hole = /^\{(\w+)\}$/.exec(part);
        if (hole?.[1] === undefined) return part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        names.push(hole[1]);
        return "(.+?)";
      })
      .join("");
    out.push({ re: new RegExp(`^${re}$`, "s"), names, target, fixed });
  }
  // The most specific sentence wins.
  return out.sort((a, b) => b.fixed - a.fixed);
}

export function makeT(locale: Locale, dictionary: Dictionary = {}): T {
  if (locale === "en") return en;
  const has = (s: string) => Object.prototype.hasOwnProperty.call(dictionary, s);
  const own = (vars?: Vars): Vars | undefined =>
    vars &&
    Object.fromEntries(
      Object.entries(vars).map(([k, v]) => [k, typeof v === "string" ? localizeMoney(v) : v]),
    );
  const t = (text: string, vars?: Vars) =>
    fill(has(text) ? (dictionary[text] ?? text) : text, own(vars));
  let patterns: Pattern[] | null = null;
  const one = (text: string): string | null => {
    if (has(text)) return dictionary[text] ?? text;
    patterns ??= patternsOf(dictionary);
    for (const p of patterns) {
      const m = p.re.exec(text);
      if (!m) continue;
      const vars: Record<string, string> = {};
      p.names.forEach((name, i) => {
        // The value can be a sentence of its own ("Not captured: {reason}").
        const value = m[i + 1] ?? "";
        // "({amount} USDC)": the unit stands in the sentence, the value is a bare number.
        const bareAmount = p.target.includes(`{${name}} USDC`) && /^\d[\d,]*(\.\d+)?$/.test(value);
        vars[name] = one(value) ?? (bareAmount ? localizeNumber(value) : localizeMoney(value));
      });
      return fill(p.target, vars);
    }
    // Errors are often written without the full stop the screen adds.
    if (text.endsWith(".")) {
      const open = one(text.slice(0, -1));
      if (open !== null) return `${open}.`;
    }
    return null;
  };
  const message = (text: string): string => {
    const whole = one(text);
    if (whole !== null) return whole;
    // Several sentences joined at run time ("… Nothing moved."): each on its own.
    const parts = text.split(/(?<=[.!?…]) +(?=\S)/);
    if (parts.length < 2) return text;
    const done = parts.map(one);
    return done.every((p) => p === null) ? text : done.map((p, i) => p ?? parts[i] ?? "").join(" ");
  };
  return Object.assign(t, { locale, message, money: localizeMoney, number: localizeNumber });
}

/** English: the text itself. The default of every plain function that writes a sentence. */
export const en: T = Object.assign((text: string, vars?: Vars) => fill(text, vars), {
  locale: "en" as const,
  message: (text: string) => text,
  money: (text: string) => text,
  number: (text: string) => text,
});
