import type { Metadata } from "next";
import { PageHead } from "@/components/site/page-head";
import { PageFlow } from "@/components/site/page-flow";

export const metadata: Metadata = {
  title: "Brand: Arrha",
  description: "The Arrha wordmark, colours, type and how to use them.",
};

const NIGHT = [
  ["Background", "#0a0a0a"],
  ["Surface", "#141414"],
  ["Text", "#f5f5f5"],
  ["Muted", "#a3a3a3"],
  ["Arrha yellow", "#ffc629"],
  ["Success", "#3ddc84"],
  ["Danger", "#ff6b6b"],
] as const;

const DAWN = [
  ["Background", "#fafaf7"],
  ["Surface", "#ffffff"],
  ["Text", "#0a0a0a"],
  ["Muted", "#525252"],
  ["Gold ink", "#6b5000"],
  ["Arrha yellow fill", "#ffc629"],
  ["Success ink", "#126b34"],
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
          title="Yellow on black."
          beats={[
            {
              word: "Arrha.",
              line: "Roman earnest money: a pledge before the price.",
              arri: "posing",
            },
            { word: "Night.", line: "Near black, the default theme.", arri: "stargazing" },
            { word: "Dawn.", line: "Black on paper, the day theme.", arri: "greeting" },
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
            <li>Always written Arrha, with a capital A, followed by a yellow full stop.</li>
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
            One colour marks the thing to act on: the Arrha yellow. A solid yellow fill is a button,
            with black text on it; yellow on a tint is money that is held. At dawn yellow text turns
            to a gold ink, and the fill stays yellow. Green means confirmed on chain, red means it
            did not go through. Everything else is black, white and grey. Every text colour passes
            WCAG AA in both themes.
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
