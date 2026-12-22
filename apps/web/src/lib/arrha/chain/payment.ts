/**
 * Following a merchant USDC payment (settlement to Fystack) until its outcome is certain.
 * Pure: no Stellar SDK, so the rules are unit tested with fake lookups.
 *
 * A payment carries ledger bounds: it can only be included up to `maxLedger`. Until the network
 * is past that ledger a "not found" means "maybe later", never "not sent". Past it, "not found" is
 * proof it never landed only while the RPC still keeps the ledgers it could have landed in
 * (`oldestLedger <= submittedLedger`); otherwise the outcome is unknown.
 */

import { fill, msg } from "../../i18n/translate.ts";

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

/** How long one payment RPC call may take before the desk gives up on its answer. */
export const PAYMENT_RPC_TIMEOUT_MS = 15_000;

export class RpcTimeout extends Error {
  override name = "RpcTimeout";
  constructor(ms: number) {
    super(
      fill(msg("The network did not answer within {seconds} s."), {
        seconds: Math.round(ms / 1000),
      }),
    );
  }
}

/**
 * `p`, or `RpcTimeout` once `ms` have passed. The call itself is not cancelled: callers treat a
 * timeout exactly like a lost answer (before sending: nothing sent; after: status unknown).
 */
export function withTimeout<T>(p: Promise<T>, ms = PAYMENT_RPC_TIMEOUT_MS): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new RpcTimeout(ms)), ms);
  });
  return Promise.race([p, late]).finally(() => clearTimeout(timer));
}

const RANK: Record<PaymentState, number> = {
  pending: 0,
  unknown: 1,
  confirmed: 2,
  failed: 2,
  expired: 2,
};

/**
 * The state to keep when `next` arrives for a payment now in `current`: states only move forward
 * (pending, then unknown, then a certain outcome). A tab that stopped following ("pending") or
 * gave up ("unknown") never undoes what another tab already found.
 */
export function advanceState(current: PaymentState, next: PaymentState): PaymentState {
  return RANK[next] > RANK[current] ? next : current;
}

/**
 * A second look at a payment whose outcome was "unknown" (the RPC no longer keeps the ledgers it
 * could have landed in). It resolves only on proof: found on chain ("confirmed" or "failed"), or
 * the sender's account sequence still below the payment's own after its last ledger has passed,
 * so the payment can never be included ("expired"). Anything else stays "unknown".
 */
export function recheckPayment(
  l: TxLookup,
  b: PaymentBounds & { sequence?: string },
  accountSequence: string | null,
): PaymentState {
  if (l.status === "SUCCESS") return "confirmed";
  if (l.status === "FAILED") return "failed";
  if (
    l.latestLedger > b.maxLedger &&
    b.sequence !== undefined &&
    accountSequence !== null &&
    BigInt(accountSequence) < BigInt(b.sequence)
  ) {
    return "expired";
  }
  const state = paymentState(l, b);
  return state === "pending" ? "unknown" : state;
}
