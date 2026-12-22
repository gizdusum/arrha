/**
 * The smart-account backend and the chain clients it shares with the wallet and the merchant
 * console. Everything here pulls in the Stellar SDK, so `../index.ts` loads this module only
 * through `import()` and only when `config.backend` is "smart-account". Client-only.
 */
import { createRpcReader } from "@arrha/sdk";
import { config } from "../config.ts";
import type { HoldBackend } from "../types.ts";
import { MerchantCalls } from "./merchant.ts";
import { ChainReader } from "./reader.ts";
import { RelayClient } from "./relay-client.ts";
import { RelaySender } from "./send.ts";
import { SmartAccountHoldBackend } from "./smart-account-backend.ts";
import { SdkHoldVerifier } from "./verify.ts";
import { msg } from "../../i18n/translate.ts";

/** The smart-account backend for this tab. Called once, by `loadHoldBackend()`. */
export function createSmartAccountBackend(): HoldBackend {
  const { policyId, usdcToken, relayerUrl, faucetUrl } = config;
  if (!policyId || !usdcToken || !relayerUrl || !faucetUrl) {
    throw new Error(
      msg(
        "The smart-account backend needs NEXT_PUBLIC_ARRHA_POLICY_ID, NEXT_PUBLIC_USDC_SAC_ID and NEXT_PUBLIC_RELAYER_URL",
      ),
    );
  }
  const reader = getChainReader();
  const sdkReader = createRpcReader({
    rpcUrl: config.rpcUrl,
    networkPassphrase: config.networkPassphrase,
  });
  const backend = new SmartAccountHoldBackend({
    reads: reader,
    // Factory, policy and token from this app's config, never from a request link.
    verifier: new SdkHoldVerifier(sdkReader, {
      factory: config.factoryId,
      policy: policyId,
      token: usdcToken,
    }),
    merchantCalls: new MerchantCalls(reader),
    sender: new RelaySender({
      ledgers: sdkReader,
      relay: getRelayClient(),
      simulate: (func, auth) => reader.simulate(func, auth),
      policy: policyId,
      networkPassphrase: config.networkPassphrase,
    }),
    store: window.localStorage,
  });
  window.addEventListener("storage", (e) => {
    if (e.key?.startsWith("arrha.smart-account-backend")) backend.reload();
  });
  return backend;
}

let relay: RelayClient | null = null;

/** Client for this app's relay and faucet routes. Client-only. */
export function getRelayClient(): RelayClient {
  const { relayerUrl, faucetUrl } = config;
  if (!relayerUrl || !faucetUrl) throw new Error(msg("The fee sponsor is not configured"));
  relay ??= new RelayClient(
    new URL(relayerUrl, window.location.origin).toString(),
    new URL(faucetUrl, window.location.origin).toString(),
  );
  return relay;
}

let reader: ChainReader | null = null;

/** Read-only chain access for the configured network (merchant setup checks). Client-only. */
export function getChainReader(): ChainReader {
  const { policyId, usdcToken } = config;
  if (!policyId || !usdcToken)
    throw new Error(msg("The Arrha policy and token are not configured"));
  reader ??= new ChainReader({
    rpcUrl: config.rpcUrl,
    networkPassphrase: config.networkPassphrase,
    policyId,
    token: usdcToken,
  });
  return reader;
}
