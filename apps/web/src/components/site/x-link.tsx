import { msg, type T } from "@/lib/i18n/translate.ts";
import { CONTACT_EMAIL, GITHUB_URL, X_URL } from "@/lib/slogan";

/** The X glyph: two crossing strokes, drawn here (no brand file). */
function XGlyph() {
  return (
    <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" focusable="false">
      <path d="M3.5 3h3.7l9.3 14h-3.7z" fill="currentColor" />
      <path d="M16 3h-1.9l-4.6 5.3 1 1.5zM4 17h1.9l4.6-5.3-1-1.5z" fill="currentColor" />
    </svg>
  );
}

/** The GitHub mark, monochrome, the same size as the X glyph. */
function GitHubGlyph() {
  return (
    <svg viewBox="0 0 16 16" width="17" height="17" aria-hidden="true" focusable="false">
      <path
        fill="currentColor"
        d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8z"
      />
    </svg>
  );
}

/** A closed envelope, outlined, the same size as the other marks. */
function MailGlyph() {
  return (
    <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" focusable="false">
      <rect
        x="2.5"
        y="4.5"
        width="15"
        height="11"
        rx="2"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
      />
      <path
        d="m3.5 6 6.5 5 6.5-5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
    </svg>
  );
}

const LINKS = {
  x: { href: X_URL, name: msg("Arrha on X"), text: "arrhaapp", Glyph: XGlyph, testid: "x-link" },
  github: {
    href: GITHUB_URL,
    name: msg("Arrha on GitHub"),
    text: "gizdusum/arrha",
    Glyph: GitHubGlyph,
    testid: "github-link",
  },
  mail: {
    href: `mailto:${CONTACT_EMAIL}`,
    name: msg("Email Arrha"),
    text: CONTACT_EMAIL,
    Glyph: MailGlyph,
    testid: "mail-link",
  },
} as const;

/** The outside links that open a new tab; mailto opens the visitor's mail app instead. */
const NEW_TAB = { x: true, github: true, mail: false } as const;

/** One outside link, in a new tab, with its mark and (with `label`) its handle. */
function SocialLink({
  t,
  kind,
  className = "",
  label = false,
}: {
  t: T;
  kind: keyof typeof LINKS;
  className?: string;
  label?: boolean;
}) {
  const { href, name, text, Glyph, testid } = LINKS[kind];
  return (
    <a
      href={href}
      className={`x-link ${className}`.trim()}
      target={NEW_TAB[kind] ? "_blank" : undefined}
      rel={NEW_TAB[kind] ? "noopener noreferrer" : undefined}
      aria-label={t(name)}
      data-testid={testid}
    >
      <Glyph />
      {label ? <span aria-hidden="true">{text}</span> : null}
    </a>
  );
}

/**
 * Arrha on X and on GitHub, side by side: the bar, the footer and the menu sheet. `email` adds
 * the contact address (the footer). Used in server and client components, so `t` is a prop.
 */
export function SocialLinks({
  t,
  className = "",
  itemClassName = "",
  label = false,
  email = false,
}: {
  t: T;
  className?: string;
  itemClassName?: string;
  label?: boolean;
  email?: boolean;
}) {
  return (
    <span className={`social-links ${className}`.trim()}>
      <SocialLink t={t} kind="x" className={itemClassName} label={label} />
      <SocialLink t={t} kind="github" className={itemClassName} label={label} />
      {email ? <SocialLink t={t} kind="mail" className={itemClassName} label={label} /> : null}
    </span>
  );
}
