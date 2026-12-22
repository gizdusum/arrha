/**
 * The words and states of an on-chain action, without React, so they can be unit tested.
 * `ChainProgress` (chain-progress.tsx) renders them; pages use `chainButtonLabel` on the button
 * that started the action. docs/brand.md, "ChainProgress", is the contract.
 */

import { en, msg, type T } from "../../lib/i18n/translate.ts";

/** Neutral unlock words for a device we cannot tell: names both iPhone's and Android's way. */
export const DEFAULT_UNLOCK = msg("Face ID or fingerprint");

/** One action's lifecycle. `idle` renders nothing. */
export type ChainStep = "idle" | "signing" | "submitted" | "confirming" | "confirmed" | "failed";

/** Who signs: the guest's passkey, the merchant's demo key in the browser, or nobody (mock). */
export type ChainSigner = "passkey" | "merchant-key" | "mock";

/** The three visible stages. `submitted` and `confirming` both live in stage 2 and 3. */
export type StageState = "pending" | "active" | "done" | "failed";

export interface Stage {
  label: string;
  state: StageState;
}

const ORDER: Record<Exclude<ChainStep, "idle" | "failed">, number> = {
  signing: 0,
  submitted: 1,
  confirming: 2,
  confirmed: 3,
};

/**
 * Stage list for a step. `failedAt` says which stage failed (default: the signing stage when no
 * hash is known, else the confirming stage); stages before it are done.
 *
 * `mock` (default: the signer is "mock") switches to the mock backend's words: nothing is sent to
 * Stellar, so no stage may claim a submission or a confirmation on chain.
 */
export function chainStages(
  step: ChainStep,
  signer: ChainSigner,
  failedAt?: 0 | 1 | 2,
  mock: boolean = signer === "mock",
  /** How this device unlocks a passkey (lib/device/unlock-words.ts, `short`). */
  unlock: string = DEFAULT_UNLOCK,
  t: T = en,
): Stage[] {
  // Everyday words (beta UX phase 1): the guest approves with the device's own unlock (Face ID
  // on an iPhone, fingerprint on Android), then it is sent and confirmed. "Stellar testnet" and
  // the ledger stay behind the "Proof" fold.
  const first =
    signer === "passkey"
      ? t("Approve with {unlock}", { unlock: t(unlock) })
      : signer === "mock"
        ? t("Prepare")
        : t("Sign##stage");
  const labels = mock
    ? [first, t("Save in this browser"), t("Update the demo")]
    : [first, t("Sending"), t("Confirmed")];
  if (step === "idle") return labels.map((label) => ({ label, state: "pending" }));
  if (step === "failed") {
    const at = failedAt ?? 0;
    return labels.map((label, i) => ({
      label,
      state: i < at ? "done" : i === at ? "failed" : "pending",
    }));
  }
  const pos = ORDER[step];
  return labels.map((label, i) => ({
    label,
    state: i < pos ? "done" : i === pos ? "active" : "pending",
  }));
}

/** The label of the button that started the action, for each step. */
export function chainButtonLabel(
  step: ChainStep,
  idleLabel: string,
  signer: ChainSigner,
  mock: boolean = signer === "mock",
  /** How this device unlocks a passkey (lib/device/unlock-words.ts, `short`). */
  unlock: string = DEFAULT_UNLOCK,
  t: T = en,
): string {
  switch (step) {
    case "signing":
      if (signer === "passkey") return t("Waiting for {unlock}…", { unlock: t(unlock) });
      return mock ? t("Preparing…") : t("Signing…");
    case "submitted":
      return mock ? t("Saving…") : t("Sending…");
    case "confirming":
      return mock ? t("Updating…") : t("Confirming…");
    case "failed":
      return t("Try again");
    case "idle":
    case "confirmed":
      return idleLabel;
  }
}

/** True while the action runs: the button and conflicting actions are disabled. */
export const chainBusy = (step: ChainStep): boolean =>
  step === "signing" || step === "submitted" || step === "confirming";

export interface ChainStatusInput {
  step: ChainStep;
  signer: ChainSigner;
  /** For `confirmed`: the outcome sentence, usually from `receiptText`. */
  outcome?: string | undefined;
  /** For `failed`: what happened, in plain words. */
  error?: string | undefined;
  /** For `failed`: whether money moved. Default "Nothing moved." */
  moved?: string | undefined;
  /** The passkey prompt was dismissed: not an error, nothing was signed. */
  cancelled?: boolean | undefined;
  /** Mock backend: never mention Stellar or the chain. Default: the signer is "mock". */
  mock?: boolean | undefined;
}

/** The one sentence for the status line and the live region. Empty for `idle`. */
export function chainStatus(
  { step, signer, outcome, error, moved, cancelled, mock = signer === "mock" }: ChainStatusInput,
  t: T = en,
): string {
  switch (step) {
    case "idle":
      return "";
    case "signing":
      if (signer === "passkey") {
        return t("Approve on this device with Face ID, your fingerprint or your screen lock.");
      }
      if (signer === "mock") return t("Preparing the mock action.");
      return t("Signing with this desk's demo key.");
    case "submitted":
      return mock
        ? t("Saving in this browser (offline demo).")
        : t("Sending. This takes about 5 seconds.");
    case "confirming":
      return mock ? t("Updating the demo.") : t("Almost done, confirming (a few seconds).");
    case "confirmed":
      return outcome !== undefined
        ? t.message(outcome)
        : mock
          ? t("Done in the offline demo.")
          : t("Confirmed.");
    case "failed":
      if (cancelled) return t("Approval cancelled. Nothing was signed.");
      return `${t.message(error ?? msg("The action did not go through."))} ${t.message(moved ?? msg("Nothing moved."))}`;
  }
}
