import Link from "next/link";
import { FooterWave } from "@/components/arri/footer-wave";
import { Mark, Wordmark } from "@/components/brand/mark";
import { display } from "@/fonts/display";
import { FOOTER_COLUMNS } from "./links";
import { MotionSwitch } from "./motion-switch";

/**
 * The footer on every page: product, project, support and legal links, then the plain line
 * about what this is. Calm on purpose, so it can sit under the money screens too.
 */
export function SiteFooter() {
  return (
    <footer className={`footer ${display.variable}`}>
      <div className="footer-signoff">
        <p className="footer-statement">
          The money stays where it is.
          <span> Only what was used ever moves.</span>
        </p>
        <div className="footer-horizon" aria-hidden="true">
          {/* The skyline at first light: the night ends here. */}
          <svg className="footer-skyline" viewBox="0 0 1200 90" preserveAspectRatio="none">
            <path d="M0 90V70h70V58h36v12h64V44l12-20 12 20v26h84V40a36 36 0 0 1 72 0v30h70V54h28v16h96V24l9-22 9 22v46h80V60h48v10h116V48a30 30 0 0 1 60 0v22h90V58h36v12h208v20z" />
          </svg>
          <span className="footer-seal">
            <Mark size={22} />
          </span>
        </div>
      </div>
      <div className="footer-inner">
        <div className="footer-brand">
          <Wordmark className="footer-wordmark" />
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
        <MotionSwitch />
        <FooterWave />
      </div>
      <p className="footer-giant" aria-hidden="true">
        Arrha
      </p>
    </footer>
  );
}
