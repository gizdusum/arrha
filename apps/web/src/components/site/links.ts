import { msg } from "@/lib/i18n/translate.ts";

/** The public site's links: the top bar's menu and the footer use the same lists. */

export interface SiteLink {
  href: string;
  label: string;
}

/** Pages a first-time reader looks for, in the bar (desktop) and the menu sheet (phone). */
export const PRIMARY_LINKS: readonly SiteLink[] = [
  { href: "/how-it-works", label: msg("How it works") },
  { href: "/use-cases", label: msg("Use cases") },
  { href: "/safety", label: msg("Safety") },
  { href: "/ledger", label: msg("Ledger") },
  { href: "/developers", label: msg("Developers") },
];

export const FOOTER_COLUMNS: readonly { title: string; links: readonly SiteLink[] }[] = [
  {
    title: msg("Product"),
    links: [
      { href: "/merchant", label: msg("Merchant console") },
      { href: "/wallet", label: msg("Guest wallet") },
      { href: "/beta", label: msg("Beta access") },
    ],
  },
  {
    title: msg("Project"),
    links: [
      { href: "/how-it-works", label: msg("How it works") },
      { href: "/use-cases", label: msg("Use cases") },
      { href: "/safety", label: msg("Safety") },
      { href: "/ledger", label: msg("Ledger") },
      { href: "/developers", label: msg("Developers") },
      { href: "/brand", label: msg("Brand") },
      { href: "/roadmap", label: msg("Roadmap") },
    ],
  },
  {
    title: msg("Support"),
    links: [
      { href: "/faq", label: msg("Straight answers") },
      { href: "/safety#limits", label: msg("Known limits") },
      { href: "/beta", label: msg("Beta code help") },
    ],
  },
  {
    title: msg("Legal"),
    links: [
      { href: "/privacy", label: msg("Privacy") },
      { href: "/terms", label: msg("Terms") },
    ],
  },
];
