/**
 * The landing's hotel example: a 200 USDC hold for a stay, 140 captured at checkout, 60 released.
 *
 * One bar that morphs (audit A2-11): the requested 200 is a dashed outline, the held part grows
 * into it, capture slides 140 of it to sea-glass, and the remaining 60 turns into released. The
 * segments move with `transform` only. The words above and below cross-fade in overlapping
 * windows, so the panel never blanks. Four phases of 3 s, a 12 s loop. The panel is decorative
 * (aria-hidden); the timeline of steps below tells the same story as text. Without motion, or
 * once the loop has stopped (`MotionToggle`), it rests on the final phase.
 */
import type { ReactNode } from "react";
import { StatusPill } from "./ui";
import { MotionToggle } from "./motion-toggle";

type Entry = readonly [kind: string, label: string, value: string];

const PHASES = [
  {
    status: "requested",
    legend: [["requested", "Requested", "200.00"]],
    event: "Check-in: the hotel asks for a 200 USDC hold.",
    wallet: "500.00 free",
    hotel: "0.00",
  },
  {
    status: "active",
    legend: [["held", "Held", "200.00"]],
    event: "The guest approves with a passkey. 200 is held, still in the guest's wallet.",
    wallet: "300.00 free, 200.00 held",
    hotel: "0.00",
  },
  {
    status: "active",
    legend: [
      ["captured", "Captured", "140.00"],
      ["held", "Held", "60.00"],
    ],
    event: "Checkout: the hotel captures 140 for the stay.",
    wallet: "300.00 free, 60.00 held",
    hotel: "+140.00",
  },
  {
    status: "captured",
    legend: [
      ["captured", "Captured", "140.00"],
      ["released", "Released", "60.00"],
    ],
    event: "The hotel releases the other 60. It never left the guest's wallet.",
    wallet: "360.00 free",
    hotel: "+140.00",
  },
] as const;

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

function Legend({ entries }: { entries: readonly Entry[] }) {
  return (
    <span className="hold-bar-legend">
      {entries.map(([kind, label, value]) => (
        <span key={kind} className="flow-legend-item">
          <span className={`hold-bar-swatch hold-bar-swatch-${kind}`} />
          <span className="hold-bar-label">{label}</span>
          <span className="hold-bar-value">{value}</span>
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
        <div className="flow-bar-wrap">
          <span className="flow-bar" data-testid="flow-bar">
            <span className="flow-seg flow-seg-captured" />
            <span className="flow-seg flow-seg-held" />
            <span className="flow-seg flow-seg-released" />
          </span>
          <Swap
            className="flow-legend"
            items={PHASES.map((p, i) => (
              <Legend key={i} entries={p.legend} />
            ))}
          />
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
    body: "The hotel releases the rest, and it is free again at once. If the hotel does nothing, the rest is free when the hold expires.",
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
