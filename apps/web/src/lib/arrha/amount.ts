import type { Amount } from "./types.ts";

/** USDC Stellar Asset Contract uses 7 decimals. */
export const USDC_DECIMALS = 7;
const SCALE = 10n ** BigInt(USDC_DECIMALS);

/** "12.5" -> 125000000n. Throws on malformed, negative or over-precise input. */
export function parseUsdc(input: string): Amount {
  const s = input.trim();
  const m = /^(\d+)(?:\.(\d+))?$/.exec(s);
  if (!m) throw new Error("Enter an amount like 120 or 120.50");
  const whole = m[1] ?? "0";
  const frac = m[2] ?? "";
  if (frac.length > USDC_DECIMALS) throw new Error(`At most ${USDC_DECIMALS} decimals`);
  return BigInt(whole) * SCALE + BigInt(frac.padEnd(USDC_DECIMALS, "0") || "0");
}

/** 125000000n -> "12.50". Keeps at least 2 decimals, trims trailing zeros beyond. */
export function formatUsdc(amount: Amount): string {
  const neg = amount < 0n;
  const abs = neg ? -amount : amount;
  const whole = abs / SCALE;
  let frac = (abs % SCALE).toString().padStart(USDC_DECIMALS, "0").replace(/0+$/, "");
  if (frac.length < 2) frac = frac.padEnd(2, "0");
  return `${neg ? "-" : ""}${whole.toLocaleString("en-US")}.${frac}`;
}

/**
 * The main flow's money words: 200000000n -> "$200", 125000000n -> "$12.50". Plain dollars for
 * people who have never held crypto; each amount block carries one quiet "test USDC" note
 * (`TestUsdcNote`), and the exact USDC figure stays in the "Details" fold. Never a claim of real
 * dollars: this is testnet money. Digits beyond the cents are kept as in `formatUsdc`.
 */
export function formatMoney(amount: Amount): string {
  const neg = amount < 0n;
  const text = formatUsdc(neg ? -amount : amount).replace(/\.00$/, "");
  return `${neg ? "-" : ""}$${text}`;
}
