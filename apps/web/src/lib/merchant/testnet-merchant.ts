/**
 * The testnet merchant: a G-address key made in this tab and kept in its sessionStorage
 * ("demo merchant key", `desk-key-store.ts`). It lasts as long as the tab: closing the tab starts
 * a new demo desk. It signs captures and releases as the hold rule's `Delegated` signer.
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
import { browserStores, readDeskKey, saveDeskKey } from "./desk-key-store";
import { deskSetup } from "./desk-setup";

export interface TestnetMerchant {
  address: string;
  signer: MerchantSigner;
  /** Whether the account exists and can receive the held token. */
  checkReady(): Promise<boolean>;
  /** Prepares the account to receive captures (`setupMerchantAccount`). */
  setup(): Promise<void>;
  /** The setup under way in this page, if any: a screen opened meanwhile waits for it. */
  running(): Promise<void> | null;
  /** The page was reloaded in the middle of this desk's setup (`desk-setup.ts`). */
  interrupted: boolean;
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
  const { session, local } = browserStores();
  // Also moves a copy left in localStorage by an older build out of it (audit F5).
  const saved = readDeskKey(session, local);
  if (saved && StrKey.isValidEd25519SecretSeed(saved)) return Keypair.fromSecret(saved);
  const kp = Keypair.random();
  // If the tab cannot keep it, the key lasts until reload.
  saveDeskKey(session, kp.secret());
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

/** This tab's testnet merchant, created on first use. */
export function testnetMerchant(): TestnetMerchant {
  if (cached) return cached;
  const kp = loadOrCreateKey();
  const desk = deskSetup({
    address: kp.publicKey(),
    session: browserStores().session,
    isReady: () => merchantReady(getChainReader(), kp.publicKey(), config.usdcAsset),
    create: () => setupMerchantAccount(getChainReader(), kp, config.usdcAsset),
    onDone: countDeskSetUp,
  });
  cached = {
    address: kp.publicKey(),
    signer: keypairMerchantSigner(kp, config.networkPassphrase),
    checkReady: () => desk.check(),
    setup: () => desk.setup(),
    running: () => desk.running(),
    interrupted: desk.interrupted,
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
