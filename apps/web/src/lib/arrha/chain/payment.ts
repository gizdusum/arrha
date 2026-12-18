/**
 * Following a merchant USDC payment (settlement to Fystack) until its outcome is certain.
 * Pure: no Stellar SDK, so the rules are unit tested with fake lookups.
 *
 * A payment carries ledger bounds: it can only be included up to `maxLedger`. Until the network
 * is past that ledger a "not found" means "maybe later", never "not sent". Past it, "not found" is
 * proof it never landed only while the RPC still keeps the ledgers it could have landed in
 * (`oldestLedger <= submittedLedger`); otherwise the outcome is unknown.
 */

export interface PaymentBounds {
  /** Latest ledger when the payment was built; it cannot land before the next one. */
  submittedLedger: number;
  /** Last ledger the payment can be included in. */
  maxLedger: number;
}

export interface TxLookup {
  status: "SUCCESS" | "FAILED" | "NOT_FOUND";
  latestLedger: number;
  oldestLedger: number;
}

/**
 * - `confirmed`: included and succeeded; the USDC moved.
 * - `failed`: included and failed; no USDC moved (the fee was spent).
 * - `expired`: past its last ledger and never included; no USDC moved, safe to send again.
 * - `pending`: may still be included; a new send must wait.
 * - `unknown`: the RPC no longer keeps the ledgers it could have landed in; check the tx link.
 */
export type PaymentState = "confirmed" | "failed" | "expired" | "pending" | "unknown";

/** What one lookup says about the payment. */
export function paymentState(l: TxLookup, b: PaymentBounds): PaymentState {
  if (l.status === "SUCCESS") return "confirmed";
  if (l.status === "FAILED") return "failed";
  if (l.latestLedger <= b.maxLedger) return "pending";
  return l.oldestLedger <= b.submittedLedger + 1 ? "expired" : "unknown";
}

export interface FollowOptions {
  /** Gap between lookups. Default 2 s (a ledger is about 5 s). */
  pollMs?: number;
  /** Stop asking after this long and report `pending`. Default 3 minutes. */
  giveUpMs?: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  /** Checked before each lookup: true ends the follow at once with "pending". */
  stopped?: () => boolean;
}

/**
 * Asks until the payment's outcome is certain, or until `giveUpMs` has passed (then `pending`:
 * the caller keeps it unresolved and asks again later). A failed lookup is retried, never read as
 * "not sent".
 */
export async function followPayment(
  lookup: () => Promise<TxLookup>,
  b: PaymentBounds,
  opts: FollowOptions = {},
): Promise<PaymentState> {
  const pollMs = opts.pollMs ?? 2_000;
  const giveUpMs = opts.giveUpMs ?? 180_000;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = opts.now ?? Date.now;
  const start = now();
  for (;;) {
    if (opts.stopped?.()) return "pending";
    try {
      const s = paymentState(await lookup(), b);
      if (s !== "pending") return s;
    } catch {
      // The RPC did not answer: the payment may still land. Ask again.
    }
    if (now() - start >= giveUpMs) return "pending";
    await sleep(pollMs);
  }
}
