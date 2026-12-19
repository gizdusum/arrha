import Link from "next/link";
import { FOOTER_COLUMNS } from "./links";

/**
 * The footer on every page: product, project, support and legal links, then the plain line
 * about what this is. Calm on purpose, so it can sit under the money screens too.
 */
export function SiteFooter() {
  return (
    <footer className="footer">
      <div className="footer-inner">
        <div className="footer-brand">
          <Link href="/" className="wordmark footer-wordmark">
            Arrha
            <span className="wordmark-dot" aria-hidden="true">
              .
            </span>
          </Link>
          <p className="footer-tag">Authorize now, capture later, in USDC.</p>
        </div>
        <nav className="footer-cols" aria-label="Footer">
          {FOOTER_COLUMNS.map((col) => (
            <div className="footer-col" key={col.title}>
              <h2 className="footer-title">{col.title}</h2>
              <ul>
                {col.links.map((l) => (
                  <li key={`${col.title}-${l.href}`}>
                    <Link href={l.href}>{l.label}</Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
      </div>
      <div className="footer-base">
        <span data-testid="footer-line">Testnet prototype. Built on Stellar. Not audited.</span>
        <span>Test USDC only. No real funds.</span>
        <span>Made in Istanbul, Türkiye.</span>
      </div>
    </footer>
  );
}
