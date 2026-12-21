"use client";

import { useSyncExternalStore } from "react";
import { parseStory, type StoryState } from "./story";

/**
 * The guided demo's state, in this tab's session storage: a story belongs to the tab that runs
 * it (and to the guest's phone frame inside it, same origin), never to another tab.
 */
const KEY = "arrha.story";
const EVENT = "arrha-story";

function read(): string | null {
  try {
    return window.sessionStorage.getItem(KEY);
  } catch {
    return null;
  }
}

function subscribe(cb: () => void) {
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || e.key === KEY) cb();
  };
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener("storage", onStorage);
  };
}

export function saveStory(s: StoryState | null) {
  try {
    if (s) window.sessionStorage.setItem(KEY, JSON.stringify(s));
    else window.sessionStorage.removeItem(KEY);
  } catch {
    // Private mode without storage: the story still runs, it just does not survive a reload.
  }
  window.dispatchEvent(new Event(EVENT));
  // The guest's phone frame on a wide screen is a second window on the same storage.
  try {
    document.querySelectorAll("iframe").forEach((f) => {
      f.contentWindow?.dispatchEvent(new Event(EVENT));
    });
    if (window.parent !== window) window.parent.dispatchEvent(new Event(EVENT));
  } catch {
    // Not same origin: nothing to tell.
  }
}

/** The story in this tab, or null. null on the server and the first client render. */
export function useStory(): StoryState | null {
  const raw = useSyncExternalStore(subscribe, read, () => null);
  return parseStory(raw);
}

/** True inside the guest's phone frame on the wide-screen story page. */
export function inStoryFrame(): boolean {
  try {
    return window.parent !== window && window.parent.location.pathname === "/app/demo";
  } catch {
    return false;
  }
}
