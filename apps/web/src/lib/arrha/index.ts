/**
 * Entry point for hold operations in the browser. Pages import from here only.
 */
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
    case "smart-account":
      // Next: SmartAccountHoldBackend on contracts/arrha-policy.
      throw new Error(`Hold backend "${config.backend}" is not implemented yet`);
  }
}
