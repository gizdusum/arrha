# Demo video

Plan and tooling for the DoraHacks demo video: silent, English subtitles burned in, 2:46 long
(3:00 with the optional Arri shot), 1920x1080. The final cut is planned for 28 Dec 2026.

Everything shown is Stellar testnet with test USDC. Nothing in the video may suggest real funds, an
audit, or more than the repository delivers (`docs/LIMITATIONS.md`).

> **The amounts below are from the first cut (17 to 19 Dec 2026) and are out of date.** The demo today
> is a hotel stay with **$200 held, $140 charged and $60 back**, from a wallet the faucet fills with
> **250 test USDC** ($50 free while $200 is held, $110 after checkout). The story, the storyboard, the
> phone steps and the scripts in `scripts/demo-video` still say 20, 5, 15 and 50. `storyboard.ts` and
> `record.ts` must be moved to today's amounts before the final recording, and this page after them.
> The runs at the end also used contracts that have since been replaced
> ([`DEPLOYMENT.md`](../DEPLOYMENT.md)).

## Story

1. The problem: some payments only know their final amount at the end.
2. The idea, on the landing page: authorize now, capture what was used, release the rest.
3. Hotel check-in: the front desk requests a 20 USDC hold; the guest creates a passkey wallet on a
   phone and approves the hold.
4. The wallet shows the money held but still in the guest's wallet; even the guest cannot spend it.
5. Checkout: the hold is verified on chain, 5 is captured, a capture over what is left fails, the
   other 15 is released.
6. The same run on stellar.expert.
   Optional, once the landing has it: Arri's four moves over the booking page (hold, time,
   capture, release), right after the idea.
7. Example uses from the landing page, clearly labelled as examples.
8. What this is not (testnet, test USDC, no audit), then "Built on Stellar" and the repository.

## Storyboard

`scripts/demo-video/storyboard.ts` is the source of truth for timing and subtitles; this table is
its output (`pnpm --filter @arrha/demo-video storyboard`). Each line is at most 12 words, plain
English, no dashes.

