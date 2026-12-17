/** What the smart-account backend needs from the outside; tests pass fakes. */
import type { MerchantSigner } from "../types.ts";
import type { LedgerClock } from "./ledger-time.ts";
import type { KeyValueStore } from "./local-store.ts";
import type { SignedCall } from "./merchant.ts";
import type { ScanReads } from "./merchant-scan.ts";
import type { ChainHold } from "./reader.ts";
import type { RelayResult } from "./relay-client.ts";
import type { HoldVerifier } from "./verify.ts";

/** The chain access the backend uses (`ChainReader` implements it). */
export interface BackendReads extends ScanReads {
  readonly cfg: { policyId: string; token: string };
  ledgerClock(): Promise<LedgerClock>;
  confirmTransaction(hash: string): Promise<void>;
  balance(account: string): Promise<bigint>;
  heldTotal(account: string): Promise<bigint>;
  getHolds(account: string): Promise<ChainHold[]>;
  getHold(account: string, ruleId: number): Promise<ChainHold | null>;
}

export interface BackendDeps {
  reads: BackendReads;
  verifier: HoldVerifier;
  merchantCalls: {
    capture(
      signer: MerchantSigner,
      account: string,
      ruleId: number,
      amount: bigint,
    ): Promise<SignedCall>;
    release(signer: MerchantSigner, account: string, ruleId: number): Promise<SignedCall>;
  };
  relay: { submit(func: string, auth: string[]): Promise<RelayResult> };
  store: KeyValueStore | null;
  now?: () => Date;
  waitForNextLedger: () => Promise<void>;
}
