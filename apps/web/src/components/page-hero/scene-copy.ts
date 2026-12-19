import type { SceneName } from "./scenes";

/**
 * Each subpage hero's kinetic word (one per page, the word its Arri mode acts on; scroll system
 * v2) and the line on its glass card. Decorative: the page's own heading and lede carry the
 * meaning, so both are hidden from assistive technology.
 */
export const SCENE_COPY: Record<SceneName, { word: string; card: string; label: string }> = {
  explaining: {
    word: "Approve.",
    label: "The guest",
    card: "Approves with a passkey. Nothing moves yet.",
  },
  guarding: { word: "Never more.", label: "The contract", card: "Refuses 141 when 140 is left." },
  inspecting: {
    word: "On chain.",
    label: "Every row",
    card: "Opens its transaction on stellar.expert.",
  },
  building: { word: "Build.", label: "The SDK", card: "verifyHold, then buildCapture(140n)." },
  stargazing: {
    word: "Next.",
    label: "Next up",
    card: "A professional audit, before any mainnet.",
  },
  posing: { word: "Arrha.", label: "The seal", card: "Two piers and the pledge between them." },
  reading: {
    word: "Yours.",
    label: "Your data",
    card: "Kept in your browser, without tracking or ads.",
  },
  signing: { word: "Agreed.", label: "In short", card: "Testnet only. Test USDC has no value." },
  lost: { word: "Lost.", label: "Nothing moved", card: "Nothing was held or charged." },
  choosing: { word: "Choose.", label: "Two roles", card: "Run the front desk, or be the guest." },
};
