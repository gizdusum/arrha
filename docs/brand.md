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
| Released          | `#93a3b3` | grey 12%      | 7.1        | 6.4       | 5.9             | 5.2            | Label "Released"          |
| Expired           | `#c9b28a` | sand 12%      | 8.9        | 8.0       | 7.2             | 6.4            | Label "Expired"           |
| Declined          | `#93a3b3` | none          | 7.1        | 6.4       |                 |                | Solid `--control` border  |
| Cancelled         | `#93a3b3` | none          | 7.1        | 6.4       |                 |                | Dashed `--control` border |
| Focus             | `#f2a541` | none          | 8.9        | 8.0       |                 |                | 2px ring, 2px offset      |

**Held vs primary.** Both use amber, so they follow one rule: a **solid amber fill** with dark
text means "act" (the primary button), and **amber text on a tint** means "state" (held funds).
Held never uses a solid fill, and a primary button never uses a tint. Held tiles also carry a thin
amber border and the label "Held", so they read as a state even in greyscale.

**Terminal states** (released, expired, declined, cancelled) each look different, and none uses
amber or sea-glass: nothing about a closed hold asks for action or reads as a success.

**Mock** is orchid on purpose: it is outside the brand palette so that nothing mocked can be
mistaken for a real state.

### Dawn (light theme, v4)

Night is the default. Dawn is cold first light on the same water: blue-grey paper and deep water
ink, adopted from the design v4 token proposal (`design/v4/tokens`). The same roles with light
values, set on `:root[data-theme="dawn"]` in `globals.css`. Contrast is WCAG 2.1, the lowest of
`--bg`, `--surface`, `--raised` and the colour's own 10% tint on them.

| Token          | Night     | Dawn      | Dawn contrast (lowest)          |
| -------------- | --------- | --------- | ------------------------------- |
| `--bg`         | `#050b12` | `#e7eff1` |                                 |
| `--surface`    | `#0b1621` | `#f5f9fa` |                                 |
| `--raised`     | `#102030` | `#dce8eb` |                                 |
| `--line`       | `#1d2a38` | `#b9cbd1` | decorative                      |
| `--control`    | `#56708a` | `#597680` | 3.88 on raised                  |
| `--text`       | `#e6edf2` | `#122b37` | 9.80                            |
| `--muted`      | `#93a3b3` | `#425e6a` | 4.83                            |
| `--amber`      | `#f2a541` | `#804600` | 5.21 (text, links, focus)       |
| `--amber-fill` | `#f2a541` | `#f2a541` | fills only (button, held hatch) |
| `--on-amber`   | `#1a1105` | `#1a1105` | 9.09 on the fill                |
| `--sea`        | `#4fb3a9` | `#1c625c` | 4.97                            |
| `--danger`     | `#f3a39a` | `#8c372e` | 5.33                            |
| `--info`       | `#8fb8de` | `#2c5a85` | 5.03                            |
| `--mock`       | `#e9a8f5` | `#87289c` | 5.13                            |
| `--expired`    | `#c9b28a` | `#695033` | 5.24                            |

**Fill and ink.** `--amber` is the text amber (links, eyebrows, the focus ring, held figures) and
`--amber-fill` the surface amber (the primary button, the skip link, the held hatch, the active
chain dot). They are the same colour at night; at dawn the ink deepens so it stays legible, and
the fill keeps the brand amber with dark text, so a solid amber fill still means "act".

The choice is stored in `localStorage` (`arrha-theme`) and applied by `public/theme-init.js` in
`<head>` before the first paint (a file, so the `script-src 'self'` policy allows it); the toggle
is `components/site/theme-toggle.tsx`. The switch is a sweep in a view transition: the new
theme widens out from the toggle as a circle whose edge is a thin star-yellow scan line
(`--scan`), with a faint 12 px grid flickering just inside it (`--dur-theme`, 620ms,
`--ease-sweep`). Only where the browser has view transitions and motion is allowed; instant under
reduced motion and when the site is paused.

## Typography

- Headings and body: the system sans stack (`--sans`). Headings at weight 650 with
  `--tracking-tight`.
- Monospace (`--mono`) for addresses, amounts, balances, hashes, badges and status pills. Every
  number that can change uses `font-variant-numeric: tabular-nums`.
- **Display (v4)**: Manrope, a variable face (SIL Open Font License 1.1), self-hosted from
  `apps/web/src/fonts/manrope` with its licence beside it and loaded through `next/font/local`
  (`src/fonts/display.ts`, variable `--arrha-display-local`, read as `--display`). Weights 600 to
  750, `--tracking-display` -0.03em. Display headings on the public site and at the door only;
  the beta app, the wordmark, amounts and labels keep the system sans and mono.
- No external font requests.

