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
  payUsdc,
  setupMerchantAccount,
} from "@/lib/arrha/chain/merchant";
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
  /** Pays `amount` of the desk's own USDC to `to` (Fystack settlement); returns the tx hash. */
  sendUsdc(to: string, amount: bigint, memo: string | null): Promise<string>;
}

function loadOrCreateKey(): Keypair {
  const saved = window.localStorage.getItem(KEY);
  if (saved && StrKey.isValidEd25519SecretSeed(saved)) return Keypair.fromSecret(saved);
  const kp = Keypair.random();
  window.localStorage.setItem(KEY, kp.secret());
  return kp;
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
    setup: () => setupMerchantAccount(getChainReader(), kp, config.usdcAsset),
    usdcBalance: () => getChainReader().balance(kp.publicKey()),
    canReceiveUsdc: (address) => merchantReady(getChainReader(), address, config.usdcAsset),
    sendUsdc: (to, amount, memo) =>
      payUsdc(getChainReader(), kp, config.usdcAsset, to, amount, memo),
  };
  return cached;
}
