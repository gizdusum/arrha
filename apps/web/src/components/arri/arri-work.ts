/**
 * Which network action Arri is working on (arri-work-ghost.tsx draws it). The code that runs an
 * action says so here: `beginArriWork("charge")` when it is with the network, then `done()`,
 * `fail()` or `stop()` when it ends. It lives outside React because the screen that started an
 * action is often gone before the answer comes (a charge replaces the charge screen).
 *
 * While the device's passkey prompt is open nothing may cover it, so `openPasskeyPrompt()` hides
 * Arri until its returned function is called, whatever else is running.
 */
import { ARRI_DELAY_MS, type ArriWorkKind } from "./arri-lines.ts";

export interface ArriWork {
  id: number;
  kind: ArriWorkKind;
  /** When the network started on it: the lines and the slow note count from here. */
  since: number;
  /** Read the first line out once: for actions whose page has no status of its own. */
  say: boolean;
}

export interface ArriWorkState {
  /** What Arri is working on: the newest running action, or null (also under a passkey prompt). */
  current: ArriWork | null;
  /** The action that just worked, for the happy beat; the drawing clears it (`endArriBeat`). */
  finished: ArriWork | null;
}

export interface ArriWorkHandle {
  /** It worked: a short happy beat, if Arri was on screen. */
  done: () => void;
  /** It failed: Arri leaves at once, so the error is never covered. */
  fail: () => void;
  /** It ended without a result to be happy about: Arri leaves at once. */
  stop: () => void;
}

const NONE: ArriWorkState = { current: null, finished: null };

let running: readonly ArriWork[] = [];
let prompts = 0;
let nextId = 1;
let state: ArriWorkState = NONE;
const listeners = new Set<() => void>();

function publish(finished: ArriWork | null) {
  const current = prompts > 0 ? null : (running.at(-1) ?? null);
  if (current === state.current && finished === state.finished) return;
  state = current === null && finished === null ? NONE : { current, finished };
  for (const l of listeners) l();
}

export function beginArriWork(kind: ArriWorkKind, opts: { say?: boolean } = {}): ArriWorkHandle {
  const work: ArriWork = { id: nextId++, kind, since: Date.now(), say: opts.say ?? false };
  running = [...running, work];
  publish(null);
  const end = (happy: boolean) => {
    if (!running.includes(work)) return; // ended already, or the page changed
    const seen = state.current === work && Date.now() - work.since >= ARRI_DELAY_MS;
    running = running.filter((w) => w !== work);
    publish(happy && seen && running.length === 0 ? work : null);
  };
  return {
    done: () => {
      end(true);
    },
    fail: () => {
      end(false);
    },
    stop: () => {
      end(false);
    },
  };
}

/** The device's passkey prompt is about to open. Call the result once it is gone. */
export function openPasskeyPrompt(): () => void {
  let open = true;
  prompts += 1;
  publish(null);
  return () => {
    if (!open) return;
    open = false;
    prompts -= 1;
    publish(null);
  };
}

/** The happy beat is over. */
export function endArriBeat(): void {
  if (state.finished) publish(null);
}

/** The visitor went to another page: Arri does not follow with an action of the last one. */
export function clearArriWork(): void {
  running = [];
  publish(null);
}

export function readArriWork(): ArriWorkState {
  return state;
}

export function readServerArriWork(): ArriWorkState {
  return NONE;
}

export function subscribeArriWork(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