| #   | Time         | On screen                                                                                   | Subtitle                                                                                                                                                                                              | Proof                                                                                      |
| --- | ------------ | ------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| 1   | 0:00 to 0:06 | Title card: Arrha wordmark, card-style holds for USDC.                                      | "Some payments only know their final amount at the end."                                                                                                                                              | None; sets up the problem.                                                                 |
| 2   | 0:06 to 0:14 | Landing hero with the hold animation running.                                               | "A hotel, a charger, an AI agent: the bill comes later."<br>"Arrha holds the money first, in the customer's own wallet."                                                                              | The product's own definition, as on the landing and in the README.                         |
| 3   | 0:14 to 0:24 | Landing: the hotel steps (authorize, capture, release).                                     | "Authorize now. Capture what was used. Release the rest."                                                                                                                                             | None; explains the pattern before the live run.                                            |
| 4   | 0:24 to 0:38 | Landing: Arri's four moves over the booking (hold, time, capture, release).                 | "Held, not taken. The money stays with the guest."<br>"The hold ends at a set time. Not a minute longer."<br>"Only what was used. Never more than approved."<br>"The rest is free again, on its own." | None; the landing's own animation of the pattern.                                          |
| 5   | 0:38 to 0:44 | Merchant console: Set up the front desk, address appears.                                   | "Front desk: a fresh merchant account on Stellar testnet."                                                                                                                                            | Merchant account funded by friendbot, USDC trustline on testnet.                           |
| 6   | 0:44 to 0:50 | Merchant console: hold request for Room 204, QR and link.                                   | "It asks for a 20 USDC hold for Room 204."                                                                                                                                                            | The request names merchant, amount and end; nothing moves until the guest approves.        |
| 7   | 0:50 to 1:02 | Phone: the hold request, then Create wallet with passkey.                                   | "The guest opens the link on a phone."<br>"A passkey creates the wallet. No seed phrase."                                                                                                             | Wallet deployed by the Arrha factory with the guard installed.                             |
| 8   | 1:02 to 1:08 | Phone: balances fill in, 50.00 USDC.                                                        | "The demo faucet sends 50 test USDC."                                                                                                                                                                 | Test USDC transfer from the faucet account.                                                |
| 9   | 1:08 to 1:18 | Phone: Approve hold, then Active holds (1).                                                 | "The guest approves the hold with the passkey."<br>"Nothing is sent. The money stays in the wallet."                                                                                                  | add_context_rule on the wallet, signed by the passkey.                                     |
| 10  | 1:18 to 1:26 | Phone: Free 30.00, Held 20.00, Total 50.00.                                                 | "30 free, 20 held. All 50 still in the guest's wallet."                                                                                                                                               | Balances read from the chain.                                                              |
| 11  | 1:26 to 1:35 | Phone: send 31 USDC, refused: you can send up to 30.00 USDC.                                | "Even the guest cannot spend held funds."<br>"Sending 31 of the 30 free is refused."                                                                                                                  | The app refuses; on chain the guard refuses it too (testnet script run, contract tests).   |
| 12  | 1:35 to 1:43 | Merchant console: hold row Held, Verified on chain.                                         | "The front desk sees the hold, verified on chain."                                                                                                                                                    | verifyHold: Arrha wallet from the factory, guard on, rule for this merchant.               |
| 13  | 1:43 to 1:53 | Merchant console: capture 5, captured 5.00, still Held.                                     | "Checkout: the stay cost 5 USDC."<br>"The hotel captures 5 and keeps 15 held."                                                                                                                        | USDC transfer of 5 from the wallet to the merchant.                                        |
| 14  | 1:53 to 2:01 | Merchant console: capture 16, refused: larger than what is left.                            | "Taking more than what is left fails on chain."                                                                                                                                                       | Refused in the network's simulation; nothing moves.                                        |
| 15  | 2:01 to 2:09 | Merchant console: Release all, row moves to Released.                                       | "The other 15 is released to the guest."                                                                                                                                                              | Policy release, authorized by the merchant.                                                |
| 16  | 2:09 to 2:16 | Phone: Free 45.00, Held 0.00.                                                               | "The guest has 45 USDC left. Nothing is held."                                                                                                                                                        | Balances read from the chain.                                                              |
| 17  | 2:16 to 2:32 | stellar.expert: the guest wallet's calls (deploy, faucet, hold, capture), then the release. | "Every step is a real Stellar testnet transaction."<br>"Anyone can check them on stellar.expert."                                                                                                     | Public explorer pages of this run: the wallet, then the release transaction on the policy. |
| 18  | 2:32 to 2:44 | Landing: Example uses cards.                                                                | "The same hold fits rentals, EV charging, AI agents and orders."<br>"These are example uses, not integrations."                                                                                       | None; examples only.                                                                       |
| 19  | 2:44 to 2:52 | Card: what this demo is and is not.                                                         | "Testnet only, with test USDC. No audit yet."                                                                                                                                                         | Matches docs/LIMITATIONS.md.                                                               |
| 20  | 2:52 to 3:00 | Card: Arrha, Built on Stellar, github.com/gizdusum/arrha.                                   | "Built on Stellar. The code is open source."                                                                                                                                                          | Repository link.                                                                           |

Frames that come from a recording carry a small tag in the top left corner, drawn by the render:
"Scripted run" for anything Playwright drove, "Real iPhone · Face ID" for the owner's phone clip,
"stellar.expert" for the explorer, and "Sped up Nx" when a ledger wait was compressed.

## How to record: the choice

**Recommended: (c), a mix, in one real run.** Playwright drives the merchant console on the laptop
(reproducible, 1080p, labelled "Scripted run"), and the owner records only the guest side on the
iPhone with the screen recorder. Both sides act on the same hold, so the stellar.expert shot shows
the very transactions the viewer just watched.

Why not the others alone:

- **(a) Playwright only** works today and is what the draft below uses, but its passkey is a
  Chromium virtual authenticator: there is no Face ID sheet, and the guest is a desktop browser in
  a phone-sized window. The strongest proof in the video, a real person approving with Face ID,
  would be missing. It stays as the fallback: labelled honestly, it is still a real testnet run.
- **(b) Hand recording of both sides** means the owner has to drive the merchant console while
  holding the phone, and every slip means a new run. The merchant side gains nothing from being
  hand-made.

The phone part must use an HTTPS host the iPhone can reach with passkeys, so the mixed run points
at the staging site, not localhost.

## What the owner records (about 3 minutes of his time, one take)

Before you start:

1. iPhone: Settings, Control Center, add **Screen Recording**. Turn on **Do Not Disturb** so no
   notification appears. Close other Safari tabs.
