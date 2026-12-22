import type { MerchantSigner } from "./types.ts";
import { msg } from "../i18n/translate.ts";

/**
 * A merchant signer for the mock: carries the address, signs nothing. Its own module, so the
 * merchant console can use it without loading the mock backend.
 */
export function mockMerchantSigner(address: string): MerchantSigner {
  return {
    address,
    authorizeCapture: () => Promise.reject(new Error(msg("Mock merchant cannot sign"))),
    signAuthEntry: () => Promise.reject(new Error(msg("Mock merchant cannot sign"))),
  };
}
