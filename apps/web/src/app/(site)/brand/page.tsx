import type { Metadata } from "next";
import { PageHead } from "@/components/site/page-head";
import { PageFlow } from "@/components/site/page-flow";

export const metadata: Metadata = {
  title: "Brand: Arrha",
  description: "The Arrha wordmark, colours, type and how to use them.",
};

const NIGHT = [
  ["Background", "#050b12"],
  ["Surface", "#0b1621"],
  ["Text", "#e6edf2"],
  ["Muted", "#93a3b3"],
  ["Amber", "#f2a541"],
  ["Sea-glass", "#4fb3a9"],
] as const;

const DAWN = [
  ["Background", "#e7eff1"],
  ["Surface", "#f5f9fa"],
  ["Text", "#122b37"],
  ["Muted", "#425e6a"],
  ["Amber ink", "#804600"],
  ["Amber fill", "#f2a541"],
  ["Sea-glass ink", "#1c625c"],
] as const;

/** A colour chip as SVG: the fill is an attribute, so no inline style is needed (CSP). */
function Swatch({ name, hex }: { name: string; hex: string }) {
  return (
    <li className="swatch">
      <svg viewBox="0 0 10 4" preserveAspectRatio="none" aria-hidden="true">
        <rect width="10" height="4" fill={hex} />
      </svg>
      <span>{name}</span>
      <code>{hex}</code>
    </li>
  );
}

export default function BrandPage() {
  return (
    <PageFlow>
      <div className="doc">
        <PageHead
          scene="posing"
          eyebrow="Brand"
          title="Bosphorus night, and first light."
          beats={[
            {
              word: "Arrha.",
              line: "Roman earnest money: a pledge before the price.",
              arri: "posing",
            },
            { word: "Night.", line: "Bosphorus night, the default theme.", arri: "stargazing" },
            { word: "Dawn.", line: "First light, the day theme.", arri: "greeting" },
          ]}
        >
          Arrha is Roman earnest money: a pledge given before the final price is known.
        </PageHead>

        <section className="doc-section" aria-labelledby="mark-title">
          <h2 id="mark-title">Wordmark</h2>
          <p className="brand-mark">
            Arrha
            <span className="wordmark-dot" aria-hidden="true">
              .
            </span>
          </p>
          <ul>
            <li>Always written Arrha, with a capital A, followed by an amber full stop.</li>
            <li>
              The dot is the only colour in the wordmark. No gradient, no outline, no effects.
            </li>
            <li>Set in the system sans at weight 800, tracking -0.03em.</li>
          </ul>
        </section>

        <section className="doc-section" aria-labelledby="colour-title">
          <h2 id="colour-title">Colour</h2>
          <h3>Night (default)</h3>
          <ul className="swatches">
            {NIGHT.map(([n, h]) => (
              <Swatch key={n} name={n} hex={h} />
            ))}
          </ul>
          <h3>Dawn</h3>
          <ul className="swatches">
            {DAWN.map(([n, h]) => (
              <Swatch key={n} name={n} hex={h} />
            ))}
          </ul>
          <p>
            One warm colour marks the thing to act on: a solid amber fill is a button, amber text on
            a tint is money that is held. At dawn the text amber deepens to an ink; the fill stays
            the brand amber with dark text on it. Sea-glass means confirmed on chain. Everything
            else stays cool. Every text colour passes WCAG AA in both themes.
          </p>
        </section>

        <section className="doc-section" aria-labelledby="type-title">
          <h2 id="type-title">Type</h2>
          <p>
            The system sans for words and a monospace face for amounts, addresses and hashes, with
            tabular figures so changing numbers never jump. No web fonts are loaded from anyone
            else&apos;s servers.
          </p>
        </section>

        <section className="doc-section" aria-labelledby="use-title">
          <h2 id="use-title">Using the name</h2>
          <ul>
            <li>
              Say &quot;Built on Stellar&quot;. Do not use the Stellar logo or suggest that Arrha is
              made or endorsed by the Stellar Development Foundation.
            </li>
            <li>Say testnet and test USDC wherever money appears. Arrha is not audited.</li>
            <li>Describe holds as reserving and capturing money, never as a way to make money.</li>
          </ul>
        </section>
      </div>
    </PageFlow>
  );
}
