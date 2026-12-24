/**
 * Passkey smart account (OpenZeppelin stellar-accounts 0.8.0, Smart Account Kit 0.11.1 wasm),
 * deployed by the Arrha wallet factory. Testnet only.
 *
 * Arrha wallet rules (docs/LIMITATIONS.md):
 * - Created only through `factory.deploy(salt, [External(verifier, passkey)])`, sent by the
 *   relay with no auth entries. The factory installs the guard on rule 0 itself; merchants
 *   trust a hold only on a wallet the factory vouches for (`@arrha/sdk` `verifyHold`).
 *   salt = sha256(credential id), so the address follows from the passkey and the factory.
 * - Holds are context rules the payer adds; payer spends always go through `execute`.
 * - This module only signs: the backend sends signed calls through the relay.
 *
 * The kit cannot open a factory wallet by itself: its `connectWallet` accepts only wallets whose
 * creation transaction is a top-level `createContractV2`, and the factory deploys from inside a
 * contract call. So this module checks the wallet itself (the factory runs the arrha-factory
 * wasm, `account_address(salt, signers)` is this wallet, `is_arrha_account` vouches for it, and
 * rule 0 has this passkey as a signer), keeps a credential → wallet record on this device, and
 * then points the kit at the wallet through the kit's internal `setConnectedState` (pinned kit
 * version, see `KitInternals`). The kit still checks, before every signature, that the passkey
 * is a live signer on rule 0.
 *
 * A passkey synced from another device (iCloud Keychain, Google Password Manager) has no record
 * here. The address needs the passkey's public key, which an assertion does not carry, so the
 * key is recovered from the assertion's signature and checked against the factory
 * (`recover.ts`).
 *
 * The kit touches WebAuthn, IndexedDB and stellar-sdk, so it is loaded with a dynamic import on
 * the client only. XDR leaves this module as base64.
 */
