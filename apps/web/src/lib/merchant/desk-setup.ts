/**
 * Setting up the desk's test account, so that a reload in the middle of it never leaves the
 * merchant guessing (beta tester, 23 Dec). The desk key was always kept (`desk-key-store.ts`);
 * what was missing is the memory that a setup had begun. A mark in this tab's `sessionStorage`
 * holds the desk's public address, never the key, from the first tap until the account is ready.
 *
 * Pure: the network calls and the store are arguments, so node can test it. No Stellar SDK.
 */
export const SETUP_KEY = "arrha.desk-setup.v1";

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function attempt<T>(f: () => T): T | null {
  try {
    return f();
  } catch {
    return null; // Storage refused: the setup still runs, it just leaves no mark.
  }
}

/** Forgets that a setup had begun (leaving the beta). Never throws. */
export function clearSetupMark(session: Store | null): void {
  attempt(() => session?.removeItem(SETUP_KEY));
}

export interface DeskSetup {
  /** True when this page opened on a desk whose setup had begun on an earlier page. */
  readonly interrupted: boolean;
  /** Whether the account is ready. A setup that finished unseen is counted here. */
  check(): Promise<boolean>;
  /** Sets the account up. While one runs, every caller gets that same one. */
  setup(): Promise<void>;
  /** The setup under way in this page, if any. */
  running(): Promise<void> | null;
}

export function deskSetup(o: {
  address: string;
  session: Store | null;
  isReady: () => Promise<boolean>;
  create: () => Promise<void>;
  /** Told once per desk, when its account is first seen ready after a setup. */
  onDone: () => void;
}): DeskSetup {
  const marked = () => attempt(() => o.session?.getItem(SETUP_KEY)) === o.address;
  const interrupted = marked();
  let begun = interrupted;
  let running: Promise<void> | null = null;

  const finish = () => {
    if (!begun) return;
    begun = false;
    clearSetupMark(o.session);
    o.onDone();
  };
  const check = async () => {
    const ok = await o.isReady();
    if (ok) finish();
    return ok;
  };
  const run = async () => {
    begun = true;
    attempt(() => o.session?.setItem(SETUP_KEY, o.address));
    // An earlier try may have landed after its page was gone: nothing to do twice.
    if (await check().catch(() => false)) return;
    try {
      await o.create();
    } catch (e) {
      // The earlier try can also land during this one and make it fail; ready is what counts.
      if (await check().catch(() => false)) return;
      throw e;
    }
    finish();
  };

  return {
    interrupted,
    check,
    setup: () =>
      (running ??= run().finally(() => {
        running = null;
      })),
    running: () => running,
  };
}