One 7-step scale, shared by sans and mono. No other font size is allowed in `globals.css`.

| Token          | Size                        | Use                                                 |
| -------------- | --------------------------- | --------------------------------------------------- |
| `--fs-xs`      | 12px (0.75rem)              | Labels, pills, badges, tx hashes, stage names       |
| `--fs-sm`      | 14px (0.875rem)             | Meta, helper text, fine print, nav links            |
| `--fs-md`      | 16px (1rem)                 | Body and every input (no iOS zoom)                  |
| `--fs-lg`      | 20px (1.25rem)              | Card titles, row amounts, the lede, confirm prompt  |
| `--fs-xl`      | 28px (1.75rem)              | Balances, the approval amount, section titles       |
| `--fs-2xl`     | 40px (2.5rem)               | Page titles (clamped down from `--fs-xl` on phones) |
| `--fs-display` | clamp(2.25rem, 5vw, 3.5rem) | Landing hero only                                   |

Line heights: `--lh-tight` 1.15 (headings, big amounts), `--lh-snug` 1.3 (card titles, short
blocks), `--lh-body` 1.5. Tracking: `--tracking-tight` -0.02em (headings),
`--tracking-label` 0.04em (mono labels).

## Wordmark

Solid **Arrha** in `--text`, weight 800, -0.03em tracking, followed by a full stop in `--amber`:
**Arrha.** The dot is the only colour in the wordmark. No gradient anywhere. In HTML the dot is
`aria-hidden`, so the accessible name stays "Arrha".

**Lockup (v4)**: the seal mark (below) sits before the wordmark in the top bars and the footer
(`components/brand/mark.tsx`, `Wordmark`). The mark is decorative; the link's name is "Arrha". On
phones the app bar shows the mark alone, with "Arrha" kept as the link's name.

## The seal (emblem, v4)

An original seal (design/v4/emblem-seal): two angular piers and a dropped diamond between them,
the two sides of a hold and the pledge between them (in Roman law an arrha was often a ring). One
path on a 24 grid, `MARK_PATH` in `components/brand/mark.tsx`, filled `--amber-fill`. The ring
artwork (`public/emblem/ring.svg`) shows it set in a gold octagonal bezel.

- **Seal press**: the confirmation that a passkey approval went through (`SealPress`), only after
  the approval is confirmed, never before. One 250 ms press; reduced motion shows the sealed end
  state. At the door the seal presses before the leaves open.

## Favicon

The seal on a `#050b12` rounded square: `apps/web/src/app/icon.svg` (64 x 64, corner radius 14,
the mark scaled 2x from (8, 8)), and the designer's PNGs at 16, 32 and 48 px (`icon1` to `icon3`)
and the 180 px touch icon (`apple-icon.png`). The arrha.app holding page
(`apps/holding/src/favicon.svg`) still has the earlier "A" mark until it is replaced at launch.

## Arri (character, v4)

Arri, a small amber star with a gold seal ring.
One slot, `<Arri state size className />` in `components/arri/arri.tsx`, with seven states:
peek, greeting, sealing, guarding, refusing, releasing, dozing. The drawn star is in progress;
the slot shows a placeholder (amber disc, gold ring) with the same name, props and `data-arri`
attribute, so the swap is one file. Always decorative (`aria-hidden`) next to words that say the
same; on money screens it is small and never covers amounts or actions.

- **Where**: the door (greeting, refusing on a wrong code, sealing as it opens), the beta home
  (greeting; peek in the empty history), the wallet's approval confirmation (sealing, beside the
  seal press), the landing's booking still (peek).
- **Companion** (`components/arri/companion.tsx`, public pages only): one Arri travels with the
  reader in the empty gutter beside the content, next to the section being read. It rides that
  section's heading up the screen and stays there, hops to the other side (out, then in, never
  across the text) when the next section takes over, leans with the scroll's speed and follows
  the pointer with its eyes. It steps away while another Arri is on screen (the story, a page
  head, a close-up). Over the footer it glides into the footer's slot and becomes the footer's
  own Arri, waving at the far left: the closing pose on every page. Only where the gutter is wide
  enough, so never over text or actions; on phones the footer's Arri alone closes the page.
  Never on the door or inside the beta. Under reduced motion or the site's pause it keeps its
  place without springs or the hop.

## Page heroes (v4, "Arri on every page")

Every public page, the door, the beta home and the 404 open with a hero: the page's words on the
left, a stage on the right (below on phones) with an illustration set and Arri in the page's
mode (`components/page-hero`; `PageHead scene="..."`).

