/** The public site's links: the top bar's menu and the footer use the same lists. */

export interface SiteLink {
  href: string;
  label: string;
}

/** Pages a first-time reader looks for, in the bar (desktop) and the menu sheet (phone). */
export const PRIMARY_LINKS: readonly SiteLink[] = [
  { href: "/how-it-works", label: "How it works" },
  { href: "/use-cases", label: "Use cases" },
  { href: "/safety", label: "Safety" },
  { href: "/ledger", label: "Ledger" },
  { href: "/developers", label: "Developers" },
];

export const FOOTER_COLUMNS: readonly { title: string; links: readonly SiteLink[] }[] = [
  {
    title: "Product",
    links: [
      { href: "/merchant", label: "Merchant console" },
      { href: "/wallet", label: "Guest wallet" },
      { href: "/beta", label: "Beta access" },
    ],
  },
  {
    title: "Project",
    links: [
      { href: "/how-it-works", label: "How it works" },
      { href: "/use-cases", label: "Use cases" },
      { href: "/safety", label: "Safety" },
      { href: "/ledger", label: "Ledger" },
      { href: "/developers", label: "Developers" },
      { href: "/brand", label: "Brand" },
      { href: "/roadmap", label: "Roadmap" },
    ],
  },
  {
    title: "Support",
    links: [
      { href: "/faq", label: "Straight answers" },
      { href: "/safety#limits", label: "Known limits" },
      { href: "/beta", label: "Beta code help" },
    ],
  },
  {
    title: "Legal",
    links: [
      { href: "/privacy", label: "Privacy" },
      { href: "/terms", label: "Terms" },
    ],
  },
];
