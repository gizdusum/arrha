/**
 * What Arri says while the network works (arri-work-ghost.tsx). One plain data module: every line
 * is a whole sentence in a plain string, short enough for one or two lines in a small bubble.
 *
 * The rules: cheerful and silly, never a promise. A line must be true, or an obvious joke, at any
 * moment of the wait; what really happens is said by the page under Arri (ChainProgress).
 */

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
    "Arri is building your wallet!",
    "Arri is sewing on the pockets…",
    "Arri is testing the zip. It zips!",
  ],
  connect: [
    "Arri is looking for your wallet!",
    "Not under the sofa. Arri keeps looking…",
    "Arri never forgets a wallet.",
  ],
  approve: [
    "Arri is on it!",
    "Arri is putting a ribbon on your hold…",
    "Your money stays home. Arri likes that.",
  ],
  send: [
    "Arri is running with your dollars!",
    "Arri is holding them very tight…",
    "Arri knows a shortcut.",
  ],
  topup: [
    "Arri is fetching test dollars!",
    "Arri is shaking the piggy bank…",
    "Careful, Arri is carrying a big pile.",
  ],
  remove: ["Arri is tidying up!", "Sweep, sweep, sweep…", "Arri found a sock. Not yours? Fine."],
  charge: [
    "Arri is ringing up the bill!",
    "Arri is counting twice, to be sure…",
    "Arri is good at sums. Five fingers help.",
  ],
  release: [
    "Arri is letting the money go!",
    "Fly home, little dollars!",
    "Arri is waving them goodbye…",
  ],
  setup: [
    "Arri is opening the front desk!",
    "Arri is polishing the little bell…",
    "Ding! Arri had to try it.",
  ],
  request: [
    "Arri is carrying your request!",
    "Arri is taking the stairs, two at a time…",
    "Knock, knock. Arri is very polite.",
  ],
  settle: [
    "Arri is bringing the payment over!",
    "Arri is holding it very tight…",
    "Arri knows a shortcut.",
  ],
};

/** Between them, on every action. The last one is held until the wait ends or turns slow. */
export const ARRI_SHARED: readonly [string, string, string, string] = [
  "Arri is hungry but still working…",
  "Arri will finish this fast!",
  "One star, five points, zero breaks.",
  "Almost there…",
];

/**
 * After 25 s, calm and honest: the network is slow. "Nothing is charged" only where that is true;
 * where money is moving, the line asks not to do it twice instead.
 */
export const ARRI_SLOW: Record<ArriWorkKind, string> = {
  create: "Still working. The network is slow right now. Nothing is charged.",
  connect: "Still working. The network is slow right now. Nothing is charged.",
  approve: "Still working. The network is slow right now. Approving takes no money.",
  send: "Still working. The network is slow right now. No need to send it again.",
  topup: "Still working. The network is slow right now. Nothing is charged.",
  remove: "Still working. The network is slow right now. Nothing is charged.",
  charge: "Still working. The network is slow right now. No need to charge again.",
  release: "Still working. The network is slow right now. Nothing is charged.",
  setup: "Still working. The network is slow right now. Nothing is charged.",
  request: "Still working. The network is slow right now. Nothing is charged.",
  settle: "Still working. The network is slow right now. No need to send it again.",
};

/** The happy beat, once the action worked. */
export const ARRI_DONE: Record<ArriWorkKind, string> = {
  create: "Your wallet is ready!",
  connect: "Found it. Welcome back!",
  approve: "Done! It is on hold.",
  send: "Sent!",
  topup: "Test dollars, coming up!",
  remove: "All tidy!",
  charge: "Charged. Well done!",
  release: "Released!",
  setup: "The desk is open!",
  request: "The request is ready!",
  settle: "Sent!",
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