| Page            | Scene      | Set                                                           | Live             |
| --------------- | ---------- | ------------------------------------------------------------- | ---------------- |
| `/how-it-works` | explaining | a phone with the hold request; tap, passkey glow, "Held 200"  |                  |
| `/safety`       | guarding   | the gold ring as a shield; a +61 bounces off, "Refused"       | contracts match  |
| `/ledger`       | inspecting | three transaction rows under a magnifying glass               | the newest event |
| `/developers`   | building   | a small laptop typing verifyHold and buildCapture             |                  |
| `/roadmap`      | stargazing | rooftop and telescope; Built, Next, Later as a constellation  |                  |
| `/brand`        | posing     | the seal in its gold bezel, a light sweep                     |                  |
| `/privacy`      | reading    | a scroll unrolling, a lock                                    |                  |
| `/terms`        | reading    | the same scroll, signed, sealed with the ring                 |                  |
| 404             | lost       | a folded map turns the right way up; "Home is this way"       |                  |
| `/app`          | choosing   | close-up: a phone with "Front desk" and "Guest"               |                  |
| `/beta`         | greeting   | the arch (door-beta); Arri steps aside when the code is right |                  |

- **Arri's modes**: each stage renders `<Arri mode=... framing=... facing=...>`. Arri carries
  its own props in each mode (phone, magnifier, laptop, scroll, map), so the scene only sets
  the stage around it. /how-it-works and /app use the close-up framing; on /how-it-works the
  phone's `screen` turns from `approve` to `held` (at once in still frames).
- **Motion**: an entrance that plays once (layers rise, strokes draw, props pop in a stagger), one
  short action per scene that ends within five seconds, and a scroll parallax of three layers
  (backdrop, props, Arri) while the hero leaves the screen. Under reduced motion the stage shows
  the scene's finished frame and nothing moves. The backdrop fades out at the stage's edges.
