---
name: arrha-colors
description: The Arrha colour system, yellow on near black. Use it for any UI, colour, theme, CSS, token, icon, illustration, Arri mascot, screenshot or design-system work in this repository (apps/web, the beta app, the landing site, the wallet, the front desk, the guided demo, the beta door, emblems and favicons), and before adding or changing any colour value.
---

# Arrha colours: yellow on black

Arrha is one vivid yellow on near black. Yellow marks the one thing to act on or look at; everything
else is black, white and grey. The app on a phone is the priority: check 390 px (iPhone), 412 px
(Android) and 1440 px.

## Where the colours live

- `apps/web/src/app/globals.css`: the tokens. Night is `:root`, the day theme is
  `:root[data-theme="dawn"]`. Every page reads these, so a colour change happens here, once.
- `apps/web/src/app/brand.css`, `chrome.css`, page CSS: use `var(--token)`, never a new hex.
- Hex values are allowed only where CSS variables cannot reach: SVG art (`src/components/arri/*`,
  `public/emblem/*.svg`, `src/app/icon.svg`), canvas code (`river.tsx`, `sea-gl.ts`), QR codes,
  `themeColor` (`layout.tsx`, `site/theme.ts`, `public/theme-init.js`). Use the values below.
- No inline `style` attributes (nonce CSP). Colour goes through classes and tokens.

## The palette (night, the default)

| Role | Token | Hex |
| --- | --- | --- |
| Page | `--bg` | `#0a0a0a` |
| Cards | `--surface` | `#141414` |
| Inputs, rows, raised | `--raised` | `#1c1c1c` |
| Hairlines | `--line` | `#262626` |
| Strong lines | `--line-strong` | `#333333` |
| Control borders | `--control` | `#6b6b6b` |
| Text | `--text` | `#f5f5f5` |
| Secondary text | `--muted` | `#a3a3a3` |
| **Arrha yellow** | `--yellow` | `#ffc629` |
| Yellow, hover / pressed light | `--yellow-hover` | `#ffd45c` |
| Text on yellow | `--on-yellow` | `#0a0a0a` |
| Success (captured, confirmed on chain) | `--sea` / `--ok` | `#3ddc84` |
| Danger (failed, refused) | `--danger` | `#ff6b6b` |
| Neutral info (waiting) | `--info` | `#e5e5e5` |
| Held money | `--held` | `var(--yellow)` |
| Focus ring | `--focus` | `var(--yellow)` |
| Demo only, never real | `--mock` | `#e9a8f5` |

Backgrounds are true neutral black and grey: no navy, no blue tint. Tints of a colour are the same
colour at low alpha (`--held-bg` is yellow at 14 %, `--ok-bg` and `--danger-bg` likewise).

`--amber`, `--amber-fill`, `--on-amber`, `--amber-hover` are older names kept as aliases of the
yellow tokens so existing CSS keeps working. New CSS uses `--yellow*`.

`--mock` (orchid) is the one colour outside the palette on purpose: it marks the offline demo so
pretend money never looks real. Use it only for the MOCK badge and demo-only notes.

### Where the yellow comes from

Arri the star mascot was drawn in amber `#f2a541` with highlights at hue 44 (`#ffd27a`). The Arrha
yellow is that highlight hue at full strength: `#ffc629` (hue 44, the warm side of yellow, so it
never turns green or lemon). The logo's full stop, the emblem, favicons and Arri's body all use it.

## Day theme ("dawn", black on paper)

Dawn stays: it is a real reading mode and the theme toggle in More is kept. It is the same identity
inverted: black ink on warm paper, yellow only as a fill.

| Role | Token | Hex |
| --- | --- | --- |
| Page | `--bg` | `#fafaf7` |
| Cards | `--surface` | `#ffffff` |
| Raised | `--raised` | `#efefea` |
| Text | `--text` | `#0a0a0a` |
| Secondary text | `--muted` | `#525252` |
| Yellow fills (buttons, bars) | `--amber-fill` | `#ffc629` |
| Accent text (gold ink) | `--amber` | `#6b5000` |
| Success ink | `--sea` | `#126b34` |
| Danger ink | `--danger` | `#b42318` |
| Focus ring | `--focus` | `#0a0a0a` |

Yellow text on white fails contrast (1.6:1), so at dawn any text that would be yellow uses the gold
ink `--amber` instead. Fills stay the true yellow with black text.

## Contrast rules (WCAG 2.2 AA)

