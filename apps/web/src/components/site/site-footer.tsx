import Link from "next/link";
import { Arri } from "@/components/arri/arri";
import { Mark, Wordmark } from "@/components/brand/mark";
import { display, displayExt } from "@/fonts/display";
import { getT } from "@/lib/i18n/server";
import { SLOGAN, SLOGAN_SUPPORT } from "@/lib/slogan";
import { FOOTER_COLUMNS } from "./links";
import { SocialLinks } from "./x-link";
import { SupportLine } from "./support-line";

/**
 * The footer on every page: the sign-off, then Arri at the far left (where the site companion
 * lands at the end of the page, components/arri/companion.tsx) with the name, the slogan and
 * the marks of X, GitHub and email (no handles), then product, project, support and legal links. The plain facts (testnet, not
 * audited) live on the landing's proof, Safety and Known limits.
 */
export async function SiteFooter() {
  const t = await getT();
  return (
    <footer className={`footer ${display.variable} ${displayExt.variable}`}>
      <div className="footer-signoff">
        <p className="footer-statement">
          {t("The money stays where it is.")}
          <span> {t("Only what was used ever moves.")}</span>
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
          {/* The closing pose: the companion's travel ends here. Decorative. */}
          <div className="footer-arri" data-arri-slot data-testid="footer-arri" aria-hidden="true">
            <Arri mode="waving" size={96} />
          </div>
          <Wordmark className="footer-wordmark" />
          <p className="footer-tag" data-testid="footer-tag">
            {t(SLOGAN)}
          </p>
          <p className="footer-sub">
            <SupportLine text={t(SLOGAN_SUPPORT)} />
          </p>
          <SocialLinks t={t} className="footer-x" email />
        </div>
        <nav className="footer-cols" aria-label={t("Footer")}>
          {FOOTER_COLUMNS.map((col) => (
            <div className="footer-col" key={col.title}>
              <h2 className="footer-title">{t(col.title)}</h2>
              <ul>
                {col.links.map((l) => (
                  <li key={`${col.title}-${l.href}`}>
                    <Link href={l.href}>{t(l.label)}</Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
      </div>
      {t.locale === "tr" && (
        <p className="footer-notice" data-testid="footer-notice">
          {t(
            "A technology demo on a test network, with test money. Not a payment service offered in Türkiye.",
          )}
        </p>
      )}
      <p className="footer-giant" aria-hidden="true">
        Arrha
      </p>
    </footer>
  );
}
