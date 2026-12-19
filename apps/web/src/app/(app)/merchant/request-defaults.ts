import type { ArrhaConfig } from "@/lib/arrha/config";

/**
 * The amount a new request starts with. Taken from the build's backend setting, which is known on
 * the first render, rather than from the loaded backend, which arrives after the form may have
 * mounted: on testnet the faucet gives a new wallet 50 USDC, so 200 would always be refused.
 */
export function defaultRequestAmount(backend: ArrhaConfig["backend"]): string {
  return backend === "mock" ? "200" : "20";
}
