"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ArriWorkKind } from "@/components/arri/arri-lines";
import { beginArriWork } from "@/components/arri/arri-work";
import type { ChainStep } from "@/components/ui";
import { requireBackend } from "@/components/use-action";
import {
  HoldError,
  type HoldBackend,
  type HoldErrorCode,
  type HoldRecord,
  type MerchantSigner,
} from "@/lib/arrha";
import { errorText } from "@/lib/arrha/action";
import { useHoldBackend } from "@/lib/arrha/react";
import { chargeHash, chargeWasDone, mayHaveBeenSent } from "@/lib/arrha/sent";
import { msg } from "@/lib/i18n/translate";
import {
  SETTLED_NO,
  afterOwnCharge,
  mayReleaseNow,
  owedRelease,
  questionOver,
  tryFate,
  type MoneyAction,
} from "./desk";

export type DeskAction = MoneyAction | { kind: "cancel" };

export type DeskPhase =
  | { kind: "idle" }
  | { kind: "confirm"; action: DeskAction; seen: bigint }
  | {
      kind: "running";
      action: DeskAction;
      seen: bigint;
      step: ChainStep;
      before: HoldRecord;
      /** When it was done (ms), while the hold as last read does not show that yet; else null. */
      doneAt: number | null;
    }
  | {
      kind: "failed";
      action: DeskAction;
      seen: bigint;
      error: string;
      code: HoldErrorCode | null;
      /** What the hold, read again after the failure, shows moved; null: it could not be read. */
      moved: bigint | null;
      /** Its answer was lost, at this time (ms): the hold itself says later what became of it. */
      lostAt: number | null;
      /** Its transaction, when known. */
      txHash: string | null;
      before: HoldRecord;
      since: string;
    };

/** What the action did, once the chain shows it. */
export interface DeskDone {
  action: DeskAction;
  before: HoldRecord;
  after: HoldRecord;
  since: string;
}

const ARRI: Record<DeskAction["kind"], ArriWorkKind> = {
  capture: "charge",
  release: "release",
  cancel: "remove",
};

/** A read this long after a finished action that shows it open still is right (ms). */
const READ_LAG_MS = 10_000;

/** An action that ends the hold: what is left after it goes back to the guest. */
const ends = (a: DeskAction) => a.kind === "release" || (a.kind === "capture" && a.final);

/** The desk key signs captures and releases; it loads with the page. */
function needSigner(s: MerchantSigner | null): MerchantSigner {
  if (!s) throw new Error(msg("The desk key is still loading. Try again in a moment."));
  return s;
}

/**
 * One charge, release or withdrawal of a hold, for every screen that has one (the front desk's
 * rows and the guided demo), so that they all settle a lost answer in the same way (Android
 * retest, 24 Dec: the demo had its own copy, and charged twice).
 *
 * - The captured figure the merchant decided on goes with the action. If the hold changes under
 *   an open question, the question is dropped and `changed` says so.
 * - After a lost answer `waiting` is true until the hold shows the action (`onDone`) or a late
 *   enough read rules it out. It is also true while the hold itself says that an action on it is
 *   on its way: after a reload, or from another tab.
 * - A final charge is two transactions. Until the hold shows the end of both, `shown` is the hold
 *   as it was and the action goes on running: the rest is on its way to the guest, so no screen
 *   may offer it as held (while filming, 25 Dec: "$60 is held for you").
 * - A final charge whose answer was lost goes on with the release it owes only once its own
 *   transaction is proven on chain; an equal amount proves nothing, since another tab may have
 *   charged it to keep the rest held (review, 25 Dec). Otherwise a person presses the release.
 * - One whose release failed leaves only that release to press, at once: it can only happen once.
 */
