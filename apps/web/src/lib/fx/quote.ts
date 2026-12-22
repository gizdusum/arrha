/**
 * Display-only local-currency estimates for USDC amounts ("≈ €184.20"). Pure functions, shared
 * by the server reader (reflector.ts) and the client line (components/fx-estimate.tsx).
 *
 * Nothing here is ever signed, sent or used to decide an amount: the USDC figure stays the
 * only amount a guest approves or a merchant captures. USDC is taken as 1 USD (stated in
 * docs/LIMITATIONS.md).
 */
import { z } from "zod";
import { USDC_DECIMALS } from "../arrha/amount.ts";
import { en, type T } from "../i18n/translate.ts";

/**
 * Currencies the Reflector testnet FX oracle quotes against USD (read from its `assets()` on
 * 19 Dec 2026). TRY is not among them, hence EUR by default.
 */
export const FX_CURRENCIES = ["EUR", "GBP", "CHF", "CAD", "MXN", "ARS", "BRL", "THB"] as const;
export type FxCurrency = (typeof FX_CURRENCIES)[number];

/**
 * The oldest price shown. The oracle posts every 5 minutes (`resolution()` = 300 s), so this
 * allows three missed rounds before the line disappears.
 */
export const FX_MAX_AGE_S = 20 * 60;

/**
 * One oracle price, as it crosses from the server to the browser (plain JSON, no bigint).
 * `price` is the USD value of one unit of `currency`, scaled by 10^`decimals`.
 */
export const fxQuoteSchema = z.object({
  currency: z.enum(FX_CURRENCIES),
  price: z.string().regex(/^[1-9]\d{0,37}$/),
  decimals: z.number().int().min(0).max(30),
  /** Unix seconds of the oracle record (for the demo rate: when it was read). */
  timestampS: z.number().int().nonnegative(),
  /** `reflector`: the live testnet oracle. `demo`: a fixed rate for the offline demo and CI. */
  source: z.enum(["reflector", "demo"]),
});
export type FxQuote = z.infer<typeof fxQuoteSchema>;

/** Too old to show (or from the future by more than a minute of clock skew). */
export function isStale(quote: FxQuote, nowS: number): boolean {
  const age = nowS - quote.timestampS;
  return age > FX_MAX_AGE_S || age < -60;
}

/**
 * A USDC amount (7-decimal units) in minor units of the quote's currency (cents), rounded half
 * up: usd / price, all in bigint so no float touches the amount.
 */
export function toMinorUnits(amount: bigint, quote: FxQuote): bigint {
  const price = BigInt(quote.price);
  const num = amount * 10n ** BigInt(quote.decimals) * 100n;
  const den = price * 10n ** BigInt(USDC_DECIMALS);
  return (num * 2n + den) / (den * 2n);
}

/** "€185.19", in Turkish "185,19 €". Fixed locales, so server and browser print the same text. */
export function formatMinor(minor: bigint, currency: FxCurrency, t: T = en): string {
  const fmt = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  // Cents fit a double exactly far beyond any amount a hold can carry.
  const value = Number(minor) / 100;
  if (t.locale === "en") return fmt.format(value);
  // The sign after the number, as `t.money` writes dollars.
  const sign = fmt.formatToParts(value).find((p) => p.type === "currency")?.value ?? currency;
  const number = new Intl.NumberFormat("tr-TR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
  return `${number}\u00a0${sign}`;
}

/**
 * The estimate line for `amount`, or null with no quote or a non-positive amount.
 *
 * It does not look at the clock: freshness is decided once, on the server (reflector.ts drops a
 * stale price before it leaves). A browser clock that is off by minutes, as phones can be, must
 * not hide a line the server rendered, or the page would not hydrate.
 */
export function estimateLine(
  amount: bigint,
  quote: FxQuote | null,
  t: T = en,
): { value: string; label: string } | null {
  if (quote === null || amount <= 0n) return null;
  return {
    value: `≈ ${formatMinor(toMinorUnits(amount, quote), quote.currency, t)}`,
    label: quote.source === "demo" ? t("demo rate, not live") : t("Reflector, indicative"),
  };
}
