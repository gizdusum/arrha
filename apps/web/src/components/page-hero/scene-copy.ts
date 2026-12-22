import { msg } from "@/lib/i18n/translate.ts";
import type { SceneName } from "./scenes";

/**
 * Each subpage hero's kinetic word (one per page, the word its Arri mode acts on; scroll system
 * v2). Decorative: the page's own heading and lede carry the meaning, so it is hidden from
 * assistive technology.
 */
export const SCENE_COPY: Record<SceneName, { word: string }> = {
  explaining: {
    word: msg("Approve."),
  },
  guarding: { word: msg("Never more.") },
  inspecting: {
    word: msg("On chain."),
  },
  building: { word: msg("Build.") },
  stargazing: {
    word: msg("Next."),
  },
  posing: { word: msg("Arrha.") },
  reading: {
    word: msg("Yours."),
  },
  signing: { word: msg("Agreed.") },
  lost: { word: msg("Lost.") },
  choosing: { word: msg("Choose.") },
};