- Body text 4.5:1, large text (24 px, or 19 px bold) and UI parts 3:1. Check every new pair.
- Measured: yellow on `--surface` 11.7:1; black on yellow 12.6:1; `--muted` on `--surface` 7.3:1;
  success 10.3:1; danger 6.6:1; dawn gold ink on white 7.2:1.
- **Text on a yellow fill is always black** (`--on-yellow`). Never white on yellow (1.6:1).
- Disabled controls keep 3:1 for their outline; never fade text under 4.5:1 if it must be read.

## What yellow is for

- The primary button: solid yellow, black text. One per screen.
- Key numbers: the amount held, the price being approved.
- Active and selected states: the current step, the active tab, the focus ring.
- Held money: the hatched part of the balance bar, the "on hold" swatch.
- Arri, the logo's full stop, the emblem.

## Where yellow must appear (keep it vivid)

The identity must read "yellow and black" at a glance on every phone screen. Black stays dominant,
yet a screen with no yellow on it is a bug. Every screen type carries these, at least:

| Screen | Yellow on it |
| --- | --- |
| Every app page (header) | The logo mark and its full stop; the dots of the More button; More's border when its sheet is open |
| Guest wallet | The balance figure (`.gw-amount-xl`, large text); the held part of the balance bar and its swatch; the held amount of an active hold; done steps of the timeline (yellow dot, black check, yellow line); the primary button |
| Approval sheet | The primary "Approve" button; the amount's accent |
| Result of a hold (charged, released, ended) | The headline's yellow accent bar; the timeline's done steps |
| Waiting (wallet ghost, setup, sending) | Arri, bright; the held part of the ghost bar |
| Guided demo | The step progress bar's done and current segments; both role badges (desk filled, guest outlined); the step numbers; the primary button |
| Beta home | The step numbers; the story's amounts ($200, $140, $60); the primary button; Arri |
| Front desk | The primary button; the held amounts; the active hold's accent |
| Beta door | The emblem, the eyebrow, the primary button, Arri |
| Landing | Arri, the full stop, the yellow lights on the water, the call to action |

Success green (`--sea`) is kept for "confirmed on chain" notes only; amounts and done steps are
yellow, not green.

Arri must always read as bright, warm, saturated yellow: body `#ffc629` with highlights to
`#fff4c2` and shading no darker than `#c28a00` (hue 42 to 47). Never amber-orange, brown or dim.
The friendly face (dark ink `#342019`) stays clearly visible. Raster art of Arri
(`public/hero/*.webp`) is re-tinted the same way: hue 45, saturation up, shadows lifted.

## What yellow must never be

- Small body text on black (it vibrates and tires the eye; use `--text` or `--muted`).
- Yellow text of any size on the dawn paper (use the gold ink `--amber`).
- A large fill: no yellow page backgrounds, card backgrounds or full-bleed hero bands. A soft glow
  at 8 % or less behind Arri is the limit.
- A second meaning: yellow is never "warning" or "error" (that is `--danger`) and never "success"
  (that is `--sea`).
- Decoration on several elements at once: if three things on a screen are yellow, two are wrong.

## Do and don't

Do:

```css
.btn-primary {
  background: var(--amber-fill);
  color: var(--on-amber);
}
.gw-hold .gw-amount {
  color: var(--held);
}
.card {
  background: var(--surface);
  border: 1px solid var(--line);
}
```

Don't:

```css
.note {
  color: #ffc629; /* small yellow body text, and a raw hex */
}
.hero {
  background: #ffc629; /* a large yellow fill */
}
.btn-primary {
  color: #fff; /* white on yellow fails contrast */
}
.panel {
  background: #0b1621; /* navy: the old theme */
}
```

## Arri

- Arri's body is the yellow family: `#ffc629`, highlights to `#fff4c2`, shading and outline in deep
  gold (`#c28a00` at the darkest), never orange or brown. Keep the drawings' own shading; shift hue
  and lift it, do not flatten. Props Arri holds (the phone) are neutral black and grey.
- Arri never looks angry: no frowns, no red faces, no shaking in anger. Worried is fine, angry is not.
- Arri respects `prefers-reduced-motion` and the site's motion toggle.

## Before you ship colour work

1. No new raw hex in page CSS: `git diff | grep -E "#[0-9a-fA-F]{6}"` shows only art, canvas or
   token lines.
2. Look at night and dawn, at 390, 412 and 1440 px.
3. Update the specs that pin colours (`e2e/site-v4.spec.ts`, `e2e/audit-2.spec.ts`,
   `e2e/design-system.spec.ts`).
4. No em dash anywhere (`pnpm lint:dashes`).
