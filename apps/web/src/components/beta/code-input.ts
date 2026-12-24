/**
 * The beta code field's tidying, kept pure for tests. Codes look like `ARRHA-K7M2QX`. The field
 * takes whatever is typed or pasted (lower case, spaces, a missing hyphen, the bare 6
 * characters) and shows it in the code's own form; the server normalizes again
 * (`normalizeCode` in lib/beta/gate.ts) and decides.
 */
import { CODE_LENGTH, CODE_PREFIX } from "../../lib/beta/gate.ts";
import { en, type T } from "../../lib/i18n/translate.ts";

const PREFIX = CODE_PREFIX.slice(0, -1); // "ARRHA"
const MAX = CODE_PREFIX.length + CODE_LENGTH;

/** One character of the fixed prefix was deleted from `prev`, and nothing else changed. */
function prefixNibbled(raw: string, prev: string): boolean {
  if (!prev.startsWith(CODE_PREFIX)) return false;
  const rest = prev.slice(CODE_PREFIX.length);
  return Array.from(
    CODE_PREFIX,
    (_, i) => CODE_PREFIX.slice(0, i) + CODE_PREFIX.slice(i + 1) + rest,
  ).includes(raw);
}

/**
 * As typed: upper case, only letters, digits and the hyphen, the prefix's hyphen put in.
 *
 * `prev` is what the field showed. Once it shows "ARRHA-", deleting one character at a time stops
 * there: a half-eaten "ARRH" in front of a correct code made it a wrong one (iPhone test, 24 Dec).
 * Selecting all and deleting still empties the field.
 */
export function tidyCode(raw: string, prev = ""): string {
  if (prefixNibbled(raw, prev)) return prev;
  // A pasted line such as "Your code: arrha-k7m2qx." gives just the code.
  const inside = new RegExp(
    `${PREFIX}[\\s-]*([A-Z0-9]{${String(CODE_LENGTH)}})(?![A-Z0-9])`,
    "i",
  ).exec(raw);
  if (inside) return `${CODE_PREFIX}${(inside[1] ?? "").toUpperCase()}`;
  let v = raw.toUpperCase().replace(/[^A-Z0-9-]/g, "");
  // The whole code typed after a prefix that is already there: the prefix counts once.
  if (v.startsWith(CODE_PREFIX + CODE_PREFIX)) v = v.slice(CODE_PREFIX.length);
  if (v.startsWith(PREFIX)) v = `${CODE_PREFIX}${v.slice(PREFIX.length).replace(/-/g, "")}`;
  // A bare "ARRHA" stays bare until more is typed, so deleting back over the hyphen works.
  if (v === CODE_PREFIX && !/ARRHA-\s*$/i.test(raw.trim())) v = PREFIX;
  return v.slice(0, MAX);
}

/** On submit: the 6 characters alone get the prefix. */
export function completeCode(value: string): string {
  const v = tidyCode(value);
  return new RegExp(`^[A-Z0-9]{${String(CODE_LENGTH)}}$`).test(v) ? `${CODE_PREFIX}${v}` : v;
}

/** Why this cannot be a code, before asking the server; null when it has the right shape. */
export function codeProblem(value: string, t: T = en): string | null {
  const v = completeCode(value);
  if (v === "") return t("Enter your beta code.");
  if (!new RegExp(`^${CODE_PREFIX}[A-Z0-9]{${String(CODE_LENGTH)}}$`).test(v))
    return t("Codes look like {prefix}XXXXXX: {prefix} and then {n} letters or digits.", {
      prefix: CODE_PREFIX,
      n: CODE_LENGTH,
    });
  return null;
}
