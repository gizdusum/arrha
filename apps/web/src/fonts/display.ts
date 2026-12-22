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

/**
 * Manrope's Latin Extended letters (Turkish ğ, ş, İ). A family of its own with its range, so a
 * browser downloads it only for a page that has such a letter, never for an English one.
 */
export const displayExt = localFont({
  src: "./manrope/manrope-latin-ext-wght-normal.woff2",
  weight: "200 800",
  display: "swap",
  preload: false,
  adjustFontFallback: false,
  variable: "--arrha-display-ext",
  declarations: [
    {
      prop: "unicode-range",
      value:
        "U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C4,U+2113,U+2C60-2C7F,U+A720-A7FF",
    },
  ],
});
