/**
 * Passkey smart account (OpenZeppelin stellar-accounts 0.8.0) through
 * smart-account-kit 0.11.1. Testnet only.
 *
 * Arrha wallet rules (docs/LIMITATIONS.md, contract section):
 * - Created through the relay with the Arrha guard as the constructor policy on rule 0. A
 *   wallet without the guard is not an Arrha wallet (the relay refuses any other shape).
 * - Holds are context rules the payer adds with `kit.rules.add`, signed by the passkey.
 * - Payer spends always go through `kit.executeAndSubmit(token, "transfer", …)`. The kit's own
 *   `transfer()` makes a direct `token.transfer`, which the relay refuses; never use it.
 * - No token `approve` is ever offered (the guard rejects it anyway).
 *
 * The kit touches WebAuthn, IndexedDB and stellar-sdk, so it is loaded with a dynamic import on
 * the client only. Policy params arrive as base64 XDR (encoding.ts) and are decoded here; only
 * plain values leave this module.
 */
import { Address, xdr } from "@stellar/stellar-sdk";
import type { SmartAccountKit, TransactionResult } from "smart-account-kit";
import { guardInstallParams, holdInstallParams, transferArgs } from "@/lib/arrha/chain/encoding";
import { config } from "@/lib/arrha/config";
import type { Amount, HoldRuleParams, PayerSigner, TxResult } from "@/lib/arrha/types";

/** Why a passkey wallet action could not run. `message` is shown to the user. */
export class PasskeyWalletError extends Error {
  readonly code: "CLIENT_ONLY" | "NOT_CONFIGURED" | "NOT_CONNECTED" | "SUBMIT_FAILED";
  constructor(code: PasskeyWalletError["code"], message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "PasskeyWalletError";
    this.code = code;
  }
}

let kitPromise: Promise<SmartAccountKit> | null = null;

/** The payer's own rule: the Default rule 0, which carries the guard and the passkey. */
const PAYER_RULE = [0];

/** Absolute URL for a configured URL or site path. */
function absolute(urlOrPath: string): string {
  return new URL(urlOrPath, window.location.origin).toString();
}

async function getKit(): Promise<SmartAccountKit> {
  if (typeof window === "undefined")
    throw new PasskeyWalletError("CLIENT_ONLY", "Passkey wallet is client-only");
  kitPromise ??= (async () => {
    const { SmartAccountKit, IndexedDBStorage } = await import("smart-account-kit");
    return new SmartAccountKit({
      rpcUrl: config.rpcUrl,
      networkPassphrase: config.networkPassphrase,
      accountWasmHash: config.smartAccountWasmHash,
      webauthnVerifierAddress: config.webauthnVerifier,
      storage: new IndexedDBStorage(),
      rpName: "Arrha (testnet)",
      ...(config.webauthnRpId ? { rpId: config.webauthnRpId } : {}),
      ...(config.relayerUrl ? { relayerUrl: absolute(config.relayerUrl) } : {}),
    });
  })();
  return kitPromise;
}

export const CANNOT_CREATE_MESSAGE =
  "Creating a passkey wallet needs the testnet fee sponsor and the Arrha policy contract, which are not configured here. Use the demo wallet for now.";

/** Deployment needs a relayer (fee sponsor) and the policy for the guard. */
export function canCreatePasskeyWallet(): boolean {
  return config.relayerUrl !== null && config.policyId !== null && config.usdcToken !== null;
}

export interface PasskeyWallet {
  contractId: string;
  credentialId: string;
}

/** Create a passkey and deploy its smart account through the relay, guard on rule 0. */
export async function createPasskeyWallet(userName: string): Promise<PasskeyWallet> {
  const { policyId, usdcToken } = config;
  if (!canCreatePasskeyWallet() || policyId === null || usdcToken === null) {
    throw new PasskeyWalletError("NOT_CONFIGURED", CANNOT_CREATE_MESSAGE);
  }
  const kit = await getKit();
  const res = await kit.createWallet("Arrha", userName, {
    autoSubmit: true,
    forceMethod: "relayer",
    policies: [
      {
        address: policyId,
        type: "custom",
        installParams: xdr.ScVal.fromXdr(guardInstallParams(usdcToken), "base64"),
      },
    ],
  });
  if (!res.submitResult)
    throw new PasskeyWalletError("SUBMIT_FAILED", "Wallet deployment was not submitted");
  txOrThrow(res.submitResult, "Wallet deployment");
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
  if (!res.success)
    throw new PasskeyWalletError("SUBMIT_FAILED", `${what} failed: ${res.error.message}`, {
      cause: res.error,
    });
  return { txHash: res.hash };
}

/**
 * Make sure the kit is connected to the wallet the page is signing for. After a page load the
 * kit starts disconnected: restore its stored session, or reconnect with the saved credential
 * (the kit checks the wallet's code and passkey signer on chain).
 */
async function connectedKit(contractId: string, credentialId: string): Promise<SmartAccountKit> {
  const kit = await getKit();
  if (kit.contractId === contractId) return kit;
  const restored = await kit.connectWallet();
  if (restored?.contractId === contractId) return kit;
  const res = await kit.connectWallet({ contractId, credentialId });
  if (res?.contractId !== contractId)
    throw new PasskeyWalletError("NOT_CONNECTED", "Open this wallet with its passkey first");
  return kit;
}

/** The payer's signer for a HoldBackend. Every call is signed with the passkey. */
export function passkeySigner(contractId: string, credentialId: string): PayerSigner {
  return {
    address: contractId,

    async addHoldRule(params: HoldRuleParams) {
      const { policyId } = config;
      if (!policyId)
        throw new PasskeyWalletError("NOT_CONFIGURED", "Arrha policy contract is not configured");
      const kit = await connectedKit(contractId, credentialId);
      const { createCallContractContext, createDelegatedSigner } =
        await import("smart-account-kit");
      const tx = await kit.rules.add(
        createCallContractContext(params.token),
        params.name,
        [createDelegatedSigner(params.merchant)],
        new Map<string, unknown>([
          [policyId, xdr.ScVal.fromXdr(holdInstallParams(params), "base64")],
        ]),
        params.validUntilLedger,
      );
      // The simulated return value is the new rule, including its id; the backend checks the
      // hold on chain afterwards.
      const ruleId = tx.result.id;
      // add_context_rule is a self-call on the account: administrative signing, payer's rule 0.
      const sent = txOrThrow(
        await kit.signAndSubmitAdmin(tx, { resolveContextRuleIds: () => PAYER_RULE }),
        "Approving the hold",
      );
      return { ...sent, ruleId };
    },

    async executeTransfer(token: string, to: string, amount: Amount) {
      const kit = await connectedKit(contractId, credentialId);
      // account.execute(token, "transfer", [account, to, amount]) with an i128 amount. Never the
      // kit's transfer(): a direct token.transfer is refused by the guard and the relay.
      const args = transferArgs(contractId, to, amount).map((b) => xdr.ScVal.fromXdr(b, "base64"));
      return txOrThrow(
        await kit.executeAndSubmit(Address.fromString(token).toString(), "transfer", args, {
          resolveContextRuleIds: () => PAYER_RULE,
        }),
        "Sending",
      );
    },
  };
}