- **Scroll grammar** (the landing's scroll system v2 at a smaller scale): on wide screens the
  hero pins for a short scrub (`.hero-track`, 165svh). One kinetic word per page, which the
  page's Arri mode acts on: Approve. (rises and glows), Never more. (slides up to the shield),
  On chain. (each letter swells under the lens), Build. (types in), Next. (rises to the
  stars), Arrha. (letters settle), Yours. and Agreed. (filled, then underlined like a
  signature). A glass-on-night card with one line about the page arrives with the scrub, and a
  dawn light grows under the stage. On phones the hero stays in the flow and plays as it comes
  up the screen.
- **One clock**: every scrub, parallax and the page's night-to-dawn sky run on one shared
  scroll clock (`components/site/scroll-clock.ts`, one passive listener, one frame per
  change, layout measured on resize only, nothing while off screen). Lenis drives the real window scroll, so smooth and native
  scrolling feed the same clock, on the landing and the subpages alike.
- **Pause motion**: a remembered "Pause motion" switch docked top right under the bar on every
  page in the site frame, the landing included: one control for everything that moves
  (`components/site/motion-switch.tsx`, `lib/motion/pause.ts`; applied before the first paint by
  `theme-init.js`). It also stops the backdrop's twinkle and drift.
- **The proof's flood** (`components/landing/proof-flood.tsx`, landing.css): as the landing's
  proof ("On chain, and open to check.") scrolls in, the page floods with Arri's star yellow
  (#f2a541), a clean circle with a thin bright rim that grows out of the round Arrha seal as
  it rises and presses (a clip, never a blend), and shrinks back on leaving; past the midpoint
  `html[data-flood]` swaps the colour tokens for dark ink on amber (7:1, `proof-flood.spec.ts`),
  and the night comes back as the section leaves. Scroll linked; instant under reduced motion
  and the pause. The proof shows two facts; the limits (testnet, not audited) stay in the bar's
  TESTNET pill, Safety, Known limits and the README.
- **Backdrop** (`components/site/site-backdrop.tsx`, chrome.css): behind every page in the site
  frame, after the arrha.app holding page. A lighter grey-blue sky band over the top 31% of the
  screen (26% on phones) with 78 tiny stars in six groups that twinkle at their own rhythms,
  the far shore and nine small lights (five on phones) where the sky meets the water, with no
  drawn horizon line, and the sea below. The sea is real water, not strokes: a small WebGL
  surface (`components/site/sea`) with swell and ripples in perspective (large near the viewer,
  fine toward the horizon), the sky's sheen on the slopes and each shore light's reflection
  stretched toward the viewer and broken by the ripples. Dawn uses the same sea in its own
  palette. Stars stay at most 1.5 px and 80% strength, so Arri is always the brightest star.
  Twinkle is opacity only. The sea draws at most 30 frames a second at 1.5 device pixels per
  CSS pixel at most, only while the tab is visible and the proof's flood is not over it.
  Reduced motion, the pause, no WebGL, weak devices and no JS all get a still frame of the same
  sea (`public/sea/*.jpg`, rendered from the same shader by `scripts/render-sea-stills.mjs`). Paused works like reduced motion: Lenis
  stops, heroes unpin and show their finished frame, and every animation and transition jumps
  to its end.
- **Decorative**: the stage is `aria-hidden`; the page's words say the same. Live reads use the
  same cached GET routes as the page (`/api/chain/ledger`, `/api/chain/contracts`).

## Background and motion

- **Money screens** (`/wallet`, `/merchant` and anything that shows balances or holds): static
  only. A faint cool haze at the top and a few horizontal ripple lines, drawn in CSS, anchored to
  the top of the page and faded out within one screen height. No animation.
- **Landing page** (`/`) only: a live canvas river (far-shore lights, ripples and reflections),
  `apps/web/src/components/river.tsx`. It pauses while the tab is hidden and draws one still
  frame under `prefers-reduced-motion: reduce`. Shore lights never sit behind text: a light that
  would fall inside the headline, kicker, lede or actions is not drawn.
- **Landing hero stage** (`apps/web/src/components/landing/hold-stage.tsx`): two devices play
  one hotel stay with the real components: the merchant's front desk (`StatusPill`, `HoldBar`,
  the capture field, the capture `Receipt`) and the guest's phone (the wallet's real
  `RequestTerms` approval sheet, then the wallet's `HoldBar` and guest receipts). Four 3 s steps:
  Request 200, Approve 200 held, Capture 140, Release 60. The devices are `inert` and
  `aria-hidden`; the step buttons and the caption say the same in text. The phone shows the
  real screens laid out at 340px and zoomed to 0.86, so its frame follows each step's height;
  the devices' box reserves the tallest step, so playing never shifts the page. On phones the
  step buttons and caption come first, then the desk as a strip, then the phone.
- **Fragments** (How it works, the rules): each carries a small "Screen from the guest wallet"
  or "Screen from the front desk" label, and its buttons are dimmed pictures, not controls.
- **Step buttons and pause control** (WCAG 2.2.2): picking a step pauses the loop and shows
  that step; Play resumes from it. The Pause / Play / Replay button (`motion-toggle.tsx`, state
  in `landing-motion.ts`) stops the stage and the river together. Both loops stop by themselves
  after three cycles (36 s) and rest on the last step. Under `prefers-reduced-motion: reduce`
  the button is hidden, because nothing moves, and the stage shows the last step.
- Every transition is switched off under `prefers-reduced-motion: reduce`.
- Nothing moves to attract attention near an amount, an approve button or a capture button. The
  landing hero stage is the one exception: its amounts are an illustration, with no action next to
  them.

## Space, shape, depth and motion (v2 tokens)

All of these live in `:root` in `apps/web/src/app/globals.css`. Every margin, padding, gap,
radius, shadow, duration and layer in the stylesheet is one of them; a one-off value is a bug.

**Space** (4px base): `--sp-1` 4, `--sp-2` 8, `--sp-3` 12, `--sp-4` 16, `--sp-5` 20, `--sp-6` 24,
`--sp-8` 32, `--sp-10` 40, `--sp-12` 48, `--sp-16` 64 (px). Page gutters: `--pad-x`
(clamp 16 to 40px) plus the safe-area insets.

**Radius**, concentric: an inner corner is the outer corner minus the gap between them.

| Token         | Value | Use                                  |
| ------------- | ----- | ------------------------------------ |
| `--r-card`    | 16px  | Cards, the landing panel             |
| `--r-row`     | 10px  | Rows, tiles and panels inside a card |
| `--r-control` | 10px  | Buttons, inputs, nav links           |
| `--r-chip`    | 6px   | Small chips, code, address boxes     |
| `--r-pill`    | 999px | Pills, badges, progress rails        |

**Elevation**: `--elev-1` (cards: a top highlight and a 2px shadow), `--elev-2` (sheets, share
panel, ConfirmAction), `--elev-3` (landing panel, dialogs).

**Motion**: `--dur-press` 100ms (button `:active`, scale 0.98), `--dur-state` 180ms (colour,
pills, row backgrounds), `--dur-sheet` 240ms (receipts, progress and confirm panels entering),
`--dur-bar` 240ms (hold bar segments). Enters use `--ease-out` cubic-bezier(0.23, 1, 0.32, 1);
things that move on screen use `--ease-in-out` cubic-bezier(0.65, 0, 0.35, 1); colour and hover
use `ease`. Never `transition: all`. Hover styles sit inside
`@media (hover: hover) and (pointer: fine)` so taps on a phone never stick. Every animation is
off under `prefers-reduced-motion: reduce`.

**Layers**: `--z-below` -1 (river and water), `--z-bar` 10 (sticky top bar), `--z-sheet` 20,
`--z-toast` 30, `--z-skip` 40 (the skip link when focused). No other z-index.

**Colour details**: `--amber-line` (amber hairlines), `--amber-wash` (hover on amber rows),
`--amber-hatch` and `--held-hatch` (the held stripe), `--free-fill` (free funds in a bar),
`--scrim` (behind the top bar and sheets), `--qr-ink` and `--qr-paper`, plus the terminal-state
colours above (`--released`, `--expired` and their `-bg` tints).

**Sizes**: `--tap` 44px (every tap target), `--content-max` 1080px (page column and top bar).
iPhone: `viewport-fit=cover` and `env(safe-area-inset-*)` padding on the top bar, page and footer.

## Components

Shared React components live in `apps/web/src/components/ui/` and are imported from
`@/components/ui`. Each has a pure model (`*-model.ts`) with unit tests in `models.test.ts`, so
copy rules are tested without a browser. Every state renders at `/design-system` in development
(it returns 404 in production); `e2e/design-system.spec.ts` covers focus, announcements and the
chrome. Amounts are `Amount` (bigint, 7 decimals) and formatted with `formatUsdc`.

### Landing v3 and the beta entry

The landing (`app/page.tsx`, styles in `app/landing.css`) explains the product end to end:
hero with the stage; the problem (five uses with held, charged and freed amounts, each with a
`HoldBar`); how it works in three steps with real fragments; five rules the contract enforces,
each next to the UI that shows it (over-capture copy, expired pill and receipt, the wallet's
held-funds refusal, the passkey chain stages, the fee sponsor's allowlist with real deny codes);
escrow comparison; testnet proof; the SDK snippet; the beta section; a plain FAQ.

- **Beta gate** (`components/beta/`): `beta-gate.ts` reads `GET /api/beta/status` once (404 or
  `enabled: false` means no gate). `BetaCta` reads "Join the beta" and leads to `#beta` (or
  `/beta`) while locked, and "Open the merchant console" otherwise; `SecondaryCta` reads "See
  how it works" while locked and "Open the guest wallet" otherwise, so the row never shifts.
- **BetaPanel**: locked, two cards (on `/beta` the code entry first with Unlock as the primary
  button; on the landing the request first): request access (the arrha.app waitlist form, posting to
  `/api/waitlist` on the same origin, with the privacy notice link) and "Have a beta code?"
  (posts to `/api/beta/unlock`, then opens `/merchant`). Open or unlocked: the two ways in.
  The `/beta` page is the same panel under a short explainer.
- Every page footer says "Testnet prototype. Built on Stellar. Not audited."

### Site chrome v4 (`app/chrome.css`, `components/site/`)

- **Top bar**: the lockup, the site links (How it works, Safety, Ledger, Developers), one way
  inside ("Enter the beta" to the door while locked, "Open the app" once open), the Testnet badge
  and the theme toggle. Below 900px the site links move into a
  **Menu** sheet (a modal `<dialog>` from the right: focus stays inside, Escape and the backdrop
  close it, focus returns to Menu); below 560px the theme toggle moves into the sheet too, so the
  bar stays on one row.
- **Floating bar** on the landing and the public pages (`app/(site)/layout.tsx`): the bar
  overlays the page (`--bar-h`) and its background is a pill layer. On the landing it is clear over
  the opening and floats once the opening has scrolled away (`data-nav` on `<html>`); the other
  public pages float from the start. Only paint changes, never the bar's size. The money screens
  keep the solid bar.
- **Smooth scrolling** (Lenis, from npm, in this app's own bundle) on the landing and the public
  pages only; off under `prefers-reduced-motion: reduce`, and touch keeps native scrolling.
- **Motion on the public site** (`components/site/site-motion.tsx`): on the landing a fixed sky
  behind the page warms from night towards dawn as the visitor reads to the end (backdrop only,
  so text contrast stays the night theme's; off in the dawn theme). Sections below the first
  screen rise in once with a 70 ms stagger of their children (opacity and transform only, never
  for sections already on screen, none without scripts or under reduced motion). Page titles
  rise in on load over a short amber horizon line.
- **Footer** on every page: a sign-off ("The money stays where it is. Only what was used ever
  moves.") over a horizon line with the seal, then Arri waving at the far left (where the companion lands), the wordmark, the slogan
  and its line (`lib/slogan.ts`: "Pay the real amount." / "Approve a limit once. Pay only
  for what you use.") and Arrha on X, four columns (Product, Project, Support, Legal), and the name
  set large and faint as the last line (decorative). The plain facts (testnet, not audited, test
  USDC only) are on the landing's proof, Safety and Known limits.

### Two worlds (v4): the door and the app shell

- **The door** (`/beta`, `app/beta/door.tsx`): its own frame (lockup, "Testnet beta", "Back to
  the site"). A night photograph of a stone arch with two dark leaves, the seal and Arri; the
  form beside it. The code is one ordinary text field shown as `ARRHA-` and six slots. A wrong code
  is answered in words, with a 300 ms shake of the field and Arri; a right one lights the slots,
  presses the seal, parts the leaves (520 ms) and loads the beta home after 780 ms (at once under
  reduced motion). "No code yet?" leads to the waitlist.
- **The app shell** (`components/app-shell`, `app/(app)/layout.tsx`) for `/app`, `/merchant` and
  `/wallet`: a solid bar on phones and tablets, a side rail from 1100px. The lockup, a "Beta"
  chip, the sections (Overview, Front desk, Guest wallet; "Home", "Desk", "Guest" on phones), the
  Testnet badge, the theme toggle and "Leave the beta" (ends the pass; "Back to the site" when the
  build has no gate). A one-line footer: testnet, not audited, test USDC only. No site links, no
  rich footer, no smooth scrolling.

### Global chrome (root layout, nothing to add per page)

- **Skip link**: "Skip to content", the first tab stop, visible only when focused; jumps to
  `<main id="main">`.
- **SiteNav** (v3, kept for reference; the app shell's `AppNav` follows the same rules): the persona links. The current page has `aria-current="page"`, full text colour
  and a 2px amber underline (no weight change). Below 560px the labels shorten to "Merchant" and
  "Guest" and the Testnet badge drops its dot but keeps its word, so the bar stays on one row.
  Every link carries its full label as `aria-label` ("Merchant", "Guest wallet"), whichever
  label CSS shows (audit A2-01, A2-04).
- **Top bar**: sticky, content aligned to `--content-max`, on `--bar-scrim` (0.9) with a 16px
  blur, so text scrolling under it reads as blurred, not overlaid (A2-05).
- **Footer**: see Site chrome v4; its base line items never break inside (A2-07).
- **404** (`app/not-found.tsx`): the landing's river, "This page does not exist.", the two
  ways in (through the beta entry when the gate is on) and a link home (A2-03).
- **LiveRegionProvider**: the page's one `role="status"` polite live region. Pages never add
  their own; call `const announce = useAnnounce(); announce("One sentence.")`.
  `ActionError` keeps `role="alert"` for errors that need attention now.
- **Buttons** (`.btn`, `.btn-primary`, `.btn-ghost`): 44px high, press scales to 0.98 in
  `--dur-press`, a 2px amber focus ring with a 2px offset, hover only on fine pointers. Ghost
  has a `--line-strong` hairline so it reads as a button. Disabled is one look for every
  variant, ghost included: `--raised` fill, a solid `--line-strong` border, `--muted` text.
  A dashed border means mock and nothing else (A2-09, A2-43): the requested outline of a hold
  bar is solid, and a cancelled pill is hollow with its word struck through. The
  design-system page shows each variant at rest, hover, focus, pressed and disabled.
- **Dates** (`components/ui/time.ts`): one format for the whole app (A2-06, G-07). 24-hour
  en-GB in the reader's zone, "21 Dec, 10:00"; the year only when it is not this year, "3 Jan
  2027, 10:00"; the zone only where a deadline is the point, "21 Dec, 10:00 GMT+3",
  always as an offset (`shortOffset`, so "GMT+5:30", never "IST") (`formatDeadline`: approval terms, chain details). Receipts show the time alone,
  `formatTime`: "22:24". `formatDate` in the kit and `when`/`until` in the wallet copy wrap
  these. Content that depends on the reader's clock renders after `useMounted()`.

### ArriWorkGhost

Arri as a ghost over the page while an action is with the network, with a new line every 3 s.
Mounted once in the app shell (`components/arri/arri-work-ghost.tsx`). The code that runs an action
calls `beginArriWork(kind)` (`arri-work.ts`) and then `done()`, `fail()` or `stop()`; wallet actions
get this from `useChainAction`. All text is in `arri-lines.ts`.

- It is decoration: no clicks, no focus, `aria-hidden`. `ChainProgress` stays the truthful status.
- Never over the device's passkey prompt (`openPasskeyPrompt`), never over an error, and at most
  650 ms after a success.
- An element with `data-arri-stage` keeps Arri inside itself (the desk panel of the wide demo).

### ChainProgress

The five states of an on-chain action. Put it directly under the button that started it.

| Prop        | Type                                                                            | Default             | Notes                                                |
| ----------- | ------------------------------------------------------------------------------- | ------------------- | ---------------------------------------------------- |
| `step`      | `"idle" \| "signing" \| "submitted" \| "confirming" \| "confirmed" \| "failed"` |                     | `idle` renders nothing                               |
| `signer`    | `"passkey" \| "merchant-key" \| "mock"`                                         |                     | Words of the first stage and the signing line        |
| `txHash`    | `string \| null`                                                                | `null`              | Shown as soon as known; "Pending tx" until confirmed |
| `failedAt`  | `0 \| 1 \| 2`                                                                   | 0, or 2 with a hash | Which stage failed                                   |
| `outcome`   | `string`                                                                        |                     | `confirmed`: the receipt sentence                    |
| `error`     | `string`                                                                        |                     | `failed`: what happened                              |
| `moved`     | `string`                                                                        | "Nothing moved."    | `failed`: whether money moved                        |
| `cancelled` | `boolean`                                                                       | false               | Passkey prompt dismissed: muted, not red             |
| `mock`      | `boolean`                                                                       | `signer === "mock"` | Mock copy (below), a Mock chip, never a tx link      |

| State      | Button label (`chainButtonLabel`)                | Status line                                                                  |
| ---------- | ------------------------------------------------ | ---------------------------------------------------------------------------- |
| signing    | "Waiting for Face ID…" (device word), "Signing…" | "Approve on this device with Face ID, your fingerprint or your screen lock." |
| submitted  | "Sending…"                                       | "Sending. This takes about 5 seconds." + tx under "Proof"                    |
| confirming | "Confirming…"                                    | "Almost done, confirming (a few seconds)." Sweep after 800ms                 |
| confirmed  | the idle label                                   | `outcome`, then show a `Receipt` in its place                                |
| failed     | "Try again"                                      | `error` + `moved`; focus moves to this line                                  |
| cancelled  | "Try again"                                      | "Approval cancelled. Nothing was signed." (muted)                            |

Every state change is announced once through the live region. Disable the button and any
conflicting action while `chainBusy(step)` is true. No percentages: the rails show stages only.

**Focus** moves to the status line only when the step changes into `failed`. A progress rendered
already failed (a page load, the examples on `/design-system`) never takes focus, so render
`ChainProgress` from `idle` and let it change.

**Everyday words (beta UX, 21 Dec).** On testnet the three stages read "Approve with Face ID"
(or "Sign" for the desk key), "Sending" and "Confirmed"; the transaction link sits under a
"Proof" fold (`ProofLink`), not in the main line. Amounts in the main flow read "$200"
(`formatMoney`) with one quiet "test USDC" note per amount block (`TestUsdcNote`); the exact USDC
figure, addresses, rule ids and ledgers live under "Details". The desk says "Charge", not
"Capture". Never claim real dollars: it is test money.

**Device words (iPhone and Android alike).** The unlock word follows the device
(`lib/device/unlock-words.ts`, `useUnlockWords()`): "Face ID" and iCloud Keychain on iPhone and
iPad, "Touch ID" on a Mac, "fingerprint or screen lock" and Google Password Manager on Android,
and the neutral "Face ID or fingerprint" (both managers named) elsewhere and on the server render,
so hydration never mismatches. Pass the word to `chainStages(..., unlock)` and
`chainButtonLabel(..., unlock)`; without one they use `DEFAULT_UNLOCK`. Copy that every visitor
reads the same (the home steps, the desk) stays neutral. Phone layouts are chosen by width, never
by user agent, so an Android phone gets the same phone layout as an iPhone.

**Mock backend.** With `mock` (or the signer `"mock"`) nothing may claim Stellar, a ledger or the
chain. The stages read "Prepare" (or "Approve with" the device word for a demo passkey wallet), "Save in
this browser" and "Update the demo". The button reads "Preparing…", "Saving…" and "Updating…".
The status lines read "Saving in this browser (offline demo).", "Updating the demo." and, without
an `outcome`, "Done in the offline demo." Pass the same `mock` to `chainButtonLabel(step, label,
signer, mock)`; its default also follows the signer. A unit test fails if any mock string names
Stellar, testnet, a ledger or the chain.

### Receipt

The outcome of a money action, in place: what moved, then what did not.

| Prop           | Type                                                                                             | Notes                                           |
| -------------- | ------------------------------------------------------------------------------------------------ | ----------------------------------------------- |
| `kind`         | `"approve" \| "decline" \| "cancel" \| "capture" \| "release" \| "send" \| "remove" \| "expire"` |                                                 |
| `perspective`  | `"merchant" \| "guest"`                                                                          | The same event reads differently to each side   |
| `amount`       | `Amount`                                                                                         | Held, captured, released, sent or freed         |
| `released`     | `Amount`                                                                                         | capture: released to the guest in the same step |
| `remaining`    | `Amount`                                                                                         | capture: still held after a partial capture     |
| `count`        | `number`                                                                                         | remove: how many closed holds                   |
| `counterparty` | `string`                                                                                         | Merchant name, "the guest" or a short address   |
| `txHash`       | `string \| null`                                                                                 | A "View tx" link                                |
| `at`           | ISO string                                                                                       | Shown as a time                                 |
| `mock`         | `boolean`                                                                                        | "Offline demo" instead of a tx link             |
| `onDismiss`    | `() => void`                                                                                     | Adds a dismiss button                           |
| `announce`     | `boolean`, default true                                                                          | Read it out when it appears                     |

Examples: merchant capture "Captured 140.00 USDC." / "60.00 released to the guest. The hold is
closed."; guest approve "Held 200.00 USDC for Hotel Galata." / "The money is still in your
wallet. Nothing was sent." The mark is a sea check for money that moved, an amber check for a
new hold, and a grey bar, never a check, for closed-without-moving (decline, cancel, expire,
remove), on the desk and in the wallet alike (A2-40). `receiptText(input)` gives the two
sentences for history rows or toasts.

### HoldBar

The signature visual: one bar of free, held, captured and released funds, drawn as SVG (the CSP
allows no inline styles).

| Prop                                   | Type                       | Default | Notes                                                         |
| -------------------------------------- | -------------------------- | ------- | ------------------------------------------------------------- |
| `free`, `held`, `captured`, `released` | `Amount`                   |         | Pass the ones that apply; zero segments are not drawn         |
| `legend`                               | `boolean \| SegmentKind[]` | false   | Legend with figures; `true` lists every kind passed in        |
| `size`                                 | `"md" \| "lg"`             | `"md"`  | 12px for rows and balances, 28px for the landing and approval |
| `caption`                              | `string`                   |         | Visible caption above the bar                                 |

Wallet: `free` + `held`. One hold: `held` + `captured` + `released` out of the authorized amount.
Free is water, held is the amber hatch, captured is sea-glass, released is `--control` grey.

**Captured is a sea-glass fill, everywhere** (decided 18 Dec 2026, replacing the landing's old
dashed outline). Captured money is a finished outcome, and sea-glass already means that in the
Captured pill, the receipt mark and the timeline. A thin dashed outline read as "empty" or
"pending", and at bar height it was hard to see. The landing panel, the wallet and the console
all draw captured funds the same way.
Segments keep the order free, held, captured, released; a non-zero segment is at least 3% wide.
The bar's accessible name is the summary, e.g. "300.00 free, 200.00 held (USDC)".

### ConfirmAction

Asks before money moves. Render it in place of the action row.

| Prop           | Type                                                       | Notes                                             |
| -------------- | ---------------------------------------------------------- | ------------------------------------------------- |
| `kind`         | `"capture" \| "release" \| "cancel" \| "remove" \| "send"` |                                                   |
| `amount`       | `Amount`                                                   | Capture, release or send amount                   |
| `releaseRest`  | `Amount`                                                   | capture: released in the same step                |
| `keepHeld`     | `Amount`                                                   | capture: stays held after a partial capture       |
| `count`        | `number`                                                   | remove                                            |
| `counterparty` | `string`                                                   | Default "the guest"                               |
| `onConfirm`    | `() => void`                                               | Runs the action; the panel stays open             |
| `onBack`       | `() => void`                                               | Escape does the same; return focus to the trigger |
| `busyLabel`    | `string \| null`                                           | While running: both buttons disabled              |
| `children`     | node                                                       | Put the `ChainProgress` here                      |

Example: "Capture 140.00 USDC and release 60.00 to the guest?" with "Capture 140.00" and "Back",
and the note "This closes the hold. It cannot be undone." Focus lands on the question, never on
the confirm button, so a repeated Enter cannot confirm. The way back is never labelled "Cancel".

### MockBanner, MockBadge, TxLink, StatusPill

- **MockBanner**: once per page under the page head on the mock backend. Default text "Offline
  demo: nothing here is on chain. Holds and balances live in this browser." Keep the orchid
  `MockBadge` once per screen, next to behaviour that differs from the real app. Marks that
  repeat (one per row or receipt) use `<MockBadge quiet />`, muted with no orchid; Receipt and
  ChainProgress say "Offline demo" in muted text (A2-08).
- **Address** `{ value, full?, label? }`: the address (short, or every character with `full`).
  The short form is a button, "Show full {label}: G…", that opens the whole address in place,
  since a `title` never shows on touch (G-08). Then a 44 px copy icon button named "Copy {label} {value}" (`label`
  defaults to "address", e.g. "merchant address"). On copy the icon turns into a check and the
  live region says "Merchant address copied."; if the browser refuses, a cross and "Could not
  copy the merchant address. Select it and copy it by hand." It returns to idle after 1.5 s.
  `CopyButton { text, what? }` announces the same way.
- **TxLink** `{ hash, pending? }`: "View tx" (or "Pending tx") plus the short hash, opens
  stellar.expert in a new tab; the accessible name carries the full hash.
- **StatusPill** `{ status }`: one look per hold status, as in the States table.