import {
  ArrhaSdkError,
  ContextRuleSchema,
  FACTORY_WASM_HASH,
  type WalletParams,
  buildWalletDeploy,
  createRpcReader,
  decodeReturn,
  holdInstallParams,
  walletStatus,
} from "@arrha/sdk";
import { Address, hash, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import type { AssembledTransaction, SmartAccountKit } from "smart-account-kit";
import { z } from "zod";
import { config } from "@/lib/arrha/config";
import { READ_TIMEOUT_MS } from "@/lib/arrha/chain/reader";
import { DeployAddressMismatch, deployThroughRelay } from "./deploy";
import { readTwice } from "./network-trouble";
import { plainRegistration } from "./passkey-name";
import {
  type Assertion,
  WalletLookupError,
  base64UrlBytes,
  base64UrlEncode,
  checkClientData,
  findPasskeyWallet,
  passkeyKeyData,
  toHex,
} from "./recover";
import type {
  Amount,
  ExpectedCall,
  HoldRuleParams,
  PayerSigner,
  SignedCall,
} from "@/lib/arrha/types";
import { msg } from "../i18n/translate.ts";

/** Why a passkey wallet action could not run. `message` is shown to the user. */
export class PasskeyWalletError extends Error {
  readonly code:
    | "CLIENT_ONLY"
    | "NOT_CONFIGURED"
    | "NOT_FOUND"
    | "NOT_ARRHA_WALLET"
    | "BAD_ASSERTION"
    | "SUBMIT_FAILED"
    | "CALL_MISMATCH";
  constructor(code: PasskeyWalletError["code"], message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "PasskeyWalletError";
    this.code = code;
  }
}

/**
 * Kit 0.11.1 internals this module relies on (plain methods on the instance):
 * - `createPasskey` registers a passkey and returns its 65-byte public key, without deploying.
 * - `setConnectedState` points the kit at a wallet, without the kit's birth check.
 * - `webAuthn` holds the browser calls; `createPasskey` reads it at each call, so our
 *   `startRegistration` wrapper can drop the kit's em dash and date from the passkey's name.
 * Upgrading the kit means checking all three again.
 */
interface KitInternals {
  webAuthn: { startRegistration: (args: never) => Promise<unknown> };
  createPasskey(
    appName: string,
    userName: string,
  ): Promise<{ credentialId: string; publicKey: Uint8Array }>;
  setConnectedState(contractId: string, credentialId: string): void;
}
const internals = (kit: SmartAccountKit) => kit as unknown as KitInternals;

let kitPromise: Promise<SmartAccountKit> | null = null;

/** The payer's own rule: the Default rule 0, which carries the guard and the passkey. */
const PAYER_RULE = [0];

async function getKit(): Promise<SmartAccountKit> {
  if (typeof window === "undefined")
    throw new PasskeyWalletError("CLIENT_ONLY", msg("Passkey wallet is client-only"));
  kitPromise ??= (async () => {
    const { SmartAccountKit, IndexedDBStorage } = await import("smart-account-kit");
    const kit = new SmartAccountKit({
      rpcUrl: config.rpcUrl,
      networkPassphrase: config.networkPassphrase,
      accountWasmHash: config.smartAccountWasmHash,
      webauthnVerifierAddress: config.webauthnVerifier,
      storage: new IndexedDBStorage(),
      rpName: "Arrha (testnet)",
      ...(config.webauthnRpId ? { rpId: config.webauthnRpId } : {}),
    });
    // The kit has no setting for it: its own RPC client would wait minutes on a silent server.
    kit.rpc.httpClient.defaults.timeout = READ_TIMEOUT_MS;
    // The passkey sheet shows "Arrha test wallet, 22 Dec 02:14", not the kit's em dash and date.
    const web = internals(kit).webAuthn;
    const start = web.startRegistration.bind(web) as (a: unknown) => Promise<unknown>;
    internals(kit).webAuthn = {
      ...web,
      startRegistration: (a: Parameters<typeof plainRegistration>[0]) =>
        start(plainRegistration(a)),
    };
    return kit;
  })();
  return kitPromise;
}

const sdkReader = () =>
  createRpcReader({ rpcUrl: config.rpcUrl, networkPassphrase: config.networkPassphrase });

export const CANNOT_CREATE_MESSAGE = msg(
  "Creating a passkey wallet needs the testnet fee sponsor and the Arrha policy contract, which are not configured here. Use the demo wallet for now.",
);

/** Deployment needs a relayer (fee sponsor) and the policy for the guard. */
export function canCreatePasskeyWallet(): boolean {
  return config.relayerUrl !== null && config.policyId !== null && config.usdcToken !== null;
}

export interface PasskeyWallet {
  contractId: string;
  credentialId: string;
}

// ------------------------------------------------------------- wallet record

/** This browser's factory wallets: credential id → wallet and passkey public key (hex). */
const REGISTRY_KEY = "arrha.passkey-wallets.v1";
const RegistrySchema = z.record(
  z.string(),
  z.object({ contractId: z.string(), publicKey: z.string().regex(/^([0-9a-f]{2}){65}$/) }),
);
type Registry = z.infer<typeof RegistrySchema>;

function readRegistry(): Registry {
  try {
    const parsed = RegistrySchema.safeParse(
      JSON.parse(window.localStorage.getItem(REGISTRY_KEY) ?? "{}"),
    );
    return parsed.success ? parsed.data : {};
  } catch {
    return {};
  }
}

function remember(credentialId: string, contractId: string, publicKey: string): void {
  const all = readRegistry();
  all[credentialId] = { contractId, publicKey };
  window.localStorage.setItem(REGISTRY_KEY, JSON.stringify(all));
}

/**
 * The factory parameters of a passkey's wallet: salt = sha256(credential id); one signer,
 * `External(webauthn verifier, public key ‖ credential id)`, the kit's passkey encoding.
 */
function walletParams(credentialId: string, publicKeyHex: string): WalletParams {
  const id = base64UrlBytes(credentialId);
  return {
    factory: config.factoryId,
    networkPassphrase: config.networkPassphrase,
    salt: toHex(hash(Buffer.from(id))),
    signers: [
      {
        kind: "external",
        verifier: config.webauthnVerifier,
        keyData: passkeyKeyData(credentialId, publicKeyHex),
      },
    ],
  };
}

// -------------------------------------------------------- create and connect

/**
 * Create a passkey and have the relay deploy its wallet through the factory. A wallet the
 * factory already deployed for this passkey (the relay's `EXISTS`, or a deploy that failed
 * after someone else sent the same one) counts as created.
 */
export async function createPasskeyWallet(
  userName: string,
  /** Called once the OS passkey prompt resolved: the wait on the network starts there. */
  onPasskey?: () => void,
): Promise<PasskeyWallet & { registered: boolean }> {
  if (!canCreatePasskeyWallet())
    throw new PasskeyWalletError("NOT_CONFIGURED", CANNOT_CREATE_MESSAGE);
  const kit = await getKit();
  const passkey = await internals(kit).createPasskey("Arrha", userName);
  onPasskey?.();
  const publicKey = toHex(passkey.publicKey);
  if (publicKey.length !== 130)
    throw new PasskeyWalletError(
      "SUBMIT_FAILED",
      msg("The passkey's public key has an unexpected size"),
    );
  const params = walletParams(passkey.credentialId, publicKey);
  await assertTrustedFactory();
  const { address } = await checkedStatus(params);

  const { getRelayClient } = await import("@/lib/arrha/chain/instances");
  const { registered } = await deployThroughRelay({
    address,
    send: () => getRelayClient().deployWallet(buildWalletDeploy(params).hostFunction),
    deployed: async () => (await checkedStatus(params)).deployed,
    waitUntilDeployed: () => waitUntilDeployed(params),
  }).catch((e: unknown) => {
    if (e instanceof DeployAddressMismatch)
      throw new PasskeyWalletError("SUBMIT_FAILED", e.message);
    throw e;
  });
  await waitUntilDeployed(params);
  // Recorded before connecting, so a failure below does not lose the wallet in this browser
  // (the passkey may not be discoverable, so the sign-in recovery may not find it). The record
  // is derived here and checked again by `attach`.
  remember(passkey.credentialId, address, publicKey);
  const wallet = { contractId: address, credentialId: passkey.credentialId };
  await attach(kit, wallet);
  return { ...wallet, registered };
}

/**
 * `walletStatus` with its refusals as wallet errors: an RPC whose `account_address` is not the
 * locally derived address (`ADDRESS_MISMATCH`) is never trusted.
 */
async function checkedStatus(params: WalletParams) {
  return walletStatus(sdkReader(), params).catch((e: unknown) => {
    if (e instanceof ArrhaSdkError && e.code === "ADDRESS_MISMATCH")
      throw new PasskeyWalletError(
        "NOT_ARRHA_WALLET",
        msg(
          "The network gave a wallet address that does not match this passkey, so nothing is opened. Try again later.",
        ),
        { cause: e },
      );
    throw e;
  });
}

/** Polls the factory until it vouches for the wallet (the relay may answer PENDING). */
async function waitUntilDeployed(params: WalletParams, timeoutMs = 60_000): Promise<void> {
  const end = Date.now() + timeoutMs;
  for (;;) {
    if ((await checkedStatus(params)).deployed) return;
    if (Date.now() > end)
      throw new PasskeyWalletError(
        "SUBMIT_FAILED",
        msg("The wallet deployment is not confirmed yet. Try again in a minute."),
      );
    await new Promise((r) => setTimeout(r, 2000));
  }
}

/** The configured factory must run the arrha-factory wasm: a fake one could vouch for anything. */
async function assertTrustedFactory(): Promise<void> {
  const { value } = await sdkReader().contractWasmHash(config.factoryId);
  if (value === null)
    throw new PasskeyWalletError(
      "NOT_CONFIGURED",
      msg(
        "Arrha’s contracts are not on the test network right now. It was probably reset, and they have to be put back first. Test money only, nothing real is lost. Try again later.",
      ),
    );
  if (value !== FACTORY_WASM_HASH)
    throw new PasskeyWalletError(
      "NOT_CONFIGURED",
      msg("The configured wallet factory is not Arrha's"),
    );
}

const verified = new Set<string>();

/**
 * Point the kit at `w` once this browser has checked it is this passkey's factory wallet:
 * the factory's address for (salt, signers) is `w.contractId` (derived locally and matched by
 * the RPC), the factory vouches for it, and its rule 0 has this passkey. `known` is the record
 * to check, this browser's own by default; it is saved only once every check passed.
 */
async function attach(
  kit: SmartAccountKit,
  w: PasskeyWallet,
  known: { contractId: string; publicKey: string } | undefined = readRegistry()[w.credentialId],
): Promise<SmartAccountKit> {
  if (kit.contractId === w.contractId && kit.credentialId === w.credentialId) return kit;
  if (known?.contractId !== w.contractId) {
    throw new PasskeyWalletError(
      "NOT_FOUND",
      msg("This wallet was not created in this browser. Create a new wallet here."),
    );
  }
  if (!verified.has(w.contractId)) {
    await assertTrustedFactory();
    const st = await checkedStatus(walletParams(w.credentialId, known.publicKey));
    if (st.address !== w.contractId || !st.deployed) {
      throw new PasskeyWalletError(
        "NOT_ARRHA_WALLET",
        msg("The Arrha wallet factory does not vouch for this wallet"),
      );
    }
    const keyData = passkeyKeyData(w.credentialId, known.publicKey);
    if (!(await passkeySignersOnRule0(w.contractId)).includes(keyData)) {
      throw new PasskeyWalletError(
        "NOT_ARRHA_WALLET",
        msg("This passkey is no longer a signer of its Arrha wallet, so the wallet is not opened."),
      );
    }
    verified.add(w.contractId);
  }
  remember(w.credentialId, w.contractId, known.publicKey);
  internals(kit).setConnectedState(w.contractId, w.credentialId);
  // The kit just made a contract client for this wallet, with an RPC client of its own.
  const own = kit.wallet?.options.server;
  if (own) own.httpClient.defaults.timeout = READ_TIMEOUT_MS;
  return kit;
}

/** Key data (hex) of the passkey signers for the configured WebAuthn verifier on rule 0. */
async function passkeySignersOnRule0(account: string): Promise<string[]> {
  const res = await sdkReader().call(account, "get_context_rule", [
    xdr.ScVal.scvU32(0).toXdr("base64"),
  ]);
  const rule = decodeReturn(ContextRuleSchema, res.value)?.value;
  if (rule?.id !== 0 || rule.context_type[0] !== "Default") {
    throw new PasskeyWalletError(
      "NOT_ARRHA_WALLET",
      msg("This wallet's main rule is not what an Arrha wallet has, so it is not opened."),
    );
  }
  return rule.signers.flatMap((s) =>
    s[0] === "External" && s[1] === config.webauthnVerifier ? [toHex(s[2])] : [],
  );
}

/**
 * One sign-in with any of this site's passkeys (no allowCredentials, so a passkey synced from
 * another device works too), checked to be an answer to this page's own challenge.
 */
async function signIn(): Promise<Assertion> {
  const challenge = crypto.getRandomValues(new Uint8Array(32));
  const cred = await navigator.credentials.get({
    publicKey: {
      challenge,
      userVerification: "required",
      timeout: 60_000,
      ...(config.webauthnRpId ? { rpId: config.webauthnRpId } : {}),
    },
  });
  if (!(cred instanceof PublicKeyCredential)) {
    throw new PasskeyWalletError("NOT_FOUND", msg("No passkey was chosen."));
  }
  const res = cred.response as AuthenticatorAssertionResponse;
  const assertion: Assertion = {
    credentialId: base64UrlEncode(new Uint8Array(cred.rawId)),
    authenticatorData: new Uint8Array(res.authenticatorData),
    clientDataJSON: new Uint8Array(res.clientDataJSON),
    signature: new Uint8Array(res.signature),
  };
  try {
    checkClientData(assertion, challenge, window.location.origin);
  } catch (e) {
    if (e instanceof WalletLookupError) throw new PasskeyWalletError(e.code, e.message);
    throw e;
  }
  return assertion;
}

/**
 * Ask for a passkey and open its wallet. This browser's record is tried first; a wallet this
 * browser has not seen, or whose record no longer checks out, is found on chain from the same
 * sign-in (`recover.ts`) and opened only once the factory vouches for it and its rule 0 has
 * this passkey. A record is saved only after those checks.
 */
export async function connectPasskeyWallet(onPasskey?: () => void): Promise<PasskeyWallet> {
  const kit = await getKit();
  const assertion = await signIn();
  onPasskey?.();
  // Only reads from here on, so a dropped one is asked again without a second passkey prompt.
  return readTwice(() => openByAssertion(kit, assertion));
}

async function openByAssertion(kit: SmartAccountKit, assertion: Assertion): Promise<PasskeyWallet> {
  const { credentialId } = assertion;
  const known = readRegistry()[credentialId];
  if (known) {
    const wallet = { contractId: known.contractId, credentialId };
    try {
      await attach(kit, wallet, known);
      return wallet;
    } catch (e) {
      // A stale record falls through to the lookup below; anything else (a read error) stops.
      if (!(e instanceof PasskeyWalletError && e.code === "NOT_ARRHA_WALLET")) throw e;
    }
  }
  await assertTrustedFactory();
  const found = await findPasskeyWallet(assertion, {
    walletFor: (id, publicKey) => checkedStatus(walletParams(id, publicKey)),
    passkeySignersOnRule0,
  }).catch((e: unknown) => {
    if (e instanceof WalletLookupError) throw new PasskeyWalletError(e.code, e.message);
    throw e;
  });
  const wallet = { contractId: found.contractId, credentialId };
  await attach(kit, wallet, found);
  return wallet;
}

/**
 * False when the current factory does not vouch for `address` (a wallet of the retired factory,
 * which the relay refuses with `NOT_ARRHA_WALLET`), the account runs another wasm, or neither the
 * account nor the factory exists any more (a testnet reset). A read
 * error is thrown: the caller then knows nothing and shows the wallet as usual.
 */
export async function isCurrentArrhaWallet(address: string): Promise<boolean> {
  const reader = sdkReader();
  const { value: wasm } = await reader.contractWasmHash(address);
  // An old account may be archived on testnet (null): the factory's answer below decides. With
  // the factory gone as well the network was reset, and no wallet from before it is left.
  if (wasm !== null && wasm !== config.smartAccountWasmHash) return false;
  if (wasm === null && (await reader.contractWasmHash(config.factoryId)).value === null)
    return false;
  const res = await reader.call(config.factoryId, "is_arrha_account", [
    Address.fromString(address).toScVal().toXdr("base64"),
  ]);
  const vouched = decodeReturn(z.boolean(), res.value);
  if (vouched === null)
    throw new PasskeyWalletError("NOT_CONFIGURED", "is_arrha_account: not a bool");
  return vouched.value;
}

export async function disconnectPasskeyWallet(): Promise<void> {
  const kit = await getKit();
  await kit.disconnect();
}

// -------------------------------------------------------------------- signing

function invokeOp(tx: AssembledTransaction<unknown>) {
  const [op, ...rest] = tx.built?.operations ?? [];
  if (op?.type !== "invokeHostFunction" || rest.length > 0)
    throw new PasskeyWalletError(
      "CALL_MISMATCH",
      msg("The wallet built an unexpected transaction"),
    );
  return op;
}

/**
 * Signs `tx` with the passkey on rule 0, after checking the kit built exactly `expected`.
 * Returns the host function and signed auth entries; nothing is sent.
 */
async function signExpected(
  kit: SmartAccountKit,
  tx: AssembledTransaction<unknown>,
  expected: ExpectedCall,
): Promise<SignedCall> {
  if (invokeOp(tx).func.toXdr("base64") !== expected.hostFunction) {
    throw new PasskeyWalletError(
      "CALL_MISMATCH",
      msg("The wallet built a different call than Arrha expected. Nothing was signed."),
    );
  }
  const signed = invokeOp(await kit.signAdmin(tx, { resolveContextRuleIds: () => PAYER_RULE }));
  return {
    func: signed.func.toXdr("base64"),
    auth: (signed.auth ?? []).map((a) => a.toXdr("base64")),
  };
}

/** The payer's signer for a HoldBackend. Every call is signed with the passkey. */
export function passkeySigner(contractId: string, credentialId: string): PayerSigner {
  const connected = async () => attach(await getKit(), { contractId, credentialId });
  return {
    address: contractId,

    async signHoldRule(params: HoldRuleParams, expected: ExpectedCall) {
      const { policyId } = config;
      if (!policyId)
        throw new PasskeyWalletError(
          "NOT_CONFIGURED",
          msg("Arrha policy contract is not configured"),
        );
      const kit = await connected();
      const { createCallContractContext, createDelegatedSigner } =
        await import("smart-account-kit");
      const install = holdInstallParams({
        token: params.token,
        merchant: params.merchant,
        amount: params.amount,
      });
      const tx = await kit.rules.add(
        createCallContractContext(params.token),
        params.name,
        [createDelegatedSigner(params.merchant)],
        new Map<string, unknown>([[policyId, xdr.ScVal.fromXdr(install, "base64")]]),
        params.validUntilLedger,
      );
      return signExpected(kit, tx, expected);
    },

    async signSpend(token: string, to: string, amount: Amount, expected: ExpectedCall) {
      const kit = await connected();
      // account.execute(token, "transfer", [account, to, amount]). Never the kit's transfer():
      // a direct token.transfer is refused by the guard and the relay.
      const tx = await kit.execute(Address.fromString(token).toString(), "transfer", [
        Address.fromString(contractId).toScVal(),
        Address.fromString(to).toScVal(),
        nativeToScVal(amount, { type: "i128" }),
      ]);
      return signExpected(kit, tx, expected);
    },

    async signRemoveRule(ruleId: number, expected: ExpectedCall) {
      const kit = await connected();
      // account.remove_context_rule(ruleId); the policy refuses it for an active hold or rule 0.
      const tx = await kit.rules.remove(ruleId);
      return signExpected(kit, tx, expected);
    },
  };
}