export function useDeskAction({
  hold,
  readAt,
  signer,
  say = false,
  onDone,
}: {
  hold: HoldRecord;
  /** When `hold` was last read from the chain (ms); null when it could not be. */
  readAt: number | null;
  signer: MerchantSigner | null;
  /** Arri says what it does. */
  say?: boolean;
  onDone: (done: DeskDone) => void;
}) {
  const backend = useHoldBackend();
  const [phase, setPhase] = useState<DeskPhase>({ kind: "idle" });
  // The captured figure the hold had changed to: the note goes once the hold moves past it.
  const [changedTo, setChangedTo] = useState<bigint | null>(null);
  const changed = changedTo !== null && hold.captured <= changedTo;

  if (phase.kind === "confirm" && questionOver(phase.action, phase.seen, hold)) {
    setPhase({ kind: "idle" });
    // An approved request needs no note: the row turns into the hold.
    if (phase.action.kind !== "cancel") setChangedTo(hold.captured);
  }

  if (
    phase.kind === "running" &&
    phase.doneAt !== null &&
    (hold.status !== "active" || (readAt !== null && readAt - phase.doneAt >= READ_LAG_MS))
  )
    setPhase({ kind: "idle" });

  const run = (action: DeskAction, owedAt: bigint | null = null) => {
    const before = hold;
    // As it was when the question was asked, also for a second try after a failure.
    const seen = owedAt ?? (phase.kind === "idle" ? hold.captured : phase.seen);
    const since = new Date(Date.now() - 1000).toISOString();
    const isMock = backend?.isMock === true;
    // The desk key signs in this browser at once, then the backend sends and waits for the
    // ledger in one call; the desk can only see that call, so it shows "submitted" for it
    // (docs/LIMITATIONS.md). Mock: one "prepare" step.
    setChangedTo(null);
    const running = {
      kind: "running",
      action,
      seen,
      step: isMock ? "signing" : "submitted",
      before,
    } as const;
    setPhase({ ...running, doneAt: null });
    const arri = beginArriWork(ARRI[action.kind], say ? { say: true } : undefined);
    void (async () => {
      let b: HoldBackend | null = null;
      try {
        b = requireBackend(backend);
        const after =
          action.kind === "cancel"
            ? await b.cancelRequest(hold.id)
            : action.kind === "release"
              ? await b.release(hold.id, needSigner(signer), seen)
              : await b.capture(
                  {
                    holdId: hold.id,
                    amount: action.amount,
                    final: action.final,
                    capturedSeen: seen,
                  },
                  needSigner(signer),
                );
        setPhase(ends(action) ? { ...running, doneAt: Date.now() } : { kind: "idle" });
        arri.done();
        onDone({ action, before, after, since });
      } catch (e) {
        arri.fail();
        const code = e instanceof Error && "code" in e ? (e.code as HoldErrorCode) : null;
        const charged = action.kind === "capture" && chargeWasDone(e) ? action : null;
        if (code === "CHANGED" && !charged) {
          const fresh = b ? await b.getHold(hold.id).catch(() => null) : null;
          setPhase({ kind: "idle" });
          setChangedTo(fresh?.captured ?? seen);
          return;
        }
        // What the chain shows moved during the attempt, read again after the failure.
        let moved: bigint | null = null;
        let fresh: HoldRecord | null = null;
        try {
          fresh = b ? await b.getHold(hold.id) : null;
          if (fresh) moved = fresh.captured > seen ? fresh.captured - seen : 0n;
        } catch {
          // Unknown: the copy says so instead of claiming nothing moved.
        }
        const lostAt = mayHaveBeenSent(e) ? Date.now() : null;
        const error = errorText(e);
        const txHash = e instanceof HoldError ? e.txHash : null;
        if (charged) {
          // The charge is done and only its release failed: that is what may be tried again, at
          // once unless another action is on its way or the hold has changed.
          const free = lostAt === null && code !== "CHANGED";
          const own = afterOwnCharge(charged, seen, before, fresh, chargeHash(e), free);
          const { rest, after } = own;
          onDone({ action, before: own.before, after, since: own.since });
          if (rest) {
            const at = { action: rest, seen: after.captured, before: after, since };
            setPhase({ kind: "failed", ...at, error, code, moved: 0n, lostAt, txHash });
            return;
          }
          setPhase({ kind: "idle" });
          if (lostAt === null && after.status === "active") setChangedTo(after.captured);
          return;
        }
        const at = { action, seen, before, since };
        setPhase({ kind: "failed", ...at, error, code, moved, lostAt, txHash });
      }
    })();
  };

  // For what goes on after a wait: the screen as it is by then; null once it is gone.
  const now = useRef<{ free: boolean; hold: HoldRecord; run: typeof run } | null>(null);
  useEffect(() => {
    now.current = { free: phase.kind === "idle" || phase.kind === "failed", hold, run };
    return () => {
      now.current = null;
    };
  });

  const fate = phase.kind === "failed" ? tryFate(phase, hold, readAt) : null;
  // It landed although its answer was lost: the screen goes on as after any other.
  useEffect(() => {
    if (phase.kind !== "failed" || (fate !== "landed" && fate !== "gone")) return;
    const { action, before, since, seen, txHash } = phase;
    const show = window.setTimeout(() => {
      setPhase({ kind: "idle" });
      if (fate !== "landed") return;
      onDone({ action, before, after: hold, since });
      const rest = owedRelease(action, seen, hold);
      if (!rest || txHash === null || !backend) return;
      void mayReleaseNow(backend.landed(txHash), before, () => now.current).then((may) => {
        if (may) now.current?.run(rest, hold.captured);
      });
    }, 0);
    return () => window.clearTimeout(show);
  }, [fate, phase, hold, onDone, backend]);

  const waiting =
    phase.kind !== "running" && fate !== "landed" && (fate === "checking" || !!hold.pending);

  return {
    phase,
    /** The hold to show: as it was, while an action that ends it is under way. */
    shown: phase.kind === "running" && ends(phase.action) ? phase.before : hold,
    run: (action: DeskAction) => {
      run(action);
    },
    ask: (action: DeskAction) => {
      setChangedTo(null);
      setPhase({ kind: "confirm", action, seen: hold.captured });
    },
    back: useCallback(() => setPhase({ kind: "idle" }), []),
    /** An action may be on its way: nothing here may start another one. */
    waiting,
    /** The hold is not what it was when the merchant decided; nothing was sent. */
    changed,
    /** The failure to show, in English for `t.message` and `failureCopy`. */
    error: phase.kind === "failed" ? (fate === "not-sent" ? SETTLED_NO : phase.error) : null,
  };
}
