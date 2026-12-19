import localFont from "next/font/local";

/**
 * Manrope, self-hosted (OFL, src/fonts/manrope): display headings on the public site and at the
 * door only. The money screens keep the system sans. next/font preloads it where it is used and
 * sizes the fallback to match, so the swap does not move the page. The class sets
 * `--arrha-display-local`; the CSS reads it through `--display`.
 */
export const display = localFont({
  src: "./manrope/manrope-latin-wght-normal.woff2",
  weight: "200 800",
  display: "swap",
  variable: "--arrha-display-local",
  fallback: ["ui-sans-serif", "system-ui", "sans-serif"],
});
