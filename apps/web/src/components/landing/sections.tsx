/**
 * The landing's sections below the hero. Every product fragment is a real component or a real
 * string from the app (HoldBar, Receipt, StatusPill, the desk's capture copy, the wallet's refusal
 * copy, the chain progress stages), so the page cannot promise what the product does not do.
 *
 * Fragments are pictures of the product: aria-hidden, with the claim said in words beside them.
 */
import { heldRefusal } from "@/app/(app)/wallet/wallet-copy";
import { HoldBar, Receipt, StatusPill, chainButtonLabel } from "@/components/ui";
import { chainStages } from "@/components/ui/chain-progress-model";
import { formatUsdc, parseUsdc } from "@/lib/arrha/amount";

const u = parseUsdc;

/* ---------- the problem ---------- */

const CASES = [
  { use: "Hotel stay", when: "check-in to checkout", held: "200", used: "140" },
  { use: "Car rental", when: "deposit, then fuel and kilometres", held: "300", used: "212.40" },
  { use: "Fuel pump", when: "pre-authorised, then filled", held: "120", used: "63.40" },
  { use: "EV charging", when: "a cap, then the session", held: "40", used: "17.85" },
  { use: "AI agent budget", when: "a cap, then what the job used", held: "25", used: "6.12" },
] as const;

