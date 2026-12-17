/**
 * The landing's hotel example: a guest wallet of 500 USDC, a 200 hold, 140 captured, 60 released.
 *
 * Pure CSS, no client JavaScript. The animated panel is decorative (aria-hidden); the ordered list
 * of steps carries the same story as text. Its classes and keyframes live in globals.css under
 * "landing". Without motion (prefers-reduced-motion) the panel shows the final state.
 */

export function HoldFlowDemo() {
  return (
    <div className="flow-demo" aria-hidden="true">
      <div className="flow-row">
        <span className="flow-who">Guest wallet</span>
        <span className="flow-swap flow-status">
          <span className="flow-phase flow-p0">500 free</span>
          <span className="flow-phase flow-p1">300 free, 200 held</span>
          <span className="flow-phase flow-p2">300 free, 60 held</span>
          <span className="flow-phase flow-p3">360 free, 0 held</span>
        </span>
      </div>

      <div className="flow-track">
        <span className="flow-seg flow-seg-free" />
        <span className="flow-seg flow-seg-cap" />
        <span className="flow-seg flow-seg-rel" />
      </div>
      <div className="flow-scale">
        <span>0</span>
        <span>500 USDC</span>
      </div>

      <div className="flow-swap flow-event">
        <span className="flow-phase flow-p0">Check-in: the hotel asks for a 200 USDC hold</span>
        <span className="flow-phase flow-p1">
          <span className="flow-key">Passkey</span> Guest approves. 200 is held, still in the wallet
        </span>
        <span className="flow-phase flow-p2">Checkout: the hotel captures 140</span>
        <span className="flow-phase flow-p3">The other 60 is released to the guest</span>
      </div>

      <div className="flow-row flow-merchant">
        <span className="flow-who">Hotel</span>
        <span className="flow-swap flow-paid">
          <span className="flow-paid-none">0.00</span>
          <span className="flow-paid-some">+140.00 USDC</span>
        </span>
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
        <li key={s.verb} className={`flow-step flow-step-${i + 1}`}>
          <span className="flow-step-head">
            <span className="flow-step-n">{i + 1}</span>
            <span className="flow-step-verb">{s.verb}</span>
            <span className="flow-step-amount">{s.amount}</span>
          </span>
          <span className="flow-step-body">{s.body}</span>
        </li>
      ))}
    </ol>
  );
}
