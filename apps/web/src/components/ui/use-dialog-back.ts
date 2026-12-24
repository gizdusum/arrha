"use client";

import { useEffect, useRef, type RefObject } from "react";

/** Marks the history entry an open dialog adds; its value names the dialog's one opening. */
const KEY = "arrhaDialog";
const live = new Set<string>();
/** Events one dialog's hook already saw, and those it answered: a page has several dialogs. */
const seen = new WeakSet<Event>();
const answered = new WeakSet<Event>();
let opened = 0;

/* A step in the history lands later than the call that asks for it. A dialog opened in between
 * would get its entry on top of one that is going away, and the landing would look to it like the
 * reader's back. So it waits here for the landing, which gives it its entry. */
type Enter = (how: "push" | "take over") => void;
const waiting = new Map<HTMLDialogElement, Enter>();
/** The entry our own step back is leaving, and the page our own step forward was asked on. */
let leaving: string | null = null;
let returning: string | null = null;

const entryOf = (state: unknown): string | null => {
  const v = typeof state === "object" && state !== null ? (state as Record<string, unknown>) : {};
  return typeof v[KEY] === "string" ? v[KEY] : null;
};

/** Takes a dialog's entry back. */
function leave(entry: string): void {
  leaving = entry;
  window.history.back();
}

/** Steps back onto the entry just left. Not a new entry: Chrome's back button skips past entries
 * added without a tap. */
function goForward(): void {
  returning = window.location.href;
  window.history.forward();
}

/** Is a step of ours still under way? Read from the page itself, so a step that a navigation
 * cancelled is never waited for. */
const underWay = (): boolean =>
  (leaving !== null && entryOf(window.history.state) === leaving) ||
  (returning === window.location.href && entryOf(window.history.state) === null);

/** A step landed. Dialogs waiting for it get their entry: on a closed dialog's entry the first
 * takes it over; on the page's own, step forward to the one just left. True if any waited. */
function land(state: unknown): boolean {
  leaving = null;
  returning = null;
  if (waiting.size === 0) return false;
  if (entryOf(state) === null) {
    for (const dialog of waiting.keys()) keepPlace(dialog);
    goForward();
  } else letIn(state);
  return true;
}

/** Gives every waiting dialog its entry, from where the page is now. */
function letIn(state: unknown): void {
  const at = entryOf(state);
  const all = [...waiting.values()];
  waiting.clear();
  all.forEach((enter, i) => {
    enter(i === 0 && at !== null && !live.has(at) ? "take over" : "push");
  });
}

/** Waits for the landing, but never for good: should a step end without one (the page came back
 * from the browser's cache, or another step replaced it), the reader's next tap or key does. */
function waitForLanding(dialog: HTMLDialogElement, enter: Enter): void {
  waiting.set(dialog, enter);
  const events = ["pageshow", "pointerdown", "keydown"] as const;
  const settle = () => {
    for (const e of events) window.removeEventListener(e, settle, true);
    if (waiting.size === 0) return;
    leaving = null;
    returning = null;
    letIn(window.history.state);
  };
  for (const e of events) window.addEventListener(e, settle, true);
}

/** The browser restores no scroll around this dialog, unless it has links of its own. */
function keepPlace(dialog: HTMLDialogElement): void {
  if (dialog.querySelector('a[href]:not([target="_blank"])')) return;
  window.history.scrollRestoration = "manual";
  giveRestorationBack();
}

/** Once a dialog's entry is gone, the reader's next tap or key gives the page's own entry its
 * scroll restoration back: by then the browser is done with the step back. */
function giveRestorationBack(): void {
  const events = ["pointerdown", "keydown"] as const;
  const reset = () => {
    if (entryOf(window.history.state) !== null || waiting.size > 0) return;
    for (const e of events) window.removeEventListener(e, reset, true);
    window.history.scrollRestoration = "auto";
  };
  for (const e of events) window.addEventListener(e, reset, true);
}

