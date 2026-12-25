/**
 * The one way every action (approve, charge, release, send, remove) leaves this browser.
 *
 * A mark is saved when the call is signed and before it is sent, so whatever happens next (the
 * answer lost, the page reloaded in the middle, another tab, another button) this browser knows
 * that the action may still land. While it may, no second action on the same thing is sent, and
 * `HoldRecord.pending` tells every screen (Android retest, 24 Dec: a decline was accepted over an
 * approval on its way, and the guided demo charged twice).
 */
import { EARLIER_TRY, mayHaveBeenSent, RELEASE_AGAIN } from "../sent.ts";
import { HoldError, type PendingKind, type SignedCall } from "../types.ts";
import type { ChainSession } from "./chain-session.ts";
import type { LocalStore, SentMark } from "./local-store.ts";
import type { CallSender } from "./send.ts";

export interface GuardedAction {
  /** What the action is about: one action at a time per key. */
  key: string;
  /** The figure on chain it would change, as just read: a different one later settles it. */
  figure: string;
  kind: PendingKind;
  /** More for the mark: what a send was, to find it on chain. */
  note?: Pick<SentMark, "to" | "amount" | "known">;
  sign: () => Promise<SignedCall>;
  signer: "payer" | "merchant";
  /**
   * The chain does it at most once however often it is sent (a release): one on its way does not
   * keep the next one waiting. A charge or a send never is.
   */
  repeatable?: boolean;
  /** False once the caller gave up on it: nothing more is sent, and no mark is touched. */
  wanted?: () => boolean;
  /** Its hash, as soon as the relay gives one. */
  onSent?: (hash: string) => void;
}

export class GuardedSender {
  private readonly sender: CallSender;
  private readonly session: ChainSession;
  private readonly marks: LocalStore;

  constructor(sender: CallSender, session: ChainSession, marks: LocalStore) {
    this.sender = sender;
    this.session = session;
    this.marks = marks;
  }

  /** Throws while an earlier action on `key` may still land. */
  refuse(key: string, figure: string, repeats: PendingKind | null = null): void {
    const mark = this.marks.pending(key, figure);
    if (mark && (repeats === null || mark.kind !== repeats))
      throw new HoldError("PENDING", EARLIER_TRY);
  }

  /**
   * Signs, marks, sends and confirms. On success the mark stays: the caller settles it with `rev`
   * once the chain shows the result (`settle`). A refusal settles it here; an unknown fate keeps
   * it. Only the mark this call wrote is ever settled or renewed: a late answer must not clear
   * the mark of a charge that left meanwhile (review, 25 Dec).
   */
  async run(a: GuardedAction): Promise<{ hash: string; rev: number }> {
    const repeats = a.repeatable === true ? a.kind : null;
    this.refuse(a.key, a.figure, repeats);
    const wanted = a.wanted ?? (() => true);
    const own: { rev: number | null } = { rev: null };
    const isOwn = () => own.rev !== null && this.marks.isMarked(a.key, own.rev);
    const mark = () => {
      own.rev = this.marks.mark(a.key, { before: a.figure, kind: a.kind, ...a.note });
    };
    try {
      const res = await this.sender.send(async () => {
        const call = await a.sign();
        if (!wanted()) throw new HoldError("RELEASE_AGAIN", RELEASE_AGAIN);
        // Another tab may have sent one while the passkey prompt was open.
        if (!isOwn()) this.refuse(a.key, a.figure, repeats);
        mark();
        return call;
      }, a.signer);
      a.onSent?.(res.hash);
      await this.session.confirm(res.hash, res.status);
      return { hash: res.hash, rev: own.rev ?? 0 };
    } catch (e) {
      if (own.rev !== null && wanted() && isOwn()) {
        // Unknown: the wait counts from now. Refused: nothing is on its way. And nothing has to
        // wait for what may be sent again.
        if (mayHaveBeenSent(e) && repeats === null) mark();
        else this.settle(a.key, own.rev);
      }
      throw e;
    }
  }

  /** The chain shows the result, or refused it; `rev`: of this mark only. */
  settle(key: string, rev?: number): void {
    this.marks.settle(key, rev);
  }
}
