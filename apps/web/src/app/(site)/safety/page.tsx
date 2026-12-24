import type { Metadata } from "next";
import Link from "next/link";
import { ContractsLive } from "@/components/site/contracts-live";
import { MomentPanel } from "@/components/landing/moment-panel";
import { Rules } from "@/components/landing/sections";
import { PageHead } from "@/components/site/page-head";
import { PageFlow } from "@/components/site/page-flow";
import { rich } from "@/lib/i18n/rich";
import { getT } from "@/lib/i18n/server";
import { msg } from "@/lib/i18n/translate.ts";
import "../../landing.css";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return {
    title: t("Safety: Arrha"),
    description: t(
      "Arrha's contracts on Stellar testnet, read live: IDs, wasm hashes, the rules they enforce and the known limits.",
    ),
  };
}

const REPO = "https://github.com/gizdusum/arrha";

const RULES = [
  {
    rule: msg("Never more than approved"),
    check: msg(
      "Every capture is checked against the hold's approved amount minus what was already captured. On a 200 hold with 140 already captured, a capture of 61 more (201 of the 200) is refused.",
    ),
  },
  {
    rule: msg("Nothing after the end"),
    check: msg(
      "Each hold stores its last ledger. After it, capture fails and the held amount counts as free again, without anyone acting.",
    ),
  },
  {
    rule: msg("Only its own merchant"),
    check: msg(
      "A hold names one merchant address. Only that address can capture or release it; any other signer is refused.",
    ),
  },
  {
    rule: msg("Held money stays put"),
    check: msg(
      "The wallet's guard refuses any spend, even one the payer signs, that would leave less than the held total. While anything is held, spending goes through the wallet's own execute call.",
    ),
  },
  {
    rule: msg("Only the payer opens a hold"),
    check: msg(
      "A new hold needs every signer of the payer's main rule (the passkey), at most 31 days, at most 14 holds per wallet, and enough free balance.",
    ),
  },
  {
    rule: msg("The guard cannot be taken off"),
    check: msg(
      "The guard rule and its policy refuse to be removed, and the wallet cannot be upgraded. A merchant also checks that the wallet came from the Arrha factory.",
    ),
  },
] as const;

const POWERS = [
  {
    who: msg("The payer (passkey)"),
    can: msg("Approve a hold, spend free money, delete a closed hold rule."),
    cannot: msg("Spend held money, remove the guard, approve allowances."),
  },
  {
    who: msg("The merchant (its key)"),
    can: msg("Capture up to the approved amount before the end, release the rest."),
    cannot: msg("Capture after the end, capture more, touch any other hold or money."),
  },
  {
    who: msg("The fee sponsor (Arrha's relay)"),
    can: msg("Pay network fees for expected Arrha calls, within a fee ceiling and rate limits."),
    cannot: msg("Sign for the payer or the merchant, or move anyone's money."),
  },
  {
    who: msg("The Arrha team"),
    can: msg("Run this website, the relay and the faucet; deploy new contracts."),
    cannot: msg(
      "Change the deployed contracts: they have no admin and no upgrade path. A new version means a new contract ID.",
    ),
  },
] as const;

const LIMITS = [
  msg("Testnet only, with test USDC. There is no mainnet deployment and no real money."),
  msg(
    "Not audited. The contracts have unit and adversarial tests and internal reviews, not a professional audit.",
  ),
  msg(
    "The guard protects only wallets made by the Arrha factory; a merchant must check that, which the SDK's verifyHold does.",
  ),
  msg(
    "While anything is held, the wallet spends only through its execute call; a direct token transfer is refused.",
  ),
  msg(
    "The token issuer can freeze a balance (Circle can, for USDC). A capture then fails, and verifyHold does not check for a freeze yet. Taking money back (clawback) is off for Circle's USDC today, but an issuer can turn it on for new balances. Arrha cannot prevent either.",
  ),
  msg(
    "A wallet with two passkeys on its main rule needs both for every payer action; a one-of-several design is not built.",
  ),
  msg(
    "The beta gate is access control for a testnet beta, not a security boundary for funds: every money movement is still signed by the payer's passkey and checked on chain.",
  ),
] as const;

export default async function SafetyPage() {
  const t = await getT();
  return (
    <PageFlow>
      <div className="doc">
        <PageHead
          scene="guarding"
          eyebrow={t("Safety")}
          title={t("What the chain enforces, and what it does not.")}
          beats={[
            {
              word: t("Never more."),
              line: t("No charge above what you approved."),
              arri: "refusing",
            },
            {
              word: t("Never late."),
              line: t("No charge after the end time."),
              arri: "timekeeping",
            },
            { word: t("Only you."), line: t("Only your passkey opens a hold."), arri: "guarding" },
          ]}
        >
          {t("Read live from Stellar testnet. Check any of it on stellar.expert.")}
        </PageHead>

        <section className="doc-section" id="rules" aria-labelledby="checks-title">
          <MomentPanel tone="night" mode="guarding">
            <h2 id="checks-title" className="land-h2">
              {t("Checks the contract makes, every time.")}
            </h2>
            <p className="land-sub">{t("Whatever the app, the merchant or the payer tries.")}</p>
          </MomentPanel>
          <Rules />
        </section>

        <section className="doc-section" aria-labelledby="contracts-title">
          <h2 id="contracts-title">{t("The contracts, read now")}</h2>
          <p>
            {t(
              "The deployed code is identified by its wasm hash. If the hash on testnet matches the one built from the repository, the rules below are the code that runs.",
            )}
          </p>
          <ContractsLive />
        </section>

        <section className="doc-section" aria-labelledby="rules-title">
          <h2 id="rules-title">{t("What each rule checks")}</h2>
          <table className="doc-table">
            <thead>
              <tr>
                <th scope="col">{t("Rule")}</th>
                <th scope="col">{t("What the contract checks")}</th>
              </tr>
            </thead>
            <tbody>
              {RULES.map((r) => (
                <tr key={r.rule}>
                  <th scope="row">{t(r.rule)}</th>
                  <td>{t(r.check)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="doc-section" aria-labelledby="powers-title">
          <h2 id="powers-title">{t("Who can change what")}</h2>
          <div className="doc-grid">
            {POWERS.map((p) => (
              <article className="doc-card" key={p.who}>
                <h3>{t(p.who)}</h3>
                <p>
                  <strong>{t("Can:")}</strong> {t(p.can)}
                </p>
                <p>
                  <strong>{t("Cannot:")}</strong> {t(p.cannot)}
                </p>
              </article>
            ))}
          </div>
        </section>

        <section className="doc-section" id="limits" aria-labelledby="limits-title">
          <h2 id="limits-title">{t("Known limits")}</h2>
          <ul>
            {LIMITS.map((l) => (
              <li key={l}>{t(l)}</li>
            ))}
          </ul>
          <p>
            {rich(
              t,
              "The complete list, kept current with the build, is <limits>docs/LIMITATIONS.md</limits>; the threat model is <threats>docs/threat-model.md</threats>. Questions about a limit are welcome through the <beta>beta</beta>.",
              {
                limits: (c) => <a href={`${REPO}/blob/main/docs/LIMITATIONS.md`}>{c}</a>,
                threats: (c) => <a href={`${REPO}/blob/main/docs/threat-model.md`}>{c}</a>,
                beta: (c) => <Link href="/beta">{c}</Link>,
              },
            )}
          </p>
        </section>
      </div>
    </PageFlow>
  );
}