export function ProblemTable() {
  return (
    <div
      className="cases"
      role="table"
      aria-label="The same payments with a hold: reserved, charged, and never left the wallet"
    >
      <div className="cases-head" role="row">
        <span role="columnheader">Example</span>
        <span role="columnheader">Reserved</span>
        <span role="columnheader">Charged</span>
        <span role="columnheader">Never left the wallet</span>
      </div>
      {CASES.map((c) => {
        const held = u(c.held);
        const used = u(c.used);
        return (
          <div className="cases-row" role="row" key={c.use}>
            <span className="cases-use" role="rowheader">
              <span className="cases-name">{c.use}</span>
              <span className="cases-when">{c.when}</span>
            </span>
            <span className="cases-n" role="cell">
              {formatUsdc(held)}
            </span>
            <span className="cases-n cases-used" role="cell">
              {formatUsdc(used)}
            </span>
            <span className="cases-n cases-freed" role="cell">
              {formatUsdc(held - used)}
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

function SheetFragment() {
  return (
    <div className="frag frag-sheet" aria-hidden="true">
      <p className="frag-label">Screen from the guest wallet</p>
      <p className="frag-from">Hotel Galata, front desk</p>
      <p className="frag-ask">asks you to hold</p>
      <p className="frag-amount">
        200.00 <span>USDC</span>
      </p>
      <span className="btn btn-primary btn-block">Approve hold</span>
      <p className="frag-hint">Face ID, Touch ID or your device PIN confirms it.</p>
    </div>
  );
}

function CaptureFragment({ value, error }: { value: string; error?: string }) {
  return (
    <div className="frag frag-desk" aria-hidden="true">
      <p className="frag-label">Screen from the front desk</p>
      <div className="frag-row-head">
        <span className="frag-room">Room 204</span>
        <StatusPill status="active" />
      </div>
      <span className={error ? "frag-input frag-input-error" : "frag-input"}>
        <span className="frag-input-label">Capture amount (USDC)</span>
        <span className="frag-input-value">{value}</span>
      </span>
      {error ? (
        <p className="frag-error">{error}</p>
      ) : (
        <p className="frag-help">200.00 left to capture</p>
      )}
      <span className="btn btn-primary">Capture</span>
    </div>
  );
}

const HOW = [
  {
    verb: "Authorize",
    figure: "200 held",
    body: "The customer approves a hold with a passkey. The money stays in their own wallet, reserved for this merchant, up to this amount, until this time.",
    fragment: <SheetFragment />,
  },
  {
    verb: "Capture",
    figure: "140 captured",
    body: "When the final amount is known, the merchant captures it. Once or in parts, never more than approved, never after the hold ends.",
    fragment: <CaptureFragment value="140.00" />,
  },
  {
    verb: "Release",
    figure: "60 released",
    body: "The merchant releases the rest, in the same step or later. If nobody acts, the hold expires and the rest is free again.",
    fragment: (
      <div className="frag frag-receipt" aria-hidden="true">
        <p className="frag-label">Screen from the front desk</p>
        <Receipt
          kind="capture"
          perspective="merchant"
          amount={u("140")}
          released={u("60")}
          counterparty="the guest"
          announce={false}
        />
        <HoldBar captured={u("140")} released={u("60")} legend={["captured", "released"]} />
      </div>
    ),
  },
] as const;

export function HowItWorks() {
  return (
    <ol className="how">
      {HOW.map((s, i) => (
        <li key={s.verb} className="how-step">
          <div className="how-text">
            <p className="how-n" aria-hidden="true">
              {i + 1}
            </p>
            <h3>
              {s.verb} <span className="how-figure">{s.figure}</span>
            </h3>
            <p>{s.body}</p>
          </div>
          {s.fragment}
        </li>
      ))}
    </ol>
  );
}

/* ---------- rules the contract enforces ---------- */

function PasskeyFragment() {
  const stages = chainStages("signing", "passkey");
  return (
    <div className="frag" aria-hidden="true">
      <p className="frag-label">Screen from the guest wallet</p>
      <span className="btn btn-primary btn-block">
        {chainButtonLabel("signing", "Approve hold", "passkey")}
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

function RefusalFragment() {
  const r = heldRefusal(u("300"), []);
  return (
    <div className="frag" aria-hidden="true">
      <p className="frag-label">Screen from the guest wallet</p>
      <HoldBar free={u("300")} held={u("200")} legend={["free", "held"]} />
      <div className="frag-refusal">
        <p className="frag-refusal-title">450.00 USDC would reach into held funds. {r.title}</p>
        <p className="frag-refusal-moved">{r.moved}</p>
      </div>
    </div>
  );
}

function SponsorFragment() {
  const lines = [
    { ok: true, call: "factory.deploy", note: "a passkey wallet with the guard" },
    { ok: true, call: "add_context_rule", note: "a hold, at most 31 days" },
    { ok: true, call: "capture, release", note: "through the hold rule" },
    { ok: false, call: "any other contract", note: "CONTRACT_UNKNOWN" },
    { ok: false, call: "fee above the ceiling", note: "FEE_OVER_CEILING" },
    { ok: false, call: "too many requests", note: "RATE_LIMITED" },
  ];
  return (
    <div className="frag frag-sponsor" aria-hidden="true">
      <p className="frag-label">The fee sponsor&apos;s allowlist</p>
      <ul className="frag-log">
        {lines.map((l) => (
          <li key={l.call} className={l.ok ? "log-ok" : "log-no"}>
            <span className="log-mark">{l.ok ? "signs" : "refuses"}</span>
            <code>{l.call}</code>
            <span className="log-note">{l.note}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

const RULES = [
  {
    title: "Never more than approved.",
    body: "The hold rule caps every capture at the approved amount. The desk warns first; a call sent anyway is refused by the contract.",
    fragment: (
      <CaptureFragment
        value="250.00"
        error="More than the 200.00 left. The network will refuse it."
      />
    ),
  },
  {
    title: "Nothing after the end.",
    body: "Every hold has an end time on chain. After it, no capture goes through and the money is free without anyone acting.",
    fragment: (
      <div className="frag" aria-hidden="true">
        <p className="frag-label">Screen from the front desk</p>
        <div className="frag-row-head">
          <span className="frag-room">Room 204</span>
          <StatusPill status="expired" />
        </div>
        <Receipt kind="expire" perspective="merchant" amount={u("200")} announce={false} />
      </div>
    ),
  },
  {
    title: "Held money stays put.",
    body: "A guard on the wallet refuses any spend that would dip into held funds, even one the payer signs. The payer cannot remove an active hold either.",
    fragment: <RefusalFragment />,
  },
  {
    title: "Only the payer's passkey opens a hold.",
    body: "No hold exists until the payer signs it on their own device. There are no automatic payments and no stored card to charge.",
    fragment: <PasskeyFragment />,
  },
  {
    title: "The fee sponsor signs only Arrha calls.",
    body: "Network fees on testnet are paid by a sponsor that is fail-closed: an allowlist of exact calls, a fee ceiling per action, a daily budget and rate limits.",
    fragment: <SponsorFragment />,
  },
] as const;

export function Rules() {
  return (
    <ul className="rules">
      {RULES.map((r) => (
        <li key={r.title} className="rule">
          <div className="rule-text">
            <h3>{r.title}</h3>
            <p>{r.body}</p>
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

export function Developers() {
  return (
    <div className="dev">
      <pre className="dev-code" tabIndex={0} aria-label="Example: verify, capture and release">
        <code>{SNIPPET}</code>
      </pre>
      <ul className="dev-points">
        <li>
          <strong>Verify before you trust.</strong> <code>verifyHold</code> checks the wallet came
          from the Arrha factory, the guard is in place and the hold names you, this token and
          enough time left. Any doubt is a no.
        </li>
        <li>
          <strong>Unsigned calls out, as base64 XDR.</strong> You sign capture and release with your
          own key, through the hold rule and nothing else.
        </li>
        <li>
          <strong>TypeScript, in the repository.</strong> <code>packages/sdk</code>, with a
          quickstart that CI compiles. Not on npm yet. Testnet only.
        </li>
      </ul>
    </div>
  );
}

/* ---------- FAQ ---------- */

const FAQ = [
  {
    q: "Is this real money?",
    a: "No. Arrha is a testnet prototype on Stellar. It uses test USDC with no value, and it is not audited.",
  },
  {
    q: "Where is the money during a hold?",
    a: "In the customer's own wallet. The held part cannot be spent until the merchant captures or releases it, or the hold ends. Arrha never holds funds.",
  },
  {
    q: "Can the merchant take more than I approved?",
    a: "No. The contract refuses any capture above the approved amount, and any capture after the hold's end time.",
  },
  {
    q: "What if the merchant never captures or releases?",
    a: "The hold ends at its end time. After that nothing can be captured and the money is free again, with nobody needing to act.",
  },
  {
    q: "Can the customer cancel a hold?",
    a: "Not once it is approved: that is what makes it a guarantee. The customer can decline a request before approving it.",
  },
  {
    q: "Do I need a crypto wallet app?",
    a: "No. Your wallet is a smart account you open with a passkey: Face ID, Touch ID or your device PIN. There is nothing to install and no seed phrase to keep. On testnet a sponsor pays the network fees.",
  },
  {
    q: "How long can a hold last?",
    a: "Up to 31 days. The merchant picks the end time when asking; the customer sees it before approving.",
  },
  {
    q: "Is it audited?",
    a: "No. The contracts have unit tests, including attacks such as over-capture, capture after expiry, replay and a payer trying to drain held funds. An audit comes before any mainnet use.",
  },
] as const;

export function Faq() {
  return (
    <div className="faq">
      {FAQ.map((f) => (
        <details key={f.q} className="faq-item">
          <summary>{f.q}</summary>
          <p>{f.a}</p>
        </details>
      ))}
    </div>
  );
}
