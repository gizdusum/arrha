# Arrha brand: Bosphorus night

This file is the single source of truth for how Arrha looks. `apps/web/src/app/globals.css`
implements it, and the holding page follows it. Change a value here first, then in code.

## The name

_Arrha_ is the Roman law term for earnest money: a pledge given when a deal is made, which binds
both sides until it is completed. A card-style hold is the same idea: the payer sets funds aside
for a merchant now, and the merchant takes what is owed later. Always written **Arrha**, with a
capital A, never "Arra" or "Ara".

Slogan: **Authorize now, capture later, in USDC.**

Wording rules: say "Built on Stellar". Do not use the Stellar logo or imply SDF affiliation. Never
use "earn", "yield" or "interest". Never use the em dash.

## The look

Night on the Bosphorus: deep blue-black water, a cool haze over it, and the warm amber lights of
the far shore. Calm and minimal, with monospace accents. One warm colour (amber) marks the thing to
act on; everything else stays cool.

## Colour tokens

Contrast is WCAG 2.1, measured against `--surface` (`#0b1621`) unless noted. Every text colour
also passes AA on `--bg` and `--raised`.

### Surfaces and lines

| Token           | Hex       | Role                                      | Contrast                           |
| --------------- | --------- | ----------------------------------------- | ---------------------------------- |
| `--bg`          | `#050b12` | Page background                           |                                    |
| `--surface`     | `#0b1621` | Cards                                     |                                    |
| `--raised`      | `#102030` | Inputs, hold rows, balance tiles          |                                    |
| `--line`        | `#1d2a38` | Card edges and dividers (decorative)      | 1.3:1                              |
| `--line-strong` | `#2c3e52` | Secondary dividers (decorative only)      | 1.7:1, too low for controls        |
| `--control`     | `#56708a` | Borders of inputs, buttons and checkboxes | 3.6:1, 3.2:1 on `--raised`, 3.8 bg |

Controls need a 3:1 border (WCAG 1.4.11). `#2c3e52` reaches only 1.5 to 1.8:1, so controls use
`--control` instead.

### Text and brand

| Token           | Hex           | Role                                                     | Contrast           |
| --------------- | ------------- | -------------------------------------------------------- | ------------------ |
| `--text`        | `#e6edf2`     | Body text, headings, wordmark                            | 15.4:1             |
| `--muted`       | `#93a3b3`     | Secondary text, labels, placeholders                     | 7.1:1 (6.4 raised) |
| `--amber`       | `#f2a541`     | Accent: links, eyebrows, focus ring, primary fill        | 8.9:1              |
| `--on-amber`    | `#1a1105`     | Text on an amber fill                                    | 9.1:1 on amber     |
| `--amber-hover` | `#f6b860`     | Primary button hover                                     |                    |
| `--sea`         | `#4fb3a9`     | Sea-glass: success and "Verified on chain"               | 7.3:1              |
| `--water`       | `143 184 222` | RGB of the night-water haze and ripples (alpha 3 to 10%) | decorative         |

### States

Each state is text in its colour, optionally on a tint of the same colour (14%, or 10% for Mock).
Tints are composited over the surface they sit on: cards use `--surface`, hold rows and balance
tiles use `--raised`.

| State             | Text      | Tint          | On surface | On raised | Tint on surface | Tint on raised | Non-colour cue            |
| ----------------- | --------- | ------------- | ---------- | --------- | --------------- | -------------- | ------------------------- |
| Held              | `#f2a541` | amber 14%     | 8.9        | 8.0       | 7.0             | 6.2            | Label "Held"              |
| Success, verified | `#4fb3a9` | sea-glass 14% | 7.3        | 6.6       | 5.8             | 5.1            | ✓ icon and label          |
| Error             | `#f3a39a` | error 14%     | 9.1        | 8.3       | 7.1             | 6.4            | ✕ icon, `role="alert"`    |
| Waiting for guest | `#8fb8de` | blue 14%      | 8.8        | 7.9       | 6.8             | 6.0            | Label "Waiting for guest" |
| Mock              | `#e9a8f5` | orchid 10%    | 9.9        | 9.0       | 8.2             | 7.3            | Dashed border, "Mock"     |
| Focus             | `#f2a541` | none          | 8.9        | 8.0       |                 |                | 2px ring, 2px offset      |

**Held vs primary.** Both use amber, so they follow one rule: a **solid amber fill** with dark
text means "act" (the primary button), and **amber text on a tint** means "state" (held funds).
Held never uses a solid fill, and a primary button never uses a tint. Held tiles also carry a thin
amber border and the label "Held", so they read as a state even in greyscale.

**Mock** is orchid on purpose: it is outside the brand palette so that nothing mocked can be
mistaken for a real state.

## Typography

- Headings and body: the system sans stack (`ui-sans-serif, -apple-system, ...`). Headings at
  weight 650 with -0.02em tracking.
- Monospace (`ui-monospace, "SF Mono", ...`) for addresses, amounts, balances, hashes, badges,
  status pills, eyebrows and the footer.
- No web fonts, no external font requests.

## Wordmark

Solid **Arrha** in `--text`, weight 800, -0.03em tracking, followed by a full stop in `--amber`:
**Arrha.** The dot is the only colour in the wordmark. No gradient anywhere. In HTML the dot is
`aria-hidden`, so the accessible name stays "Arrha".

## Favicon

A bold "A" in `#e6edf2` with a small amber (`#f2a541`) dot at its bottom right, on a `#050b12`
rounded square (64 x 64, corner radius 14). The "A" spans x 10.5 to 45.5 and y 12 to 52; the
dot is centred at (51.5, 48) with radius 4.5. `apps/web/src/app/icon.svg` and
`apps/holding/src/favicon.svg` must stay byte-identical.

## Background and motion

- **Money screens** (`/wallet`, `/merchant` and anything that shows balances or holds): static
  only. A faint cool haze at the top and a few horizontal ripple lines, drawn in CSS, anchored to
  the top of the page and faded out within one screen height. No animation.
- **Landing page** (`/`) only: a live canvas river (far-shore lights, ripples and reflections),
  `apps/web/src/components/river.tsx`. It pauses while the tab is hidden and draws one still
  frame under `prefers-reduced-motion: reduce`.
- **Landing hold flow** (`apps/web/src/components/hold-flow.tsx`): a CSS-only 12 s loop of the
  hotel example (500 USDC wallet, 200 held, 140 captured, 60 released) in four 3 s phases. Held
  funds are hatched amber, captured funds become an empty dashed outline (they left the wallet),
  released funds return to the water colour. The panel is `aria-hidden`; the numbered steps below
  it say the same in text. Under `prefers-reduced-motion: reduce` the panel shows the final state
  and nothing moves.
- Every transition is switched off under `prefers-reduced-motion: reduce`.
- Nothing moves to attract attention near an amount, an approve button or a capture button. The
  landing hold flow is the one exception: its amounts are an illustration, with no action next to
  them.

## Shape and layout

- Radius: 14px for cards, 10px for inputs and buttons, pills fully rounded.
- Tap targets: at least 44px high (`--tap`).
- iPhone: `viewport-fit=cover` and `env(safe-area-inset-*)` padding on the top bar, page and footer.
