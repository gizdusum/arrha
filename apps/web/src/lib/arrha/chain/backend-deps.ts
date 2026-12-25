/** What the smart-account backend needs from the outside; tests pass fakes. */
import type { MerchantSigner, SignedCall } from "../types.ts";
import type { LedgerClock } from "./ledger-time.ts";
import type { KeyValueStore } from "./local-store.ts";
import type { ScanReads } from "./merchant-scan.ts";
import type { ChainHold, HoldStepEvent, OutgoingTransferEvent } from "./reader.ts";
import type { CallSender } from "./send.ts";
import type { HoldVerifier } from "./verify.ts";

/** The chain access the backend uses (`ChainReader` implements it). */
export interface BackendReads extends ScanReads {
  readonly cfg: { policyId: string; token: string };
  ledgerClock(): Promise<LedgerClock>;
  confirmTransaction(hash: string, timeoutMs?: number): Promise<void>;
  balance(account: string): Promise<bigint>;
  heldTotal(account: string): Promise<bigint>;
  getHolds(account: string): Promise<ChainHold[]>;
  getHold(account: string, ruleId: number): Promise<ChainHold | null>;
  outgoingTransfers(
    account: string,
    startLedger: number,
  ): Promise<{
    transfers: OutgoingTransferEvent[];
    captureTxs: string[];
    steps: HoldStepEvent[];
    latestLedger: number;
  }>;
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
  /** Sends signed calls through the relay, with the SDK's same-ledger retry. */
  sender: CallSender;
  store: KeyValueStore | null;
  now?: () => Date;
  /** Tests replace it. */
  sleep?: (ms: number) => Promise<void>;
}
