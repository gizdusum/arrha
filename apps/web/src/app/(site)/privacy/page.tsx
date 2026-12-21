import type { Metadata } from "next";
import { PageHead } from "@/components/site/page-head";
import { PageFlow } from "@/components/site/page-flow";

export const metadata: Metadata = {
  title: "Privacy: Arrha",
  description: "What the Arrha testnet beta keeps, where, and for how long.",
};

export default function PrivacyPage() {
  return (
    <PageFlow>
      <div className="doc">
        <PageHead
          scene="reading"
          eyebrow="Privacy"
          title="What this beta keeps about you."
          beats={[
            { word: "Yours.", line: "What stays in your own browser.", arri: "hush" },
            { word: "Public.", line: "What the blockchain makes public.", arri: "inspecting" },
            { word: "Kept.", line: "What our server keeps, and why.", arri: "guarding" },
          ]}
        >
          A testnet prototype from a small team in Istanbul, Türkiye.
        </PageHead>

        <section className="doc-section" aria-labelledby="browser-title">
          <h2 id="browser-title">In your own browser</h2>
          <ul>
            <li>
              Your passkey stays on your device. We never see it, and it never leaves the device.
            </li>
            <li>
              This site keeps your wallet&apos;s address and the holds you have seen in your
              browser&apos;s storage. Clearing the site&apos;s data removes them. The front
              desk&apos;s testnet merchant key is kept for that tab only and is gone when you close
              it.
            </li>
            <li>Your theme choice (night or dawn) is kept the same way.</li>
            <li>
              With a beta code, a cookie named <code>arrha_beta</code> remembers that you are in the
              beta for up to 30 days. It holds no personal data.
            </li>
          </ul>
        </section>

        <section className="doc-section" aria-labelledby="chain-title">
          <h2 id="chain-title">On the blockchain</h2>
          <p>
            Holds, captures and releases are Stellar testnet transactions. They are public by
            nature: anyone can see a wallet address and its amounts on an explorer. They contain no
            name or email.
          </p>
        </section>

        <section className="doc-section" aria-labelledby="server-title">
          <h2 id="server-title">On our server</h2>
          <ul>
            <li>
              The fee sponsor records wallet addresses it sponsored and counts requests to apply its
              rate limits.
            </li>
            <li>
              The web server keeps short technical logs (address, time, page) to keep the site
              secure, without query strings, for at most 14 days.
            </li>
            <li>No analytics, no trackers, no third-party scripts or fonts.</li>
          </ul>
        </section>

        <section className="doc-section" aria-labelledby="list-title">
          <h2 id="list-title">The beta list</h2>
          <p>
            If you ask for a beta code we store your email address, the time and the notice you
            agreed to, only to send you a code and one launch notice. The full notice, with your
            rights and how to have your email deleted, is at{" "}
            <a href="https://arrha.app/privacy/">arrha.app/privacy</a>.
          </p>
        </section>
      </div>
    </PageFlow>
  );
}
