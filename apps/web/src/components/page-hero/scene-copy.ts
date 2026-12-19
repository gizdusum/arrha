import type { SceneName } from "./scenes";

/**
 * Each subpage hero's kinetic word (one per page, the word its Arri mode acts on; scroll system
 * v2). Decorative: the page's own heading and lede carry the meaning, so it is hidden from
 * assistive technology.
 */
export const SCENE_COPY: Record<SceneName, { word: string }> = {
  explaining: {
    word: "Approve.",
  },
  guarding: { word: "Never more." },
  inspecting: {
    word: "On chain.",
  },
  building: { word: "Build." },
  stargazing: {
    word: "Next.",
  },
  posing: { word: "Arrha." },
  reading: {
    word: "Yours.",
  },
  signing: { word: "Agreed." },
  lost: { word: "Lost." },
  choosing: { word: "Choose." },
};
