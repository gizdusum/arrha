import type { Metadata } from "next";
import Link from "next/link";
import { HoldStage } from "@/components/landing/hold-stage";
import { HowItWorks } from "@/components/landing/sections";
import { CloseSteps } from "@/components/landing/close-steps";
import { HoldSlider } from "@/components/landing/hold-slider";
import { PageHead } from "@/components/site/page-head";
import { PageFlow } from "@/components/site/page-flow";
import { rich } from "@/lib/i18n/rich";
import { getT } from "@/lib/i18n/server";
import { msg } from "@/lib/i18n/translate.ts";
import { TxLink } from "@/components/ui";
import { PROOF_RUN } from "@/lib/testnet-proof";
import "../../landing.css";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return {
    title: t("How it works: Arrha"),
    description: t(
      "One hold's life on Arrha: authorize, capture, release, or expiry. Built on Stellar.",
    ),
  };
}

/** Escrow against an Arrha hold, row by row (audit L-04: a comparison, not four cards). */
const COMPARISON = [
  {
    topic: msg("Where the money sits"),
    escrow: msg("In the escrow contract, out of the payer's wallet."),
    arrha: msg("In the payer's own wallet until the merchant captures it."),
  },
  {
    topic: msg("What keeps it reserved"),
    escrow: msg("The escrow holds the funds."),
    arrha: msg(
      "A guard on the wallet refuses any spend that would dip into held funds, even one the payer signs.",
    ),
  },
  {
    topic: msg("What the merchant can take"),
    escrow: msg("Up to the approved amount too, in escrows built for holds."),
    arrha: msg("Up to the approved amount, never more. The rest stays free in the payer's wallet."),
  },
  {
    topic: msg("Who approves"),
    escrow: msg("The payer, for every payment."),
    arrha: msg("The payer's passkey, for every hold. There are no automatic payments."),
  },
  {
    topic: msg("When it ends"),
    escrow: msg("At the deadline too, but someone must send a transaction to return the money."),
    arrha: msg(
      "At expiry the chain refuses any capture and the money is free again, with nobody needing to act.",
    ),
  },
] as const;

const LIFE = [
  {
    name: msg("Request##step"),
    text: msg(
      "The merchant's desk asks for a hold: an amount, a token (USDC on testnet), and an end time of at most 31 days. It becomes a link or a QR code for the guest.",
    ),
  },
  {
    name: msg("Authorize##noun"),
    text: msg(
      "The guest reads the terms in their wallet and approves with a passkey (Face ID, Touch ID or a device PIN). The wallet adds a hold rule for that merchant. No money moves.",
    ),
  },
  {
    name: msg("Hold##noun"),
    text: msg(
      "While the hold is open, the wallet's guard refuses any spend that would reach into the held amount. The guest can still spend the rest freely.",
    ),
  },
  {
    name: msg("Capture##noun"),
    text: msg(
      "The merchant takes what was used, once or in parts, up to the approved amount and only before the end time. The money moves from the guest's wallet to the merchant.",
    ),
  },
  {
    name: msg("Release or expiry"),
    text: msg(
      "The merchant releases what is left, or the end time passes and nothing more can be captured. Either way the rest is free again in the same wallet.",
    ),
  },
] as const;

export default async function HowItWorksPage() {
  const t = await getT();
  return (
    <PageFlow>
      <div className="doc doc-wide">
        <PageHead
          scene="explaining"
          eyebrow={t("How it works")}
          title={t("One hold, from request to release.")}
          beats={[
            { word: t("Approve."), line: t("Approve a hold with a passkey."), screen: "approve" },
            { word: t("Hold."), line: t("The money stays in your wallet."), screen: "held" },
            {
              word: t("Release."),
              line: t("Only what was used moves. The rest is free."),
              screen: "released",
            },
          ]}
        >
          {t("The money stays in the customer's wallet. Only what was used ever moves.")}
        </PageHead>

        <section className="doc-section" id="how" aria-labelledby="how-title">
          <h2 id="how-title">{t("Approve, hold, release.")}</h2>
          <CloseSteps />
        </section>

        <section className="doc-section" aria-labelledby="time-title">
          <h2 id="time-title">{t("Drag time across one stay.")}</h2>
          <p>{t("Friday 15:00 to Monday noon at Hotel Galata.")}</p>
          <HoldSlider />
        </section>

        <section className="doc-section" aria-labelledby="life-title">
          <h2 id="life-title">{t("The lifecycle")}</h2>
          <ol className="roadmap-list">
            {LIFE.map((s, i) => (
              <li key={s.name} className="roadmap-item">
                <span className="roadmap-state roadmap-next">
                  {i + 1}. {t(s.name)}
                </span>
                <span>{t(s.text)}</span>
              </li>
            ))}
          </ol>
        </section>

        <section className="doc-section" aria-labelledby="wallet-title">
          <h2 id="wallet-title">{t("Do I need a crypto wallet app?")}</h2>
          <p>
            {t(
              "No. Your wallet is a smart account you open with a passkey: Face ID, Touch ID or your device PIN. There is nothing to install and no seed phrase to keep. On testnet a sponsor pays the network fees.",
            )}
          </p>
        </section>

        <section className="doc-section" aria-labelledby="screens-title">
          <h2 id="screens-title">{t("On the real screens")}</h2>
          <p>
            {t(
              "The front desk and the guest's phone, built from the app's own components. Pick a step, or let it play.",
            )}
          </p>
          <HoldStage />
        </section>

        <section className="doc-section" aria-labelledby="steps-title">
          <h2 id="steps-title">{t("Three steps, close up")}</h2>
          <HowItWorks />
        </section>

        <section className="doc-section" aria-labelledby="diff-title">
          <h2 id="diff-title">{t("A hold, not a transfer")}</h2>
          <p>
            {t(
              "Escrow moves the money out of the payer's wallet. A hold leaves it there and reserves it.",
            )}
          </p>
          <table className="land-compare">
            <thead>
              <tr>
                <td />
                <th scope="col">{t("Escrow")}</th>
                <th scope="col">{t("Arrha hold")}</th>
              </tr>
            </thead>
            <tbody>
              {COMPARISON.map((r) => (
                <tr key={r.topic}>
                  <th scope="row">{t(r.topic)}</th>
                  <td data-label={t("Escrow")}>{t(r.escrow)}</td>
                  <td data-label={t("Arrha hold")}>{t(r.arrha)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="doc-section" aria-labelledby="run-title">
          <h2 id="run-title">{t("A real run on testnet")}</h2>
          <p>
            {t("{run}. The same flow with test amounts: 20 held, 5 captured, 15 released.", {
              run: t(PROOF_RUN.label),
            })}
          </p>
          <ul className="proof-list">
            {PROOF_RUN.steps.map((s) => (
              <li key={s.step}>
                <span className="proof-main">
                  <span className="proof-name">{t(s.step)}</span>
                  <span className="proof-detail">{t(s.detail)}</span>
                </span>
                <TxLink hash={s.hash} />
              </li>
            ))}
          </ul>
          <p className="proof-note">{t(PROOF_RUN.note)}</p>
          <p>
            {rich(
              t,
              "More recent holds are in the <ledger>ledger</ledger>; the contracts and their limits are on <safety>safety</safety>.",
              {
                ledger: (c) => <Link href="/ledger">{c}</Link>,
                safety: (c) => <Link href="/safety">{c}</Link>,
              },
            )}
          </p>
        </section>
      </div>
    </PageFlow>
  );
}
