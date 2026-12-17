/**
 * Entry point for hold operations in the browser. Pages import from here only.
 */
import { MerchantCalls } from "./chain/merchant.ts";
import { ChainReader } from "./chain/reader.ts";
import { RelayClient } from "./chain/relay-client.ts";
import { waitForNextLedger } from "./chain/retry.ts";
import { SmartAccountHoldBackend } from "./chain/smart-account-backend.ts";
import { ChainHoldVerifier } from "./chain/verify.ts";
import { config } from "./config.ts";
import { MockHoldBackend } from "./mock-backend.ts";
import type { HoldBackend } from "./types.ts";

export * from "./types.ts";
export { formatUsdc, parseUsdc } from "./amount.ts";
export { HOLD_TOKEN } from "./config.ts";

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
      const backend = new SmartAccountHoldBackend({
        reads: reader,
        // SEAM: replace with packages/sdk's verifyHold once it lands (chain/verify.ts).
        verifier: new ChainHoldVerifier(reader),
        merchantCalls: new MerchantCalls(reader),
        relay: getRelayClient(),
        store: window.localStorage,
        waitForNextLedger: () => waitForNextLedger(() => reader.latestLedger()),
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
