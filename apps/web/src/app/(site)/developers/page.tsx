import type { Metadata } from "next";
import Link from "next/link";
import { Developers } from "@/components/landing/sections";
import "../../landing.css";
import { PageHead } from "@/components/site/page-head";
import { PageFlow } from "@/components/site/page-flow";
import { rich } from "@/lib/i18n/rich";
import { getT } from "@/lib/i18n/server";
import { msg } from "@/lib/i18n/translate.ts";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return {
    title: t("Developers: Arrha"),
    description: t(
      "Integrate Arrha holds: the TypeScript SDK, the contract interface and the fee sponsor rules.",
    ),
  };
}

const REPO = "https://github.com/gizdusum/arrha";

const QUICKSTART = `import {
  createRpcReader, verifyHold, buildCapture, buildRelease,
  TESTNET_POLICY_ID, TESTNET_FACTORY_ID, TESTNET_USDC_ID,
} from "@arrha/sdk";

const reader = createRpcReader({
  rpcUrl: "https://soroban-testnet.stellar.org",
  networkPassphrase: "Test SDF Network ; September 2015",
});

// 1. Before the stay: is this a real Arrha hold for me, with time left?
const r = await verifyHold(reader, {
  account, ruleId, merchant,
  token: TESTNET_USDC_ID, policy: TESTNET_POLICY_ID, factory: TESTNET_FACTORY_ID,
});
if (!r.ok) throw new Error(r.reason);

// 2. At checkout: capture what was used (7 decimals: 140 USDC).
const capture = buildCapture({ account, token: TESTNET_USDC_ID, to: merchant, amount: 1_400_000_000n, ruleId });

// 3. Free the rest now instead of waiting for the end time.
const release = buildRelease({ policy: TESTNET_POLICY_ID, account, ruleId });`;

const INTERFACE = [
  {
    fn: "release(smart_account, rule_id)",
    who: msg("The hold's merchant"),
    what: msg("Voids what is left of an active hold. Emits hold_released."),
  },
  {
    fn: "get_hold(smart_account, rule_id)",
    who: msg("Anyone (read)"),
    what: msg("The stored hold, any status. Self-reported by the account: verify before trusting."),
  },
  {
    fn: "get_holds(smart_account)",
    who: msg("Anyone (read)"),
    what: msg("Every hold record of a wallet, closed ones included."),
  },
  {
    fn: "held_total(smart_account)",
    who: msg("Anyone (read)"),
    what: msg("What the guard keeps reserved right now."),
  },
  {
    fn: "guarded_token(smart_account)",
    who: msg("Anyone (read)"),
    what: msg("The token the wallet's guard protects."),
  },
  {
    fn: "factory.is_arrha_account(account)",
    who: msg("Anyone (read)"),
    what: msg("True only for wallets the Arrha factory deployed with the guard installed."),
  },
  {
    fn: "factory.deploy(salt, signers)",
    who: msg("Anyone (the relay sponsors it)"),
    what: msg("Deploys a passkey wallet with the guard as its first, permanent rule."),
  },
] as const;

const EVENTS = [
  ["hold_created", "account, merchant", "rule_id, token, amount, valid_until"],
  ["hold_captured", "account, merchant", "rule_id, amount, captured_total, remaining"],
  ["hold_released", "account, merchant", "rule_id, released"],
  ["guard_installed", "account", "rule_id, token"],
] as const;

