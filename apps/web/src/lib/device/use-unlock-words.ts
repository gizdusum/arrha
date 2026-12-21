"use client";

import { useSyncExternalStore } from "react";
import { NEUTRAL_UNLOCK, platformOf, unlockWords, type UnlockWords } from "./unlock-words";

const noSubscribe = () => () => undefined;

function read(): UnlockWords {
  return unlockWords(platformOf(navigator.userAgent, navigator.maxTouchPoints));
}

/**
 * The unlock words for this device. The server and the first client render use the neutral
 * words (no hydration mismatch); the device's own words follow at once.
 */
export function useUnlockWords(): UnlockWords {
  return useSyncExternalStore(noSubscribe, read, () => NEUTRAL_UNLOCK);
}
