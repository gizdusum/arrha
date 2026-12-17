/**
 * The words and states of an on-chain action, without React, so they can be unit tested.
 * `ChainProgress` (chain-progress.tsx) renders them; pages use `chainButtonLabel` on the button
 * that started the action. docs/brand.md, "ChainProgress", is the contract.
 */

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
 */
export function chainStages(step: ChainStep, signer: ChainSigner, failedAt?: 0 | 1 | 2): Stage[] {
  const labels = [
    signer === "passkey" ? "Approve with passkey" : signer === "mock" ? "Prepare" : "Sign",
    "Submit to Stellar testnet",
    "Confirm on chain",
  ];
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
export function chainButtonLabel(step: ChainStep, idleLabel: string, signer: ChainSigner): string {
  switch (step) {
    case "signing":
      return signer === "passkey" ? "Confirm with passkey…" : "Signing…";
    case "submitted":
      return "Submitting…";
    case "confirming":
      return "Confirming…";
    case "failed":
      return "Try again";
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
}

/** The one sentence for the status line and the live region. Empty for `idle`. */
export function chainStatus({
  step,
  signer,
  outcome,
  error,
  moved,
  cancelled,
}: ChainStatusInput): string {
  switch (step) {
    case "idle":
      return "";
    case "signing":
      if (signer === "passkey") return "Approve on this device with Face ID, Touch ID or your PIN.";
      if (signer === "mock") return "Preparing the mock action.";
      return "Signing with the merchant key in this browser.";
    case "submitted":
      return "Sent to Stellar testnet. Waiting for the next ledger.";
    case "confirming":
      return "Confirming on chain (about 5 seconds).";
    case "confirmed":
      return outcome ?? "Confirmed on chain.";
    case "failed":
      if (cancelled) return "Approval cancelled. Nothing was signed.";
      return `${error ?? "The action did not go through."} ${moved ?? "Nothing moved."}`;
  }
}