2. Laptop, in the repository: `pnpm install`. Set the staging login and a beta code for this
   terminal only (they are not saved anywhere; the code is sent only to the site's own
   `/api/beta/unlock`):
   `export ARRHA_HTTP_USER=... ARRHA_HTTP_PASSWORD=... ARRHA_BETA_CODE=...`
3. iPhone: open the staging site once in Safari and enter the HTTP login, so no login sheet
   appears during the take. The phone needs no beta code: the request link carries its own
   guest pass.

The take:

1. iPhone: open Control Center, long-press Screen Recording, microphone **off**, Start.
2. Laptop: `pnpm --filter @arrha/demo-video record --base https://staging.arrha.app --guest phone`
   A browser window opens and sets up the front desk. Wait for the QR code.
3. iPhone: scan the QR with the Camera, open the link in Safari.
4. Tap **Create wallet with passkey**, confirm with Face ID. Wait for the 50 test USDC (pull to
   refresh if needed).
5. Tap **Approve hold**, confirm with Face ID. Scroll to the balances and hold still for 3 seconds
   (Free 30.00, Held 20.00).
6. Optional, for the "guard" shot: tap **Send USDC**, paste the merchant address shown on the
   desk, type exactly 31, tap Send, and hold still on the refusal for 2 seconds. Skip it if it
   is fiddly; the render can drop that shot. If a send goes through by mistake, the balances no
   longer match the story: start the take again.
7. Leave the phone alone: the laptop captures 5, tries 16 (refused) and releases 15 by itself.
8. When the desk's Room 204 row moves to Closed (the terminal prints `released`), refresh the
   wallet on the iPhone: Free 45.00, Held 0.00. Hold still for 3 seconds, then stop the screen recording.

After the take:

1. AirDrop the recording to the Mac and save it as `scripts/demo-video/clips/iphone.mov`.
2. Open it in QuickTime and note where each shot starts and ends (seconds). Write
   `scripts/demo-video/clips/iphone.json`:

   ```json
   {
     "file": "iphone.mov",
     "shots": {
       "guest-create": [3.0, 25.0],
       "faucet": [25.0, 40.0],
       "approve": [40.0, 55.0],
       "held": [55.0, 60.0],
       "guard": null,
       "guest-final": [150.0, 156.0]
     }
   }
   ```

   `null` drops a shot (and its subtitles) from the video.

3. `pnpm --filter @arrha/demo-video render`, then watch `scripts/demo-video/out/arrha-demo.mp4`.
   `render --final` leaves out optional shots that have no clip (Arri before the counter scene
   is on the landing) and stops if a required shot has none.

## Tooling (`scripts/demo-video/`)

| File            | What it does                                                                                                                                                                                                   |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `storyboard.ts` | The shots: length, source clip and markers, subtitles, what is on screen and what it proves.                                                                                                                   |
| `record.ts`     | Drives the real app with Playwright and records `clips/*.webm` plus `clips/run.json` (step times, wallet and merchant). `--guest virtual` plays both sides; `--guest phone` only the merchant.                 |
| `render.ts`     | Cuts each shot from its clip between two markers, fits it to the shot's length, frames phone clips, burns in the tag and subtitles, joins the shots, and writes `out/arrha-demo.mp4` and `out/arrha-demo.srt`. |

Commands, from the repository root:

```bash
pnpm --filter @arrha/demo-video storyboard
```

```bash
pnpm --filter @arrha/demo-video record --base http://localhost:3100
```

```bash
pnpm --filter @arrha/demo-video render
```

- `clips/` and `out/` are git-ignored, and so are `*.mp4`, `*.mov` and `*.webm` anywhere: video
  files never enter the repository.
- **ffmpeg is required** and was checked on the owner's Mac: Homebrew ffmpeg 8.0.1 with libx264.
  That build has neither libass nor freetype, so ffmpeg's `subtitles` and `drawtext` filters are
  missing. The render therefore draws each subtitle and tag as a transparent PNG with Playwright's
  Chromium (system font, brand colours) and places them with ffmpeg's `overlay` filter, which every
  build has. No extra install is needed.
- The `.srt` is written next to the video for players or uploads that want soft subtitles as well.
- A shot whose clip or marker is missing renders as a labelled placeholder, so the length and
  pacing can be judged before every clip exists.
