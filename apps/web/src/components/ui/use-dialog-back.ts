"use client";

import { useEffect, useRef, type RefObject } from "react";

/** Marks the history entry an open dialog adds; its value names the dialog's one opening. */
const KEY = "arrhaDialog";
const live = new Set<string>();
/** Events one dialog's hook already answered: a page has several dialogs. */
const answered = new WeakSet<Event>();
let opened = 0;

const entryOf = (state: unknown): string | null => {
  const v = typeof state === "object" && state !== null ? (state as Record<string, unknown>) : {};
  return typeof v[KEY] === "string" ? v[KEY] : null;
};

/** Once a dialog's entry is gone, the reader's next tap or key gives the page's own entry its
 * scroll restoration back: by then the browser is done with the step back. */
function giveRestorationBack(): void {
  const events = ["pointerdown", "keydown"] as const;
  const reset = () => {
    if (entryOf(window.history.state) !== null) return;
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

    const sync = () => {
      if (dialog.open && entry === null) {
        entry = `${String(Date.now())}-${String(++opened)}`;
        live.add(entry);
        following = false;
        if (!dialog.querySelector('a[href]:not([target="_blank"])')) {
          window.history.scrollRestoration = "manual";
          giveRestorationBack();
        }
        window.history.pushState({ [KEY]: entry }, "");
      } else if (!dialog.open && entry !== null) {
        const mine = entryOf(window.history.state) === entry;
        live.delete(entry);
        entry = null;
        if (mine && !following) window.history.back();
      }
    };
    const onPop = (e: PopStateEvent) => {
      if (entry === null) {
        // An entry whose dialog is gone: step over it.
        const left = entryOf(e.state);
        if (left === null || live.has(left) || answered.has(e)) return;
        answered.add(e);
        window.history.back();
        return;
      }
      if (entryOf(e.state) === entry) return;
      if (busyRef.current) {
        // Forward, not a new entry: Chrome's back button skips past entries added without a tap.
        window.history.forward();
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
      if (entry === null) return;
      // Gone from the page while open (the approval landed): the entry goes with it, unless the
      // page itself changed.
      live.delete(entry);
      if (entryOf(window.history.state) === entry && !following) window.history.back();
    };
  }, [ref]);
}
