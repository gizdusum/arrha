/**
 * Merchant-side hold verification: before the console shows a hold as valid (or lets the
 * merchant capture), it checks chain state, because `get_hold`, `held_total` and
 * `hold_created` events are self-reported by the account and prove nothing on their own.
 *
 * SEAM: `packages/sdk` will ship `verifyHold`. Until it lands, {@link ChainHoldVerifier}
 * implements the same four checks (docs/threat-model.md, "What a merchant must check before
 * trusting a hold") behind the small {@link HoldVerifier} interface, so swapping it for the
 * SDK's is a one-line change in `smart-account-backend.ts`.
 */
import { type ChainHold, type ContextRule, chainHoldStatus } from "./reader.ts";

/** Smart Account Kit 0.11.1 account wasm: the only account code Arrha trusts. */
export const KIT_ACCOUNT_WASM_HASH =
  "c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1";

export interface VerifyHoldInput {
  account: string;
  ruleId: number;
  merchant: string;
  token: string;
  policyId: string;
  /** If set, the hold must be for exactly this amount. */
  amount?: bigint;
}

export type VerifyFailure =
  | "NOT_KIT_ACCOUNT"
  | "NO_GUARD"
  | "GUARD_TOKEN"
  | "RULE_MISMATCH"
  | "NO_HOLD"
  | "HOLD_MISMATCH"
  | "HOLD_NOT_ACTIVE"
  | "READ_FAILED";

export type VerifyHoldResult =
  { ok: true; hold: ChainHold } | { ok: false; reason: VerifyFailure; detail: string };

/** What the merchant console needs. The SDK's `verifyHold` will implement it. */
export interface HoldVerifier {
  verifyHold(input: VerifyHoldInput): Promise<VerifyHoldResult>;
}

/** The chain reads the checks use (a subset of `ChainReader`, so tests can fake it). */
export interface VerifierReads {
  latestLedger(): Promise<number>;
  contractWasmHash(contract: string): Promise<string | null>;
  contextRule(account: string, ruleId: number): Promise<ContextRule>;
  guardedToken(account: string): Promise<string | null>;
  getHold(account: string, ruleId: number): Promise<ChainHold | null>;
}

const fail = (reason: VerifyFailure, detail: string): VerifyHoldResult => ({
  ok: false,
  reason,
  detail,
});

/** Interim implementation of the four merchant checks. Read-only; no signatures. */
export class ChainHoldVerifier implements HoldVerifier {
  private readonly reads: VerifierReads;

  constructor(reads: VerifierReads) {
    this.reads = reads;
  }

  async verifyHold(input: VerifyHoldInput): Promise<VerifyHoldResult> {
    try {
      return await this.check(input);
    } catch (e) {
      return fail("READ_FAILED", e instanceof Error ? e.message : "chain read failed");
    }
  }

  private async check(i: VerifyHoldInput): Promise<VerifyHoldResult> {
    // 1. The account runs the kit's account wasm.
    const wasm = await this.reads.contractWasmHash(i.account);
    if (wasm !== KIT_ACCOUNT_WASM_HASH) {
      return fail("NOT_KIT_ACCOUNT", "The payer's account does not run the expected wallet code.");
    }

    // 2. Rule 0 is the Default rule with the Arrha guard, on the held token.
    const rule0 = await this.reads.contextRule(i.account, 0);
    if (rule0.context_type[0] !== "Default" || !rule0.policies.includes(i.policyId)) {
      return fail("NO_GUARD", "The payer's account is not protected by the Arrha guard.");
    }
    if ((await this.reads.guardedToken(i.account)) !== i.token) {
      return fail("GUARD_TOKEN", "The Arrha guard protects a different token.");
    }

    // 4 (read first, 3 needs its valid_until). The policy's record of the hold.
    const hold = await this.reads.getHold(i.account, i.ruleId);
    if (!hold) return fail("NO_HOLD", "No hold is recorded for this rule.");
    if (hold.token !== i.token || hold.merchant !== i.merchant) {
      return fail("HOLD_MISMATCH", "The hold is for another token or merchant.");
    }
    if (i.amount !== undefined && hold.authorized !== i.amount) {
      return fail("HOLD_MISMATCH", "The hold amount differs from the request.");
    }

    // 3. The hold rule: CallContract(token), only Delegated(merchant), only the policy,
    //    expiring exactly when the hold does.
    const rule = await this.reads.contextRule(i.account, i.ruleId);
    const [kind, target] = rule.context_type;
    const [signer, ...otherSigners] = rule.signers;
    const [policy, ...otherPolicies] = rule.policies;
    if (
      kind !== "CallContract" ||
      target !== i.token ||
      signer?.[0] !== "Delegated" ||
      signer[1] !== i.merchant ||
      otherSigners.length > 0 ||
      policy !== i.policyId ||
      otherPolicies.length > 0 ||
      rule.valid_until !== hold.valid_until
    ) {
      return fail("RULE_MISMATCH", "The hold rule does not match an Arrha hold for this merchant.");
    }

    const status = chainHoldStatus(hold, await this.reads.latestLedger());
    if (status !== "active") return fail("HOLD_NOT_ACTIVE", `The hold is ${status}.`);
    return { ok: true, hold };
  }
}
