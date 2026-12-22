/**
 * The landing's sections below the hero. Every product fragment is a real component or a real
 * string from the app (HoldBar, Receipt, StatusPill, the desk's capture copy, the wallet's refusal
 * copy, the chain progress stages), so the page cannot promise what the product does not do.
 *
 * Fragments are pictures of the product: aria-hidden, with the claim said in words beside them.
 */
import type { ReactNode } from "react";
import { heldRefusal } from "@/app/(app)/wallet/wallet-copy";
import { HoldBar, Receipt, StatusPill, chainButtonLabel } from "@/components/ui";
import { chainStages } from "@/components/ui/chain-progress-model";
import { formatUsdc, parseUsdc } from "@/lib/arrha/amount";
import { rich } from "@/lib/i18n/rich";
import { getT } from "@/lib/i18n/server";
import { msg } from "@/lib/i18n/translate";

const u = parseUsdc;

/* ---------- the problem ---------- */

const CASES = [
  { use: msg("Hotel stay"), when: msg("check-in to checkout"), held: "200", used: "140" },
  {
    use: msg("Car rental"),
    when: msg("deposit, then fuel and kilometres"),
    held: "300",
    used: "212.40",
  },
  { use: msg("Fuel pump"), when: msg("pre-authorised, then filled"), held: "120", used: "63.40" },
  { use: msg("EV charging"), when: msg("a cap, then the session"), held: "40", used: "17.85" },
  {
    use: msg("AI agent budget"),
    when: msg("a cap, then what the job used"),
    held: "25",
    used: "6.12",
  },
] as const;

export async function ProblemTable() {
  const t = await getT();
  return (
    <div
      className="cases"
      role="table"
      aria-label={t("The same payments with a hold: reserved, charged, and never left the wallet")}
    >
      <div className="cases-head" role="row">
        <span role="columnheader">{t("Example")}</span>
        <span role="columnheader">{t("Reserved")}</span>
        <span role="columnheader">{t("Charged##label")}</span>
        <span role="columnheader">{t("Never left the wallet")}</span>
      </div>
      {CASES.map((c) => {
        const held = u(c.held);
        const used = u(c.used);
        return (
          <div className="cases-row" role="row" key={c.use}>
            <span className="cases-use" role="rowheader">
              <span className="cases-name">{t(c.use)}</span>
              <span className="cases-when">{t(c.when)}</span>
            </span>
            <span className="cases-n" role="cell">
              {t.number(formatUsdc(held))}
            </span>
            <span className="cases-n cases-used" role="cell">
              {t.number(formatUsdc(used))}
            </span>
            <span className="cases-n cases-freed" role="cell">
              {t.number(formatUsdc(held - used))}
            </span>
            <span className="cases-bar" aria-hidden="true">
              <HoldBar captured={used} released={held - used} />
            </span>
          </div>
        );
      })}
    </div>
  );
}

/* ---------- how it works ---------- */

async function SheetFragment() {
  const t = await getT();
  return (
    <div className="frag frag-sheet" aria-hidden="true">
      <p className="frag-label">{t("Screen from the guest wallet")}</p>
      <p className="frag-from">{t("Hotel Galata, front desk")}</p>
      <p className="frag-ask">{t("asks you to hold")}</p>
      <p className="frag-amount">
        {t.number("200.00")} <span>USDC</span>
      </p>
      <span className="btn btn-primary btn-block">{t("Approve hold")}</span>
      <p className="frag-hint">{t("Face ID, Touch ID or your device PIN confirms it.")}</p>
    </div>
  );
}

async function CaptureFragment({ value, error }: { value: string; error?: string }) {
  const t = await getT();
  return (
    <div className="frag frag-desk" aria-hidden="true">
      <p className="frag-label">{t("Screen from the front desk")}</p>
      <div className="frag-row-head">
        <span className="frag-room">{t("Room 204")}</span>
        <StatusPill status="active" />
      </div>
      <span className={error ? "frag-input frag-input-error" : "frag-input"}>
        <span className="frag-input-label">{t("Capture amount (USDC)")}</span>
        <span className="frag-input-value">{t.number(value)}</span>
      </span>
      {error ? (
        <p className="frag-error">{t(error)}</p>
      ) : (
        <p className="frag-help">{t("{amount} left to capture", { amount: t.number("200.00") })}</p>
      )}
      <span className="btn btn-primary">{t("Capture")}</span>
    </div>
  );
}

async function ReceiptFragment() {
  const t = await getT();
  return (
    <div className="frag frag-receipt" aria-hidden="true">
      <p className="frag-label">{t("Screen from the front desk")}</p>
      <Receipt
        kind="capture"
        perspective="merchant"
        amount={u("140")}
        released={u("60")}
        announce={false}
      />
      <HoldBar captured={u("140")} released={u("60")} legend={["captured", "released"]} />
    </div>
  );
}

