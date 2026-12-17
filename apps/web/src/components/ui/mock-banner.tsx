import type { ReactNode } from "react";

/**
 * The one page-level mock notice (audit W-05). Put it once under the top bar on a page that runs
 * the mock backend; keep `MockBadge` only next to behaviour that differs from the real app.
 */
export function MockBanner({
  children = "Offline demo: nothing here is on chain. Holds and balances live in this browser.",
}: {
  children?: ReactNode;
}) {
  return (
    <p className="mock-banner" data-testid="mock-banner">
      <span className="badge badge-mock">Mock</span>
      <span>{children}</span>
    </p>
  );
}
