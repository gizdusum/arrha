import type { Metadata } from "next";
import Link from "next/link";
import { ContractsLive } from "@/components/site/contracts-live";
import { MomentPanel } from "@/components/landing/moment-panel";
import { Rules } from "@/components/landing/sections";
import { PageHead } from "@/components/site/page-head";
import { PageFlow } from "@/components/site/page-flow";
import "../../landing.css";

export const metadata: Metadata = {
  title: "Safety: Arrha",
  description:
    "Arrha's contracts on Stellar testnet, read live: IDs, wasm hashes, the rules they enforce and the known limits.",
};

const REPO = "https://github.com/gizdusum/arrha";

const RULES = [
  {
    rule: "Never more than approved",
    check:
      "Every capture is checked against the hold's approved amount minus what was already captured. On a 200 hold with 140 already captured, a capture of 61 more (201 of the 200) is refused.",
  },
  {
    rule: "Nothing after the end",
    check:
      "Each hold stores its last ledger. After it, capture fails and the held amount counts as free again, without anyone acting.",
  },
  {
    rule: "Only its own merchant",
    check:
      "A hold names one merchant address. Only that address can capture or release it; any other signer is refused.",
  },
  {
    rule: "Held money stays put",
    check:
      "The wallet's guard refuses any spend, even one the payer signs, that would leave less than the held total. While anything is held, spending goes through the wallet's own execute call.",
  },
  {
    rule: "Only the payer opens a hold",
    check:
      "A new hold needs every signer of the payer's main rule (the passkey), at most 31 days, at most 14 holds per wallet, and enough free balance.",
  },
  {
    rule: "The guard cannot be taken off",
    check:
      "The guard rule and its policy refuse to be removed, and the wallet cannot be upgraded. A merchant also checks that the wallet came from the Arrha factory.",
  },
] as const;

const POWERS = [
  {
    who: "The payer (passkey)",
    can: "Approve a hold, spend free money, delete a closed hold rule.",
    cannot: "Spend held money, remove the guard, approve allowances.",
  },
  {
    who: "The merchant (its key)",
    can: "Capture up to the approved amount before the end, release the rest.",
    cannot: "Capture after the end, capture more, touch any other hold or money.",
  },
  {
    who: "The fee sponsor (Arrha's relay)",
    can: "Pay network fees for expected Arrha calls, within a fee ceiling and rate limits.",
    cannot: "Sign for the payer or the merchant, or move anyone's money.",
  },
  {
    who: "The Arrha team",
    can: "Run this website, the relay and the faucet; deploy new contracts.",
    cannot:
      "Change the deployed contracts: they have no admin and no upgrade path. A new version means a new contract ID.",
  },
] as const;

const LIMITS = [
  "Testnet only, with test USDC. There is no mainnet deployment and no real money.",
  "Not audited. The contracts have unit and adversarial tests and independent reviews, not a professional audit.",
  "The guard protects only wallets made by the Arrha factory; a merchant must check that, which the SDK's verifyHold does.",
  "While anything is held, the wallet spends only through its execute call; a direct token transfer is refused.",
  "The token issuer (Circle, for USDC) can freeze or claw back a balance. Arrha cannot prevent that, and a capture may then fail.",
  "A wallet with two passkeys on its main rule needs both for every payer action; a one-of-several design is not built.",
  "The beta gate is access control for a testnet beta, not a security boundary for funds: every money movement is still signed by the payer's passkey and checked on chain.",
] as const;

export default function SafetyPage() {
  return (
    <PageFlow>
      <div className="doc">
        <PageHead
          scene="guarding"
          eyebrow="Safety"
          title="What the chain enforces, and what it does not."
          beats={[
            { word: "Never more.", line: "No charge above what you approved.", arri: "refusing" },
            { word: "Never late.", line: "No charge after the end time.", arri: "timekeeping" },
            { word: "Only you.", line: "Only your passkey opens a hold.", arri: "guarding" },
          ]}
        >
          Read live from Stellar testnet. Check any of it on stellar.expert.
        </PageHead>

        <section className="doc-section" id="rules" aria-labelledby="checks-title">
          <MomentPanel tone="night" mode="guarding">
            <h2 id="checks-title" className="land-h2">
              Checks the contract makes, every time.
            </h2>
            <p className="land-sub">Whatever the app, the merchant or the payer tries.</p>
          </MomentPanel>
          <Rules />
        </section>

        <section className="doc-section" aria-labelledby="contracts-title">
          <h2 id="contracts-title">The contracts, read now</h2>
          <p>
            The deployed code is identified by its wasm hash. If the hash on testnet matches the one
            built from the repository, the rules below are the code that runs.
          </p>
          <ContractsLive />
        </section>

        <section className="doc-section" aria-labelledby="rules-title">
          <h2 id="rules-title">What each rule checks</h2>
          <table className="doc-table">
            <thead>
              <tr>
                <th scope="col">Rule</th>
                <th scope="col">What the contract checks</th>
              </tr>
            </thead>
            <tbody>
              {RULES.map((r) => (
                <tr key={r.rule}>
                  <th scope="row">{r.rule}</th>
                  <td>{r.check}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="doc-section" aria-labelledby="powers-title">
          <h2 id="powers-title">Who can change what</h2>
          <div className="doc-grid">
            {POWERS.map((p) => (
              <article className="doc-card" key={p.who}>
                <h3>{p.who}</h3>
                <p>
                  <strong>Can:</strong> {p.can}
                </p>
                <p>
                  <strong>Cannot:</strong> {p.cannot}
                </p>
              </article>
            ))}
          </div>
        </section>

        <section className="doc-section" id="limits" aria-labelledby="limits-title">
          <h2 id="limits-title">Known limits</h2>
          <ul>
            {LIMITS.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
          <p>
            The complete list, kept current with the build, is{" "}
            <a href={`${REPO}/blob/main/docs/LIMITATIONS.md`}>docs/LIMITATIONS.md</a>; the threat
            model is <a href={`${REPO}/blob/main/docs/threat-model.md`}>docs/threat-model.md</a>.
            Questions about a limit are welcome through the <Link href="/beta">beta</Link>.
          </p>
        </section>
      </div>
    </PageFlow>
  );
}