const HOW = [
  {
    verb: msg("Authorize"),
    figure: msg("200 held"),
    body: msg(
      "The customer approves a hold with a passkey. The money stays in their own wallet, reserved for this merchant, up to this amount, until this time.",
    ),
    fragment: <SheetFragment />,
  },
  {
    verb: msg("Capture"),
    figure: msg("140 captured"),
    body: msg(
      "When the final amount is known, the merchant captures it. Once or in parts, never more than approved, never after the hold ends.",
    ),
    fragment: <CaptureFragment value="140.00" />,
  },
  {
    verb: msg("Release"),
    figure: msg("60 released"),
    body: msg(
      "The merchant releases the rest, in the same step or later. If nobody acts, the hold expires and the rest is free again.",
    ),
    fragment: <ReceiptFragment />,
  },
] as const;

export async function HowItWorks() {
  const t = await getT();
  return (
    <ol className="how">
      {HOW.map((s, i) => (
        <li key={s.verb} className="how-step">
          <div className="how-text">
            <p className="how-n" aria-hidden="true">
              {i + 1}
            </p>
            <h3>
              {t(s.verb)} <span className="how-figure">{t(s.figure)}</span>
            </h3>
            <p>{t(s.body)}</p>
          </div>
          {s.fragment}
        </li>
      ))}
    </ol>
  );
}

/* ---------- rules the contract enforces ---------- */

