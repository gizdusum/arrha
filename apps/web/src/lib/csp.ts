/**
 * The app's Content-Security-Policy, sent by the proxy (src/proxy.ts) on every page with a fresh
 * nonce. Next.js reads the nonce from the request's policy while it renders and puts it on its
 * own inline scripts (the `self.__next_f.push` bootstrap), so `script-src` needs no
 * `'unsafe-inline'`: an injected inline script does not know the nonce and does not run. This
 * matters because the merchant desk keeps its testnet demo key in the tab's sessionStorage.
 *
 * Production:
 *   script-src 'self' 'nonce-…': Next's chunks and /theme-init.js are files from the site; the
 *     inline bootstrap carries the nonce. No 'unsafe-inline', no 'unsafe-eval'.
 *   style-src 'self': the CSS is in files; no inline style attributes are rendered.
 *   img-src data: the hold QR code is a data: URL.
 *   connect-src: the Stellar testnet RPC (Soroban), friendbot (merchant demo account setup) and
 *     the smart-account indexer the passkey kit queries.
 * Development (`next dev`) adds 'unsafe-eval' (React's dev stacks) and style 'unsafe-inline'
 * (dev injects its CSS as <style> tags). Neither is in a production build.
 */

export const CONNECT_ORIGINS = [
  "https://soroban-testnet.stellar.org",
  "https://friendbot.stellar.org",
  "https://testnet.mercurydata.app",
] as const;

export interface CspOptions {
  /** `next dev`: adds what the dev server needs (see above). */
  dev: boolean;
  /** Served over https: adds `upgrade-insecure-requests` (not on a plain-http localhost). */
  https: boolean;
}

/** A fresh nonce: 16 random bytes, base64. */
export function newNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

/** The policy for one response, as one header value. */
export function contentSecurityPolicy(nonce: string, { dev, https }: CspOptions): string {
  const directives = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}'${dev ? " 'unsafe-eval'" : ""}`,
    `style-src 'self'${dev ? " 'unsafe-inline'" : ""}`,
    "img-src 'self' data:",
    "font-src 'self'",
    `connect-src 'self' ${CONNECT_ORIGINS.join(" ")}`,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    // Same origin only: the guided demo (/app/demo) shows the real wallet in a phone frame
    // beside the desk on wide screens. No other site may frame any page.
    "frame-ancestors 'self'",
  ];
  if (https) directives.push("upgrade-insecure-requests");
  return directives.join("; ");
}
