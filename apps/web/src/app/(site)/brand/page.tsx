import type { Metadata } from "next";
import { PageHead } from "@/components/site/page-head";
import { PageFlow } from "@/components/site/page-flow";
import { getT } from "@/lib/i18n/server";
import { msg, type T } from "@/lib/i18n/translate.ts";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return {
    title: t("Brand: Arrha"),
    description: t("The Arrha wordmark, colours, type and how to use them."),
  };
}

const NIGHT = [
  [msg("Background"), "#0a0a0a"],
  [msg("Surface"), "#141414"],
  [msg("Text"), "#f5f5f5"],
  [msg("Muted"), "#a3a3a3"],
  [msg("Arrha yellow"), "#ffc629"],
  [msg("Success"), "#3ddc84"],
  [msg("Danger"), "#ff6b6b"],
] as const;

const DAWN = [
  [msg("Background"), "#fafaf7"],
  [msg("Surface"), "#ffffff"],
  [msg("Text"), "#0a0a0a"],
  [msg("Muted"), "#525252"],
  [msg("Gold ink"), "#6b5000"],
  [msg("Arrha yellow fill"), "#ffc629"],
  [msg("Success ink"), "#126b34"],
] as const;

/** A colour chip as SVG: the fill is an attribute, so no inline style is needed (CSP). */
function Swatch({ t, name, hex }: { t: T; name: string; hex: string }) {
  return (
    <li className="swatch">
      <svg viewBox="0 0 10 4" preserveAspectRatio="none" aria-hidden="true">
        <rect width="10" height="4" fill={hex} />
      </svg>
      <span>{t(name)}</span>
      <code>{hex}</code>
    </li>
  );
}

export default async function BrandPage() {
  const t = await getT();
  return (
    <PageFlow>
      <div className="doc">
        <PageHead
          scene="posing"
          eyebrow={t("Brand")}
          title={t("Yellow on black.")}
          beats={[
            {
              word: t("Arrha."),
              line: t("Roman earnest money: a pledge before the price."),
              arri: "posing",
            },
            { word: t("Night."), line: t("Near black, the default theme."), arri: "stargazing" },
            { word: t("Dawn."), line: t("Black on paper, the day theme."), arri: "greeting" },
          ]}
        >
          {t("Arrha is Roman earnest money: a pledge given before the final price is known.")}
        </PageHead>

        <section className="doc-section" aria-labelledby="mark-title">
          <h2 id="mark-title">{t("Wordmark")}</h2>
          <p className="brand-mark">
            Arrha
            <span className="wordmark-dot" aria-hidden="true">
              .
            </span>
          </p>
          <ul>
            <li>{t("Always written Arrha, with a capital A, followed by a yellow full stop.")}</li>
            <li>
              {t(
                "The dot is the only colour in the wordmark. No gradient, no outline, no effects.",
              )}
            </li>
            <li>{t("Set in the system sans at weight 800, tracking -0.03em.")}</li>
          </ul>
        </section>

        <section className="doc-section" aria-labelledby="colour-title">
          <h2 id="colour-title">{t("Colour")}</h2>
          <h3>{t("Night (default)")}</h3>
          <ul className="swatches">
            {NIGHT.map(([n, h]) => (
              <Swatch key={n} t={t} name={n} hex={h} />
            ))}
          </ul>
          <h3>{t("Dawn")}</h3>
          <ul className="swatches">
            {DAWN.map(([n, h]) => (
              <Swatch key={n} t={t} name={n} hex={h} />
            ))}
          </ul>
          <p>
            {t(
              "One colour marks the thing to act on: the Arrha yellow. A solid yellow fill is a button, with black text on it; yellow on a tint is money that is held. At dawn yellow text turns to a gold ink, and the fill stays yellow. Green means confirmed on chain, red means it did not go through. Everything else is black, white and grey. Every text colour passes WCAG AA in both themes.",
            )}
          </p>
        </section>

        <section className="doc-section" aria-labelledby="type-title">
          <h2 id="type-title">{t("Type")}</h2>
          <p>
            {t(
              "The system sans for words and a monospace face for amounts, addresses and hashes, with tabular figures so changing numbers never jump. No web fonts are loaded from anyone else's servers.",
            )}
          </p>
        </section>

        <section className="doc-section" aria-labelledby="use-title">
          <h2 id="use-title">{t("Using the name")}</h2>
          <ul>
            <li>
              {t(
                'Say "Built on Stellar". Do not use the Stellar logo or suggest that Arrha is made or endorsed by the Stellar Development Foundation.',
              )}
            </li>
            <li>{t("Say testnet and test USDC wherever money appears. Arrha is not audited.")}</li>
            <li>
              {t("Describe holds as reserving and capturing money, never as a way to make money.")}
            </li>
          </ul>
        </section>
      </div>
    </PageFlow>
  );
}
