import type { ArrhaConfig } from "@/lib/arrha/config";

/**
 * The amount a new request starts with: the demo story's 200 deposit (200 held, 140 charged,
 * 60 back), the same on the offline demo and on testnet. The testnet faucet
 * (`ARRHA_FAUCET_AMOUNT`, default 250 in packages/relay) gives a new wallet enough to cover it.
 * Kept as a function of the build's backend setting, known on the first render, so the two can
 * differ again without touching the form.
 */
export function defaultRequestAmount(_backend: ArrhaConfig["backend"]): string {
  return "200";
}
