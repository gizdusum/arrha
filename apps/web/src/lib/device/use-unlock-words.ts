"use client";

import { useMemo, useSyncExternalStore } from "react";
import { useT } from "@/lib/i18n/client";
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
  const t = useT();
  const { platform } = useSyncExternalStore(noSubscribe, read, () => NEUTRAL_UNLOCK);
  return useMemo(() => unlockWords(platform, t), [platform, t]);
}
