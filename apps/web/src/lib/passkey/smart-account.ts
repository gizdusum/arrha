/**
 * Passkey smart account (OpenZeppelin stellar-accounts 0.8.0) through
 * smart-account-kit 0.11.1. Testnet only.
 *
 * Arrha wallet rules (docs/spike-results.md):
 * - Created with the Arrha policy's guard role as a constructor policy on the
 *   default rule. A wallet without the guard is not an Arrha wallet.
 * - Holds are context rules the payer adds with `kit.rules.add`.
 * - Payer spends always go through `kit.execute(token, "transfer", ...)`.
 * - No token `approve` is ever offered (the guard rejects it anyway).
 *
 * The kit touches WebAuthn, IndexedDB and stellar-sdk, so it is loaded with a
 * dynamic import on the client only. Only plain values leave this module.
 *
 * Status: wired to the kit's API but NOT exercised yet. Creation needs a
 * relayer and the deployed policy; addHoldRule/executeTransfer are not called
 * by the mock backend. Policy install-param encoding follows the spike
 * (`Hold { amount, merchant, token }`, `Guard { token }`) and must be checked
 * against contracts/arrha-policy when it ships.
 */
import type { SmartAccountKit, TransactionResult } from "smart-account-kit";
import { config } from "@/lib/arrha/config";
import type { Amount, HoldRuleParams, PayerSigner, TxResult } from "@/lib/arrha/types";

type Kit = SmartAccountKit;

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

export const CANNOT_CREATE_MESSAGE =
  "Creating a passkey wallet needs the testnet fee sponsor and the Arrha policy contract, which are not set up yet. Use the demo wallet for now.";

/** Deployment needs a relayer (fee sponsor) and the policy for the guard. */
export function canCreatePasskeyWallet(): boolean {
  return config.relayerUrl !== null && config.policyId !== null && config.usdcToken !== null;
}

export interface PasskeyWallet {
  contractId: string;
  credentialId: string;
}

// Policy install params, in the kit's native form (enum tuple variants).
function guardInstallParams(token: string) {
  return { tag: "Guard", values: [{ token }] };
}
function holdInstallParams(p: HoldRuleParams) {
  return { tag: "Hold", values: [{ amount: p.amount, merchant: p.merchant, token: p.token }] };
}

/** Create a passkey and deploy its smart account, with the guard on the default rule. */
export async function createPasskeyWallet(userName: string): Promise<PasskeyWallet> {
  const { policyId, usdcToken } = config;
  if (!canCreatePasskeyWallet() || policyId === null || usdcToken === null) {
    throw new Error(CANNOT_CREATE_MESSAGE);
  }
  const kit = await getKit();
  const res = await kit.createWallet("Arrha", userName, {
    autoSubmit: true,
    policies: [
      {
        address: policyId,
        type: "custom",
        installParams: guardInstallParams(usdcToken),
      },
    ],
  });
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

function txOrThrow(res: TransactionResult, what: string): TxResult {
  if (!res.success) throw new Error(`${what} failed: ${res.error.message}`);
  return { txHash: res.hash };
}

/** The payer's signer for a HoldBackend. Every call is signed with the passkey. */
export function passkeySigner(contractId: string): PayerSigner {
  return {
    address: contractId,

    async addHoldRule(params: HoldRuleParams) {
      if (!config.policyId) throw new Error("Arrha policy contract is not configured");
      const kit = await getKit();
      const { createCallContractContext, createDelegatedSigner } =
        await import("smart-account-kit");
      const tx = await kit.rules.add(
        createCallContractContext(params.token),
        params.name,
        [createDelegatedSigner(params.merchant)],
        new Map<string, unknown>([[config.policyId, holdInstallParams(params)]]),
        params.validUntilLedger,
      );
      // The simulated return value is the new rule, including its id.
      const ruleId = tx.result.id;
      // add_context_rule is a self-call on the account: administrative signing.
      const sent = txOrThrow(await kit.signAndSubmitAdmin(tx), "Approving the hold");
      return { ...sent, ruleId };
    },

    async executeTransfer(token: string, to: string, amount: Amount) {
      const kit = await getKit();
      // Never a direct token.transfer: the guard rejects it while holds exist.
      return txOrThrow(
        await kit.executeAndSubmit(token, "transfer", [contractId, to, amount]),
        "Transfer",
      );
    },

    async signAuthEntry(authEntryB64: string): Promise<string> {
      const kit = await getKit();
      // String overload: the kit re-parses with its own copy of stellar-sdk.
      return kit.signAuthEntry(authEntryB64);
    },
  };
}
