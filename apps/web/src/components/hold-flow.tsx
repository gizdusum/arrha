/**
 * The landing's hotel example: a 200 USDC hold for a stay, 140 captured at checkout, 60 released.
 *
 * The panel is the product's own HoldBar in four phases, stacked and cross-faded by CSS (one
 * phase visible at a time, 3 s each, a 12 s loop). It is decorative (aria-hidden); the timeline
 * of steps below it tells the same story as text. Without motion, or once the loop has stopped
 * (`MotionToggle`), the panel rests on the final phase.
 */
import type { ReactNode } from "react";
import { parseUsdc } from "@/lib/arrha/amount";
import { HoldBar, StatusPill } from "./ui";
import { MotionToggle } from "./motion-toggle";

const u = parseUsdc;

const PHASES = [
  {
    status: "requested",
    bar: { held: 0n, captured: 0n, released: 0n },
    event: "Check-in: the hotel asks for a 200 USDC hold.",
    wallet: "500.00 free",
    hotel: "0.00",
  },
  {
    status: "active",
    bar: { held: u("200"), captured: 0n, released: 0n },
    event: "The guest approves with a passkey. 200 is held, still in the guest's wallet.",
    wallet: "300.00 free, 200.00 held",
    hotel: "0.00",
  },
  {
    status: "active",
    bar: { held: u("60"), captured: u("140"), released: 0n },
    event: "Checkout: the hotel captures 140 for the stay.",
    wallet: "300.00 free, 60.00 held",
    hotel: "+140.00",
  },
  {
    status: "captured",
    bar: { held: 0n, captured: u("140"), released: u("60") },
    event: "The other 60 is released. It never left the guest's wallet.",
    wallet: "360.00 free",
    hotel: "+140.00",
  },
] as const;

const LEGEND = ["held", "captured", "released"] as const;

function Swap({ className, items }: { className: string; items: readonly ReactNode[] }) {
  return (
    <span className={`flow-swap ${className}`}>
      {items.map((item, i) => (
        <span key={i} className={`flow-phase flow-p${String(i)}`}>
          {item}
        </span>
      ))}
    </span>
  );
}

export function HoldFlowDemo() {
  return (
    <div className="flow-demo" data-testid="hold-flow-demo">
      <div className="flow-visual" aria-hidden="true">
        <div className="flow-head">
          <span className="flow-title">
            <span className="flow-merchant">Hotel Galata</span>
            <span className="flow-ref">Room 204, three nights</span>
          </span>
          <Swap
            className="flow-pill"
            items={PHASES.map((p, i) => (
              <StatusPill key={i} status={p.status} />
            ))}
          />
        </div>
        <p className="flow-amount">
          <span className="flow-amount-value">200.00</span> USDC authorized
        </p>
        <div className="flow-swap flow-bars">
          {PHASES.map((p, i) => (
            <div key={i} className={`flow-phase flow-p${String(i)}`}>
              <HoldBar size="lg" legend={LEGEND} {...p.bar} />
            </div>
          ))}
        </div>
        <Swap className="flow-event" items={PHASES.map((p) => p.event)} />
        <dl className="flow-ledger">
          <div>
            <dt>Guest wallet</dt>
            <dd>
              <Swap className="" items={PHASES.map((p) => p.wallet)} />
            </dd>
          </div>
          <div>
            <dt>Hotel received</dt>
            <dd>
              <Swap className="flow-paid" items={PHASES.map((p) => p.hotel)} />
            </dd>
          </div>
        </dl>
      </div>
      <div className="flow-foot">
        <span>Example: one hotel stay</span>
        <MotionToggle />
      </div>
    </div>
  );
}

const STEPS = [
  {
    verb: "Authorize",
    amount: "200 held",
    body: "The guest approves a 200 USDC hold with a passkey. The money stays in the guest's own wallet, reserved for the hotel.",
  },
  {
    verb: "Capture",
    amount: "140 captured",
    body: "At checkout the hotel takes what the stay cost. It can never take more than the guest approved.",
  },
  {
    verb: "Release",
    amount: "60 released",
    body: "The rest is free again at once. If the hotel does nothing, the hold expires and frees it anyway.",
  },
] as const;

export function HoldFlowSteps() {
  return (
    <ol className="flow-steps">
      {STEPS.map((s, i) => (
        <li key={s.verb} className={`flow-step flow-step-${String(i + 1)}`}>
          <span className="flow-step-n" aria-hidden="true">
            {i + 1}
          </span>
          <span className="flow-step-head">
            <span className="flow-step-verb">{s.verb}</span>
            <span className="flow-step-amount">{s.amount}</span>
          </span>
          <span className="flow-step-body">{s.body}</span>
        </li>
      ))}
    </ol>
  );
}
