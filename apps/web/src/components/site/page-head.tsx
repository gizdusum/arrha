import type { ReactNode } from "react";

/** The head of a public page: eyebrow, title and one lede. */
export function PageHead({
  eyebrow,
  title,
  children,
}: {
  eyebrow: string;
  title: string;
  children?: ReactNode;
}) {
  return (
    <header className="doc-head">
      <p className="land-eyebrow">{eyebrow}</p>
      <h1>{title}</h1>
      {children && <p className="doc-lede">{children}</p>}
    </header>
  );
}
