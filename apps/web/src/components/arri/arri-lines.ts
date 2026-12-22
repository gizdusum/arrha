/**
 * What Arri says while the network works (arri-work-ghost.tsx). One plain data module: every line
 * is a whole sentence in a plain string, short enough for one or two lines in a small bubble.
 *
 * The rules: cheerful and silly, never a promise. A line must be true, or an obvious joke, at any
 * moment of the wait; what really happens is said by the page under Arri (ChainProgress).
 */

import { msg } from "../../lib/i18n/translate.ts";

/** The kinds of action Arri works on. */
export type ArriWorkKind =
  | "create"
  | "connect"
  | "approve"
  | "send"
  | "topup"
  | "remove"
  | "charge"
  | "release"
  | "setup"
  | "request"
  | "settle";

/** Three lines per kind of action; the first is what Arri is doing. */
export const ARRI_LINES: Record<ArriWorkKind, readonly [string, string, string]> = {
  create: [
    msg("Arri is building your wallet!"),
    msg("Arri is sewing on the pockets…"),
    msg("Arri is testing the zip. It zips!"),
  ],
  connect: [
    msg("Arri is looking for your wallet!"),
    msg("Not under the sofa. Arri keeps looking…"),
    msg("Arri never forgets a wallet."),
  ],
  approve: [
    msg("Arri is on it!"),
    msg("Arri is putting a ribbon on your hold…"),
    msg("Your money stays home. Arri likes that."),
  ],
  send: [
    msg("Arri is running with your dollars!"),
    msg("Arri is holding them very tight…"),
    msg("Arri knows a shortcut."),
  ],
  topup: [
    msg("Arri is fetching test dollars!"),
    msg("Arri is shaking the piggy bank…"),
    msg("Careful, Arri is carrying a big pile."),
  ],
  remove: [
    msg("Arri is tidying up!"),
    msg("Sweep, sweep, sweep…"),
    msg("Arri found a sock. Not yours? Fine."),
  ],
  charge: [
    msg("Arri is ringing up the bill!"),
    msg("Arri is counting twice, to be sure…"),
    msg("Arri is good at sums. Five fingers help."),
  ],
  release: [
    msg("Arri is letting the money go!"),
    msg("Fly home, little dollars!"),
    msg("Arri is waving them goodbye…"),
  ],
  setup: [
    msg("Arri is opening the front desk!"),
    msg("Arri is polishing the little bell…"),
    msg("Ding! Arri had to try it."),
  ],
  request: [
    msg("Arri is carrying your request!"),
    msg("Arri is taking the stairs, two at a time…"),
    msg("Knock, knock. Arri is very polite."),
  ],
  settle: [
    msg("Arri is bringing the payment over!"),
    msg("Arri is holding it very tight…"),
    msg("Arri knows a shortcut."),
  ],
};

/** Between them, on every action. The last one is held until the wait ends or turns slow. */
export const ARRI_SHARED: readonly [string, string, string, string] = [
  msg("Arri is hungry but still working…"),
  msg("Arri will finish this fast!"),
  msg("One star, five points, zero breaks."),
  msg("Almost there…"),
];

/**
 * After 25 s, calm and honest: the network is slow. "Nothing is charged" only where that is true;
 * where money is moving, the line asks not to do it twice instead.
 */
export const ARRI_SLOW: Record<ArriWorkKind, string> = {
  create: msg("Still working. The network is slow right now. Nothing is charged."),
  connect: msg("Still working. The network is slow right now. Nothing is charged."),
  approve: msg("Still working. The network is slow right now. Approving takes no money."),
  send: msg("Still working. The network is slow right now. No need to send it again."),
  topup: msg("Still working. The network is slow right now. Nothing is charged."),
  remove: msg("Still working. The network is slow right now. Nothing is charged."),
  charge: msg("Still working. The network is slow right now. No need to charge again."),
  release: msg("Still working. The network is slow right now. Nothing is charged."),
  setup: msg("Still working. The network is slow right now. Nothing is charged."),
  request: msg("Still working. The network is slow right now. Nothing is charged."),
  settle: msg("Still working. The network is slow right now. No need to send it again."),
};

/** The happy beat, once the action worked. */
export const ARRI_DONE: Record<ArriWorkKind, string> = {
  create: msg("Your wallet is ready!"),
  connect: msg("Found it. Welcome back!"),
  approve: msg("Done! It is on hold."),
  send: msg("Sent!"),
  topup: msg("Test dollars, coming up!"),
  remove: msg("All tidy!"),
  charge: msg("Charged. Well done!"),
  release: msg("Released!"),
  setup: msg("The desk is open!"),
  request: msg("The request is ready!"),
  settle: msg("Sent!"),
};

/** Nothing shows for a wait shorter than this: a flash is worse than nothing. */
export const ARRI_DELAY_MS = 350;
/** One line per 3 s. */
export const ARRI_STEP_MS = 3_000;
/** From here on, the calm line about the slow network. */
export const ARRI_SLOW_MS = 25_000;
/** The happy beat, its fade included. The result is on the page under it from the start. */
export const ARRI_DONE_MS = 650;

/** The order of the lines for one kind: its own and the shared ones, in turns. */
export function arriScript(kind: ArriWorkKind): readonly string[] {
  const [a, b, c] = ARRI_LINES[kind];
  const [hungry, fast, busy, almost] = ARRI_SHARED;
  return [a, hungry, b, fast, c, busy, almost];
}

/** Arri's line after this much waiting on the network (never counting the passkey prompt). */
export function arriLine(kind: ArriWorkKind, elapsedMs: number): string {
  if (elapsedMs >= ARRI_SLOW_MS) return ARRI_SLOW[kind];
  const lines = arriScript(kind);
  const i = Math.min(Math.floor(Math.max(0, elapsedMs) / ARRI_STEP_MS), lines.length - 1);
  return lines[i] ?? "";
}