/**
 * Android's back (and the browser's) closes an open modal dialog instead of leaving the page
 * (Android test, 24 Dec). While the dialog is open the history has one more entry for the same
 * address; back lands on the page's own entry, and the dialog gets the `cancel` event Escape
 * gives it. Closed any other way, the extra entry is taken back.
 *
 * - `busy`: a passkey prompt or a submit is running. Back then does nothing: the page
 *   returns to the entry and the dialog stays, so nothing is lost or repeated.
 * - A link followed inside the dialog keeps the entry, because going back would undo the
 *   navigation; it is skipped when back reaches it later.
 *
 * Taking the entry back must not move the page. The browser restores the scroll of the entry it
 * lands on, and on iOS that met the page's own scroll to what replaced the dialog (the receipt of
 * an approval): Safari then drew the page at one place and took taps at another until it was
 * scrolled (iPhone test, 24 Dec). So the browser restores nothing here, except for a dialog with
 * links of its own (the menu): a reader who comes back from one expects the old place.
 *
 * Our own steps are asynchronous too: a dialog opened before one has landed waits for it, stays
 * open, and then has its own entry (24 Dec).
 *
 * It watches the dialog's `open` attribute, so pages open and close their dialogs as before.
 */
export function useDialogBack(ref: RefObject<HTMLDialogElement | null>, busy = false): void {
  const busyRef = useRef(busy);
  useEffect(() => {
    busyRef.current = busy;
  }, [busy]);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    let entry: string | null = null;
    let following = false;

    const enter: Enter = (how) => {
      entry = `${String(Date.now())}-${String(++opened)}`;
      live.add(entry);
      keepPlace(dialog);
      // With the page's own state: Next reloads the page on an entry without it, and adds it only
      // once the router runs, which is after an early tap.
      const page = window.history.state as Record<string, unknown> | null;
      const state = { ...page, [KEY]: entry };
      if (how === "push") window.history.pushState(state, "");
      else window.history.replaceState(state, "");
    };
    /** The dialog is closed or gone: so is its entry, unless a link in it was followed. */
    const exit = () => {
      waiting.delete(dialog);
      if (entry === null) return;
      const left = entry;
      live.delete(left);
      entry = null;
      if (entryOf(window.history.state) === left && !following) leave(left);
    };
    const sync = () => {
      if (!dialog.open) exit();
      else if (entry === null && !waiting.has(dialog)) {
        following = false;
        if (underWay()) waitForLanding(dialog, enter);
        else enter("push");
      }
    };
    const onPop = (e: PopStateEvent) => {
      if (!seen.has(e)) {
        seen.add(e);
        if (land(e.state)) answered.add(e);
      }
      if (answered.has(e)) return;
      if (entry === null) {
        // An entry whose dialog is gone: step over it.
        const left = entryOf(e.state);
        if (left === null || live.has(left)) return;
        answered.add(e);
        leave(left);
        return;
      }
      if (entryOf(e.state) === entry) return;
      if (busyRef.current) {
        goForward();
        return;
      }
      if (dialog.dispatchEvent(new Event("cancel", { cancelable: true }))) dialog.close();
    };
    const onFollow = (e: MouseEvent) => {
      const link = e.target instanceof Element ? e.target.closest("a[href]") : null;
      if (link && link.getAttribute("target") !== "_blank") following = true;
    };

    const watch = new MutationObserver(sync);
    watch.observe(dialog, { attributes: true, attributeFilter: ["open"] });
    dialog.addEventListener("click", onFollow, true);
    window.addEventListener("popstate", onPop);
    sync();
    return () => {
      watch.disconnect();
      dialog.removeEventListener("click", onFollow, true);
      window.removeEventListener("popstate", onPop);
      // Gone from the page while open (the approval landed): the entry goes with it.
      exit();
    };
  }, [ref]);
}
