"use client";

/**
 * Renders nothing. It exists so that `next/dynamic` lists the testnet merchant code (and with it
 * the Stellar SDK chunks) as preload hints in the desk's HTML: the browser then downloads them in
 * parallel with the page's own chunks instead of after hydration, and the first-run setup card
 * appears sooner. `use-merchant.ts` and `lib/arrha/index.ts` load the same chunks with
 * `import()`, which then come from the cache.
 */
import "@/lib/merchant/testnet-merchant";

export default function ChainPreload() {
  return null;
}
