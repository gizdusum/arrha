import { Fragment, type ReactNode } from "react";
import type { T, Vars } from "./translate.ts";

type Tags = Readonly<Record<string, (inner: ReactNode) => ReactNode>>;

/**
 * A translated sentence with drawn pieces: `rich(t, "Then <a>finish the story</a>.", { a: (c) =>
 * <Link href="/x">{c}</Link> })`. The whole sentence is one entry, so Turkish can put the
 * piece where its grammar wants it. Tags do not nest. Values are plain text, never markup.
 */
export function rich(t: T, text: string, tags: Tags, vars?: Vars): ReactNode {
  // Split before the values go in, so a value that looks like a tag stays text.
  const fillIn = (s: string) =>
    vars ? s.replace(/\{(\w+)\}/g, (w, n: string) => (n in vars ? String(vars[n]) : w)) : s;
  const parts = t(text).split(/(<(\w+)>.*?<\/\2>)/s);
  const out: ReactNode[] = [];
  for (let i = 0; i < parts.length; i += 3) {
    out.push(<Fragment key={i}>{fillIn(parts[i] ?? "")}</Fragment>);
    const whole = parts[i + 1];
    const name = parts[i + 2];
    if (whole === undefined || name === undefined) continue;
    const inner = fillIn(whole.slice(name.length + 2, -(name.length + 3)));
    const draw = tags[name];
    out.push(<Fragment key={`${String(i)}-${name}`}>{draw ? draw(inner) : inner}</Fragment>);
  }
  return out;
}
