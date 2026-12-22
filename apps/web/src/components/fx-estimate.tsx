"use client";

import { Suspense, createContext, use, type ReactNode } from "react";
import { useT } from "@/lib/i18n/client";
import { estimateLine, type FxQuote } from "@/lib/fx/quote";

/**
 * The local-currency estimate under a USDC amount ("≈ €184.20 · Reflector, indicative").
 * Display only: the USDC figure stays the one amount that is signed or captured.
 *
 * The page starts the server-side oracle read and hands the promise down through `FxProvider`,
 * so the page does not wait for it and no API route is needed. No provider, no quote, a stale
 * quote or a failed read: the line is simply not there.
 */
const FxContext = createContext<Promise<FxQuote | null> | null>(null);

export function FxProvider({
  quote,
  children,
}: {
  quote: Promise<FxQuote | null>;
  children: ReactNode;
}) {
  return <FxContext value={quote}>{children}</FxContext>;
}

export function FxEstimate({
  amount,
  className,
}: {
  amount: bigint;
  className?: string | undefined;
}) {
  const quote = use(FxContext);
  if (quote === null) return null;
  return (
    <Suspense fallback={null}>
      <Line amount={amount} quote={quote} className={className} />
    </Suspense>
  );
}

function Line({
  amount,
  quote,
  className,
}: {
  amount: bigint;
  quote: Promise<FxQuote | null>;
  className: string | undefined;
}) {
  const t = useT();
  // Only formats: the server already dropped a stale price, and the browser's clock is not
  // trusted to judge it again (a skewed phone clock would break hydration).
  const line = estimateLine(amount, use(quote), t);
  if (!line) return null;
  return (
    <span
      className={className ? `fx-estimate ${className}` : "fx-estimate"}
      data-testid="fx-estimate"
    >
      {line.value} <span className="fx-estimate-note">({line.label})</span>
    </span>
  );
}
