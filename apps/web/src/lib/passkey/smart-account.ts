/**
 * Passkey smart account (OpenZeppelin stellar-accounts 0.8.0) through
 * smart-account-kit 0.11.1. Testnet only.
 *
 * The kit touches WebAuthn, IndexedDB and stellar-sdk, so it is loaded with a
 * dynamic import on the client only, never during server rendering.
 * Only plain strings leave this module (C-address, credential id, base64 XDR).
 */
import { config } from "@/lib/arrha/config";
import type { PayerSigner } from "@/lib/arrha/types";

type Kit = import("smart-account-kit").SmartAccountKit;

let kitPromise: Promise<Kit> | null = null;

async function getKit(): Promise<Kit> {
  if (typeof window === "undefined") throw new Error("Passkey wallet is client-only");
  kitPromise ??= (async () => {
    const { SmartAccountKit, IndexedDBStorage } = await import("smart-account-kit");
    return new SmartAccountKit({
      rpcUrl: config.rpcUrl,
      networkPassphrase: config.networkPassphrase,
      accountWasmHash: config.smartAccountWasmHash,
      webauthnVerifierAddress: config.webauthnVerifier,
      storage: new IndexedDBStorage(),
      rpName: "Arrha (testnet)",
      ...(config.relayerUrl ? { relayerUrl: config.relayerUrl } : {}),
    });
  })();
  return kitPromise;
}

export const NO_RELAYER_MESSAGE =
  "Creating a passkey wallet needs the testnet fee sponsor, which is not set up yet. Use the demo wallet for now.";

/** Deployment needs a relayer (fee sponsor); see config.relayerUrl. */
export function canCreatePasskeyWallet(): boolean {
  return config.relayerUrl !== null;
}

export interface PasskeyWallet {
  contractId: string;
  credentialId: string;
}

/** Create a passkey and deploy its smart account on testnet. */
export async function createPasskeyWallet(userName: string): Promise<PasskeyWallet> {
  if (!canCreatePasskeyWallet()) throw new Error(NO_RELAYER_MESSAGE);
  const kit = await getKit();
  const res = await kit.createWallet("Arrha", userName, { autoSubmit: true });
  if (res.submitResult && !res.submitResult.success) {
    throw new Error(`Wallet deployment failed: ${res.submitResult.error.message}`);
  }
  return { contractId: res.contractId, credentialId: res.credentialId };
}

/** Reconnect a stored session, or prompt for a passkey when `prompt` is true. */
export async function connectPasskeyWallet(prompt: boolean): Promise<PasskeyWallet | null> {
  const kit = await getKit();
  const res = await kit.connectWallet({ prompt });
  return res ? { contractId: res.contractId, credentialId: res.credentialId } : null;
}

export async function disconnectPasskeyWallet(): Promise<void> {
  const kit = await getKit();
  await kit.disconnect();
}

/**
 * The payer's signer for a HoldBackend. Base64 in, base64 out: the kit's
 * string overload re-parses the entry with its own copy of stellar-sdk.
 * Not exercised yet: the mock backend does not ask for signatures.
 */
export function passkeySigner(contractId: string): PayerSigner {
  return {
    address: contractId,
    async signAuthEntry(authEntryB64: string): Promise<string> {
      const kit = await getKit();
      return kit.signAuthEntry(authEntryB64);
    },
  };
}
