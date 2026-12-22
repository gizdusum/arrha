// Fee settings of the local demo (`pnpm demo`), and of nothing else.
//
// The relay's defaults (src/config.ts) are what protects a real sponsor and stay low: a wallet
// at most 2 XLM. On 22 Dec 2026 testnet's contract state passed its 7 GB target and rent rose
// about 200 times (a wallet at 137 XLM, a whole demo at about 450), so a clean clone's first
// wallet was refused with FEE_OVER_CEILING. The demo's sponsor is a throwaway testnet key that
// friendbot gave 10,000 XLM for this purpose, so `pnpm demo` raises the limits for the process
// it starts. The deployed server never runs this file, and the relay refuses any network but
// testnet.
import { type EnvRecord, type RelayEnv } from "../src/config.ts";

/** Per call: about 14 times a wallet's cost on 22 Dec 2026, and a fifth of what friendbot gives. */
export const DEMO_FEE_CEILING_STROOPS = 2_000 * 10_000_000;
/** Per day: leaves 1,000 of friendbot's 10,000 XLM for the faucet's USDC purchases. */
export const DEMO_FEE_BUDGET_STROOPS = 9_000 * 10_000_000;

const DEMO_FEES = {
  ARRHA_FEE_CEILING_CREATE_WALLET_STROOPS: DEMO_FEE_CEILING_STROOPS,
  ARRHA_FEE_CEILING_ADD_HOLD_STROOPS: DEMO_FEE_CEILING_STROOPS,
  ARRHA_FEE_CEILING_STROOPS: DEMO_FEE_CEILING_STROOPS,
  ARRHA_SPONSOR_FEE_BUDGET_STROOPS_PER_DAY: DEMO_FEE_BUDGET_STROOPS,
} as const satisfies Partial<Record<keyof RelayEnv, number>>;

/**
 * The variables `pnpm demo` adds. All four, or none when the user set any of them (in the
 * environment or the secrets file): the relay refuses a budget below a ceiling, so half of
 * their settings mixed with half of ours could stop it.
 */
export function demoFeeEnv(user: EnvRecord): Record<string, string> {
  const names = Object.keys(DEMO_FEES);
  if (names.some((n) => (user[n] ?? "") !== "")) return {};
  return Object.fromEntries(Object.entries(DEMO_FEES).map(([k, v]) => [k, String(v)]));
}