async function PasskeyFragment() {
  const t = await getT();
  const stages = chainStages("signing", "passkey", undefined, false, undefined, t);
  return (
    <div className="frag" aria-hidden="true">
      <p className="frag-label">{t("Screen from the guest wallet")}</p>
      <span className="btn btn-primary btn-block">
        {chainButtonLabel("signing", t("Approve hold"), "passkey", false, undefined, t)}
      </span>
      <div className="chain chain-signing frag-chain">
        <ol className="chain-stages">
          {stages.map((s) => (
            <li key={s.label} className={`chain-stage chain-stage-${s.state}`}>
              <span className="chain-dot" />
              <span>{s.label}</span>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}

async function RefusalFragment() {
  const t = await getT();
  const r = heldRefusal(u("300"), [], undefined, t);
  return (
    <div className="frag" aria-hidden="true">
      <p className="frag-label">{t("Screen from the guest wallet")}</p>
      <HoldBar free={u("300")} held={u("200")} legend={["free", "held"]} />
      <div className="frag-refusal">
        <p className="frag-refusal-title">
          {t("{amount} USDC would reach into held funds.", { amount: t.number("450.00") })}{" "}
          {r.title}
        </p>
        <p className="frag-refusal-moved">{r.moved}</p>
      </div>
    </div>
  );
}

async function SponsorFragment() {
  const t = await getT();
  const lines = [
    { ok: true, call: "factory.deploy", note: msg("a passkey wallet with the guard") },
    { ok: true, call: "add_context_rule", note: msg("a hold, at most 31 days") },
    { ok: true, call: "capture, release", note: msg("through the hold rule") },
    { ok: false, call: msg("any other contract"), note: "CONTRACT_UNKNOWN" },
    { ok: false, call: msg("fee above the ceiling"), note: "FEE_OVER_CEILING" },
    { ok: false, call: msg("too many requests"), note: "RATE_LIMITED" },
  ];
  return (
    <div className="frag frag-sponsor" aria-hidden="true">
      <p className="frag-label">{t("The fee sponsor's allowlist")}</p>
      <ul className="frag-log">
        {lines.map((l) => (
          <li key={l.call} className={l.ok ? "log-ok" : "log-no"}>
            <span className="log-mark">{l.ok ? t("signs") : t("refuses")}</span>
            <code>{t(l.call)}</code>
            <span className="log-note">{t(l.note)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

async function ExpiredFragment() {
  const t = await getT();
  return (
    <div className="frag" aria-hidden="true">
      <p className="frag-label">{t("Screen from the front desk")}</p>
      <div className="frag-row-head">
        <span className="frag-room">{t("Room 204")}</span>
        <StatusPill status="expired" />
      </div>
      <Receipt kind="expire" perspective="merchant" amount={u("200")} announce={false} />
    </div>
  );
}

const RULES = [
  {
    title: msg("Never more than approved."),
    body: msg(
      "The hold rule caps every capture at the approved amount. The desk warns first; a call sent anyway is refused by the contract.",
    ),
    fragment: (
      <CaptureFragment
        value="250.00"
        error={msg("More than the 200.00 left. The network will refuse it.")}
      />
    ),
  },
  {
    title: msg("Nothing after the end."),
    body: msg(
      "Every hold has an end time on chain. After it, no capture goes through and the money is free without anyone acting.",
    ),
    fragment: <ExpiredFragment />,
  },
  {
    title: msg("Held money stays put."),
    body: msg(
      "A guard on the wallet refuses any spend that would dip into held funds, even one the payer signs. The payer cannot remove an active hold either.",
    ),
    fragment: <RefusalFragment />,
  },
  {
    title: msg("Only the payer's passkey opens a hold."),
    body: msg(
      "No hold exists until the payer signs it on their own device. There are no automatic payments and no stored card to charge.",
    ),
    fragment: <PasskeyFragment />,
  },
  {
    title: msg("The fee sponsor signs only Arrha calls."),
    body: msg(
      "Network fees on testnet are paid by a sponsor that is fail-closed: an allowlist of exact calls, a fee ceiling per action, a daily budget and rate limits.",
    ),
    fragment: <SponsorFragment />,
  },
] as const;

export async function Rules() {
  const t = await getT();
  return (
    <ul className="rules">
      {RULES.map((r) => (
        <li key={r.title} className="rule">
          <div className="rule-text">
            <h3>{t(r.title)}</h3>
            <p>{t(r.body)}</p>
          </div>
          {r.fragment}
        </li>
      ))}
    </ul>
  );
}

/* ---------- developers ---------- */

const SNIPPET = `import { verifyHold, buildCapture, buildRelease } from "@arrha/sdk";

// Before the guest gets the key: is this hold real, for you, and long enough?
const r = await verifyHold(reader, { account, ruleId, merchant, token, policy, factory });
if (!r.ok) throw new Error(r.reason); // fail-closed, e.g. HOLD_EXPIRES_TOO_SOON

// At checkout: capture what was used. The contract refuses anything above the hold.
const amount = 1_400_000_000n; // 140 USDC (7 decimals)
const capture = buildCapture({ account, token, to: merchant, amount, ruleId });

// Then release the rest, so the guest can use it again.
const release = buildRelease({ policy, account, ruleId });`;

const strong = (c: ReactNode) => <strong>{c}</strong>;
const code = (c: ReactNode) => <code>{c}</code>;

export async function Developers() {
  const t = await getT();
  return (
    <div className="dev">
      <pre className="dev-code" tabIndex={0} aria-label={t("Example: verify, capture and release")}>
        <code>{SNIPPET}</code>
      </pre>
      <ul className="dev-points">
        <li>
          {rich(
            t,
            "<b>Verify before you trust.</b> <code>verifyHold</code> checks the wallet came from the Arrha factory, the guard is in place and the hold names you, this token and enough time left. Any doubt is a no.",
            { b: strong, code },
          )}
        </li>
        <li>
          {rich(
            t,
            "<b>Unsigned calls out, as base64 XDR.</b> You sign capture and release with your own key, through the hold rule and nothing else.",
            { b: strong },
          )}
        </li>
        <li>
          {rich(
            t,
            "<b>TypeScript, in the repository.</b> <code>packages/sdk</code>, with a quickstart that CI compiles. Not on npm yet. Testnet only.",
            { b: strong, code },
          )}
        </li>
      </ul>
    </div>
  );
}

/* ---------- FAQ ---------- */

const FAQ = [
  {
    q: msg("Is this real money?"),
    a: msg(
      "No. Arrha is a testnet prototype on Stellar. It uses test USDC with no value, and it is not audited.",
    ),
  },
  {
    q: msg("Where is the money during a hold?"),
    a: msg(
      "In the customer's own wallet. The held part cannot be spent until the merchant captures or releases it, or the hold ends. Arrha never holds funds.",
    ),
  },
  {
    q: msg("Can the merchant take more than I approved?"),
    a: msg(
      "No. The contract refuses any capture above the approved amount, and any capture after the hold's end time.",
    ),
  },
  {
    q: msg("What if the merchant never captures or releases?"),
    a: msg(
      "The hold ends at its end time. After that nothing can be captured and the money is free again, with nobody needing to act.",
    ),
  },
  {
    q: msg("Can the customer cancel a hold?"),
    a: msg(
      "Not once it is approved: that is what makes it a guarantee. The customer can decline a request before approving it.",
    ),
  },
  {
    q: msg("Do I need a crypto wallet app?"),
    a: msg(
      "No. Your wallet is a smart account you open with a passkey: Face ID, Touch ID or your device PIN. There is nothing to install and no seed phrase to keep. On testnet a sponsor pays the network fees.",
    ),
  },
  {
    q: msg("How long can a hold last?"),
    a: msg(
      "Up to 31 days. The merchant picks the end time when asking; the customer sees it before approving.",
    ),
  },
  {
    q: msg("Is it audited?"),
    a: msg(
      "No. The contracts have unit tests, including attacks such as over-capture, capture after expiry, replay and a payer trying to drain held funds. An audit comes before any mainnet use.",
    ),
  },
] as const;

export async function Faq() {
  const t = await getT();
  return (
    <div className="faq">
      {FAQ.map((f) => (
        <details key={f.q} className="faq-item">
          <summary>{t(f.q)}</summary>
          <p>{t(f.a)}</p>
        </details>
      ))}
    </div>
  );
}