- **Beta gate.** `record.ts` asks `/api/beta/status` first. With the gate on it needs
  `ARRHA_BETA_CODE` in the environment and stops with a clear message without it. It unlocks
  once through `/api/beta/unlock` (no code is typed on screen, so none is filmed) and gives the
  cookie to the merchant's context only. The scripted guest, like the iPhone, gets in with the
  request link's guest pass. The landing and the explorer are filmed without the cookie.
- **The landing is being redesigned** (design v4). Each landing shot looks for a
  `data-demo-shot="hero|flow|uses|arri"` hook first, then today's section ids (`.land-hero`,
  `#how`, `#uses`, `#problem`), and falls back to a scroll position, with a warning, if none is
  on the page. `run.json` records what each shot used. The Arri shot looks for the story
  (`data-demo-shot="arri"`, the landing's scroll story since story v3; before it, the counter
  scene's `data-testid="counter-scene"`, `data-counter-scene` or `data-scene="counter"`) and
  scrolls through it slowly in four equal steps; without it the shot is a labelled placeholder
  in drafts and is left out by `render --final`.
- `record --only landing` takes the landing again and merges its markers into the existing
  `run.json`: no new testnet run is needed for the landing shots.
- Next.js's dev-mode indicator is hidden in recordings (`pnpm demo` runs `next dev`); it is a
  developer tool, not part of the product.

## Draft 1 (17 Dec 2026, Istanbul 18 Dec)

Route (a): `pnpm demo` on the laptop (real testnet, the relay in the app), then
`record --guest virtual` and `render`. Every step is a real testnet transaction; the guest's passkey
is the virtual authenticator, and the frames say so.

- Wallet `CDL7XM6CP4O4OJDDFPO54GTC2P4RPOM33ULJRZJ5COHAORCJXTUHW3G2`
- Merchant `GBY36HUFCDCMHUUMUNLJLCL2IKD5UPNYKEN6RAH4IMHQNG7OGANQGFFZ`

The draft video stays out of the repository, on the owner's machine.

Rough edges of this draft, and what became of them:

- The merchant setup shot changed subtitle while the account was still being set up. Fixed: it is
  two shots now, cut at the moment the account is ready.
- Ledger waits are sped up, and the frame says so. Kept: in the rehearsal only merchant setup
  (1.7x) and release (1.6x) pass the 1.5x label threshold.
- The phone frame is a desktop browser at iPhone size. The mixed run replaces it with the real
  screen; the fallback run keeps it, labelled "virtual passkey, no Face ID".
- stellar.expert's wallet page does not list the release (a call on the policy contract). Fixed:
  the explorer clip opens the release transaction after the wallet page.

## Rehearsal (19 Dec 2026)

`record.ts` had fallen behind the app (new desk and wallet labels, confirm steps before capture
and release, the new balance bar); it now follows `apps/web/e2e/hold-flow.testnet.spec.ts`.
Three full scripted runs on Stellar testnet (route (a), local app), all clean on the first try:

| Run              | Live part (setup to release) | Whole `record` | Result |
| ---------------- | ---------------------------- | -------------- | ------ |
| 1, gate off      | about 2 min                  | about 4 min    | clean  |
| 2, gate off      | about 2 min                  | 3 min 52 s     | clean  |
| 3, gate on, code | about 2 min                  | 4 min 3 s      | clean  |

`render` takes about 40 s; `out/arrha-demo.mp4` is 1920x1080, 180 s with the Arri placeholder,
166 s with `--final`. Run 3 (beta gate on, code from the environment):

- Wallet `CCRJ5U6CFOENNDOIFVBWLVKGIONV6H42NSWVDF6Y4RDZMCNROCJL4CNG`
- Merchant `GBY4QKBIIUTOIABNAQPOIUTVPBNK7QPCWDSNSO7OY7ZDVAEBBNWDQWFD`
- Approve `d3b4aa8930f7e20957f1ba944e6ff1cb12480a57f3eebcc508eb70bf689d30b1`
- Capture `b9109dd5db025176d6f490a9170ab3218ce3b0db38e704fbe8dac9a1708fd5e9`
- Release `b8972153736aae69d025e5e2d8fabb52ef9b08acb27542c9ca65f9fd6f5ca5c5`

Not rehearsed: the phone route against staging itself (staging sits behind an HTTP login, and
the iPhone part needs the owner). Run 3 used a local server with the gate on, which is the same
code path.