export default async function DevelopersPage() {
  const t = await getT();
  return (
    <PageFlow>
      <div className="doc">
        <PageHead
          scene="building"
          eyebrow={t("Developers")}
          title={t("Verify, capture, release.")}
          beats={[
            {
              word: t("Verify."),
              line: t("Check the hold before you hand over the key."),
              arri: "inspecting",
            },
            { word: t("Capture."), line: t("Take what was used, never more."), arri: "building" },
            { word: t("Release."), line: t("Free the rest at once."), arri: "releasing" },
          ]}
        >
          {t("A small TypeScript SDK for the merchant. Nothing to build for the customer.")}
        </PageHead>

        <section className="doc-section" aria-labelledby="glance-title">
          <h2 id="glance-title">{t("In three calls")}</h2>
          <Developers />
        </section>

        <section className="doc-section" aria-labelledby="quick-title">
          <h2 id="quick-title">{t("Quickstart")}</h2>
          <p>
            {rich(
              t,
              "The SDK lives in this repository as <c>packages/sdk</c> (<c>@arrha/sdk</c>, not yet on npm). It builds calls as base64 XDR; your own key or signer signs them.",
              { c: (c) => <code>{c}</code> },
            )}
          </p>
          <p>
            {rich(
              t,
              "For a hotel system or a payment provider, start with <c>ArrhaMerchant</c>: it requests, checks, captures and releases holds by your own booking id. With one durable store, its retries do not capture twice. It has run once on testnet, on 24 December 2026. The <a>SDK guide</a> shows it; the calls below are the level under it.",
              {
                c: (c) => <code>{c}</code>,
                a: (c) => <a href={`${REPO}/tree/main/packages/sdk#merchant-client`}>{c}</a>,
              },
            )}
          </p>
          <pre className="doc-code">
            <code>{QUICKSTART}</code>
          </pre>
          <p>
            {rich(
              t,
              "<c>verifyHold</c> runs seven on-chain checks: the wallet came from the Arrha factory and runs the expected code, the guard is on its main rule, the wallet has no rules besides the guard and Arrha holds, the hold rule names only you and only the Arrha policy, the policy's record matches it and is still open, the hold has time left and every read is from nearly the same ledger, and the balance covers everything held.",
              { c: (c) => <code>{c}</code> },
            )}
          </p>
        </section>

        <section className="doc-section" aria-labelledby="iface-title">
          <h2 id="iface-title">{t("Contract interface")}</h2>
          <p>
            {rich(
              t,
              "The policy (<c>arrha-policy</c>) is attached to each wallet as a rule; captures go through the wallet's hold rule as a token transfer signed by the merchant, and the policy checks the amount and the end time.",
              { c: (c) => <code>{c}</code> },
            )}
          </p>
          <table className="doc-table">
            <thead>
              <tr>
                <th scope="col">{t("Call")}</th>
                <th scope="col">{t("Who")}</th>
                <th scope="col">{t("What it does")}</th>
              </tr>
            </thead>
            <tbody>
              {INTERFACE.map((r) => (
                <tr key={r.fn}>
                  <th scope="row">
                    <code>{r.fn}</code>
                  </th>
                  <td>{t(r.who)}</td>
                  <td>{t(r.what)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="doc-section" aria-labelledby="events-title">
          <h2 id="events-title">{t("Events")}</h2>
          <p>
            {rich(
              t,
              'Every topic starts with <c>"arrha"</c> and the event name, so a merchant can follow its holds without reading storage. The <a>ledger</a> page reads exactly these.',
              { c: (c) => <code>{c}</code>, a: (c) => <Link href="/ledger">{c}</Link> },
            )}
          </p>
          <table className="doc-table">
            <thead>
              <tr>
                <th scope="col">{t("Event")}</th>
                <th scope="col">{t("Indexed")}</th>
                <th scope="col">{t("Data")}</th>
              </tr>
            </thead>
            <tbody>
              {EVENTS.map(([name, topics, data]) => (
                <tr key={name}>
                  <th scope="row">
                    <code>{name}</code>
                  </th>
                  <td translate="no">{topics}</td>
                  <td translate="no">{data}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="doc-section" aria-labelledby="relay-title">
          <h2 id="relay-title">{t("Relay and fee sponsor")}</h2>
          <p>
            {t(
              "On testnet, Arrha's relay pays network fees so a guest needs no XLM. It is fail-closed:",
            )}
          </p>
          <ul>
            <li>
              {rich(
                t,
                "It signs only expected Arrha calls: a factory wallet deployment, a hold rule of at most 31 days, a capture or release through the hold rule, a spend through the wallet. Anything else is refused with <c>CONTRACT_UNKNOWN</c>.",
                { c: (c) => <code>{c}</code> },
              )}
            </li>
            <li>
              {rich(
                t,
                "Each action has a fee ceiling; a call above it is refused with <c>FEE_OVER_CEILING</c>.",
                { c: (c) => <code>{c}</code> },
              )}
            </li>
            <li>
              {rich(
                t,
                "It is rate limited per wallet, per address and per day (<c>RATE_LIMITED</c>).",
                { c: (c) => <code>{c}</code> },
              )}
            </li>
            <li>{t("It never signs for the payer or the merchant: it only pays the fee.")}</li>
          </ul>
          <p>
            {rich(
              t,
              "Source and tests: <sdk>packages/sdk</sdk>, <relay>packages/relay</relay>, <contracts>contracts</contracts>.",
              {
                sdk: (c) => <a href={`${REPO}/tree/main/packages/sdk`}>{c}</a>,
                relay: (c) => <a href={`${REPO}/tree/main/packages/relay`}>{c}</a>,
                contracts: (c) => <a href={`${REPO}/tree/main/contracts`}>{c}</a>,
              },
            )}
          </p>
        </section>
      </div>
    </PageFlow>
  );
}
