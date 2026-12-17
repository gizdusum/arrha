/**
 * Entry point for hold operations in the browser. Pages import from here only.
 */
import { createRpcReader } from "@arrha/sdk";
import { MerchantCalls } from "./chain/merchant.ts";
import { ChainReader } from "./chain/reader.ts";
import { RelayClient } from "./chain/relay-client.ts";
import { RelaySender } from "./chain/send.ts";
import { SmartAccountHoldBackend } from "./chain/smart-account-backend.ts";
import { SdkHoldVerifier } from "./chain/verify.ts";
import { config } from "./config.ts";
import { MockHoldBackend } from "./mock-backend.ts";
import type { HoldBackend } from "./types.ts";

export * from "./types.ts";
export { formatUsdc, parseUsdc } from "./amount.ts";
export { HOLD_TOKEN } from "./config.ts";
/** Holds an account can store at once; closed ones count until their rule is removed. */
export { MAX_HOLDS_PER_ACCOUNT } from "@arrha/sdk";

let instance: HoldBackend | null = null;

/** Client-only. Returns the configured backend (one per tab). */
export function getHoldBackend(): HoldBackend {
  if (typeof window === "undefined") throw new Error("getHoldBackend() is client-only");
  if (instance) return instance;
  switch (config.backend) {
    case "mock": {
      const mock = new MockHoldBackend(window.localStorage);
      // Keep merchant and guest tabs in sync.
      window.addEventListener("storage", (e) => {
        if (e.key?.startsWith("arrha.mock-backend")) mock.reload();
      });
      instance = mock;
      return instance;
    }
    case "smart-account": {
      const { policyId, usdcToken, relayerUrl, faucetUrl } = config;
      if (!policyId || !usdcToken || !relayerUrl || !faucetUrl) {
        throw new Error(
          "The smart-account backend needs NEXT_PUBLIC_ARRHA_POLICY_ID, NEXT_PUBLIC_USDC_SAC_ID and NEXT_PUBLIC_RELAYER_URL",
        );
      }
      const reader = new ChainReader({
        rpcUrl: config.rpcUrl,
        networkPassphrase: config.networkPassphrase,
        policyId,
        token: usdcToken,
      });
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
      instance = backend;
      return instance;
    }
  }
}

let relay: RelayClient | null = null;

/** Client for this app's relay and faucet routes. Client-only. */
export function getRelayClient(): RelayClient {
  const { relayerUrl, faucetUrl } = config;
  if (!relayerUrl || !faucetUrl) throw new Error("The fee sponsor is not configured");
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
  if (!policyId || !usdcToken) throw new Error("The Arrha policy and token are not configured");
  reader ??= new ChainReader({
    rpcUrl: config.rpcUrl,
    networkPassphrase: config.networkPassphrase,
    policyId,
    token: usdcToken,
  });
  return reader;
}
