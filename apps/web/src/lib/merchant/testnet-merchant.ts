/**
 * The testnet merchant: a G-address key made in this browser and kept in its localStorage
 * ("demo merchant key"). It signs captures and releases as the hold rule's `Delegated` signer.
 * Testnet only; there is no merchant sign-in yet (docs/LIMITATIONS.md).
 *
 * This module pulls in the Stellar SDK, so `use-merchant.ts` loads it only through `import()`
 * and only on the smart-account backend. Client-only.
 */
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { getChainReader } from "@/lib/arrha/chain/instances";
import {
  keypairMerchantSigner,
  merchantReady,
  accountSequence,
  lookupPayment,
  prepareUsdcPayment,
  submitPayment,
  setupMerchantAccount,
} from "@/lib/arrha/chain/merchant";
import type { PreparedPayment } from "@/lib/arrha/chain/merchant";
import type { TxLookup } from "@/lib/arrha/chain/payment";
import { config } from "@/lib/arrha/config";
import type { MerchantSigner } from "@/lib/arrha/types";

const KEY = "arrha.demo-merchant-key.v1";

export interface TestnetMerchant {
  address: string;
  signer: MerchantSigner;
  /** Whether the account exists and can receive the held token. */
  checkReady(): Promise<boolean>;
  /** Prepares the account to receive captures (`setupMerchantAccount`). */
  setup(): Promise<void>;
  /** This desk's own USDC balance. */
  usdcBalance(): Promise<bigint>;
  /** Whether `address` can receive USDC (has the trustline). */
  canReceiveUsdc(address: string): Promise<boolean>;
  /** Signs (does not send) a payment of the desk's own USDC to `to` (Fystack settlement). */
  prepareUsdc(to: string, amount: bigint, memo: string | null): Promise<PreparedPayment>;
  /** Sends a prepared payment (`submitPayment`). */
  submitUsdc(xdr: string): Promise<"accepted" | "rejected">;
  /** One look at a payment by hash. */
  lookupUsdc(hash: string): Promise<TxLookup>;
  /** This desk account's current sequence number. */
  sequence(): Promise<string>;
}

function loadOrCreateKey(): Keypair {
  const saved = window.localStorage.getItem(KEY);
  if (saved && StrKey.isValidEd25519SecretSeed(saved)) return Keypair.fromSecret(saved);
  const kp = Keypair.random();
  window.localStorage.setItem(KEY, kp.secret());
  return kp;
}

/** Beta usage: one desk set up under this browser's beta code (no-op without the gate). */
function countDeskSetUp(): void {
  void fetch("/api/beta/event", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ event: "desk" }),
  }).catch(() => undefined);
}

let cached: TestnetMerchant | null = null;

/** This browser's testnet merchant, created on first use. */
export function testnetMerchant(): TestnetMerchant {
  if (cached) return cached;
  const kp = loadOrCreateKey();
  cached = {
    address: kp.publicKey(),
    signer: keypairMerchantSigner(kp, config.networkPassphrase),
    checkReady: () => merchantReady(getChainReader(), kp.publicKey(), config.usdcAsset),
    setup: () => setupMerchantAccount(getChainReader(), kp, config.usdcAsset).then(countDeskSetUp),
    usdcBalance: () => getChainReader().balance(kp.publicKey()),
    canReceiveUsdc: (address) => merchantReady(getChainReader(), address, config.usdcAsset),
    prepareUsdc: (to, amount, memo) =>
      prepareUsdcPayment(getChainReader(), kp, config.usdcAsset, to, amount, memo),
    submitUsdc: (xdr) => submitPayment(getChainReader(), xdr),
    lookupUsdc: (hash) => lookupPayment(getChainReader(), hash),
    sequence: () => accountSequence(getChainReader(), kp.publicKey()),
  };
  return cached;
}
