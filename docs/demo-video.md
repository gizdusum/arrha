# Demo video

Plan and tooling for the DoraHacks demo video: silent, English subtitles burned in, about 2:46
long, 1920x1080. HANDOFF schedules the final cut for 28 Dec 2026.

Everything shown is Stellar testnet with test USDC. Nothing in the video may suggest real funds, an
audit, or more than the repository delivers (`docs/LIMITATIONS.md`).

## Story

1. The problem: some payments only know their final amount at the end.
2. The idea, on the landing page: authorize now, capture what was used, release the rest.
3. Hotel check-in: the front desk requests a 20 USDC hold; the guest creates a passkey wallet on a
   phone and approves the hold.
4. The wallet shows the money held but still in the guest's wallet; even the guest cannot spend it.
5. Checkout: the hold is verified on chain, 5 is captured, a capture over what is left fails, the
   other 15 is released.
6. The same run on stellar.expert.
7. Example uses from the landing page, clearly labelled as examples.
8. What this is not (testnet, test USDC, no audit), then "Built on Stellar" and the repository.

## Storyboard

`scripts/demo-video/storyboard.ts` is the source of truth for timing and subtitles; this table is
its output (`pnpm --filter @arrha/demo-video storyboard`). Each line is at most 12 words, plain
English, no dashes.

| #   | Time         | On screen                                                                 | Subtitle                                                                                                                 | Proof                                                                                      |
| --- | ------------ | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------ |
| 1   | 0:00 to 0:06 | Title card: Arrha wordmark, card-style holds for USDC.                    | "Some payments only know their final amount at the end."                                                                 | None; sets up the problem.                                                                 |
| 2   | 0:06 to 0:14 | Landing hero with the hold animation running.                             | "A hotel, a charger, an AI agent: the bill comes later."<br>"Arrha holds the money first, in the customer's own wallet." | The product's own definition, as on the landing and in the README.                         |
| 3   | 0:14 to 0:24 | Landing: the hotel steps (authorize, capture, release).                   | "Authorize now. Capture what was used. Release the rest."                                                                | None; explains the pattern before the live run.                                            |
| 4   | 0:24 to 0:36 | Merchant console: account set up, hold request, QR and link.              | "Front desk: a fresh merchant account on Stellar testnet."<br>"It asks for a 20 USDC hold for Room 204."                 | Merchant account funded by friendbot, USDC trustline on testnet.                           |
| 5   | 0:36 to 0:48 | Phone: the hold request, then Create wallet with passkey.                 | "The guest opens the link on a phone."<br>"A passkey creates the wallet. No seed phrase."                                | Wallet deployed by the Arrha factory with the guard installed.                             |
| 6   | 0:48 to 0:54 | Phone: balances fill in, 50.00 USDC.                                      | "The demo faucet sends 50 test USDC."                                                                                    | Test USDC transfer from the faucet account.                                                |
| 7   | 0:54 to 1:04 | Phone: Approve hold, then Active holds (1).                               | "The guest approves the hold with the passkey."<br>"Nothing is sent. The money stays in the wallet."                     | add_context_rule on the wallet, signed by the passkey.                                     |
| 8   | 1:04 to 1:12 | Phone: Available 30.00, Held 20.00, Total 50.00.                          | "30 free, 20 held. All 50 still in the guest's wallet."                                                                  | Balances read from the chain.                                                              |
| 9   | 1:12 to 1:21 | Phone: send 31 USDC, error: held for a merchant.                          | "Even the guest cannot spend held funds."<br>"Sending 31 of the 30 free is refused."                                     | The app refuses; on chain the guard refuses it too (testnet script run, contract tests).   |
| 10  | 1:21 to 1:29 | Merchant console: hold row Held, Verified on chain.                       | "The front desk sees the hold, verified on chain."                                                                       | verifyHold: Arrha wallet from the factory, guard on, rule for this merchant.               |
| 11  | 1:29 to 1:39 | Merchant console: capture 5, captured 5.00, still Held.                   | "Checkout: the stay cost 5 USDC."<br>"The hotel captures 5 and keeps 15 held."                                           | USDC transfer of 5 from the wallet to the merchant.                                        |
| 12  | 1:39 to 1:47 | Merchant console: capture 16, error: larger than what is left.            | "Taking more than what is left fails on chain."                                                                          | Refused in the network's simulation; nothing moves.                                        |
| 13  | 1:47 to 1:55 | Merchant console: Release all, row moves to Released.                     | "The other 15 is released to the guest."                                                                                 | Policy release, authorized by the merchant.                                                |
| 14  | 1:55 to 2:02 | Phone: Available 45.00, Held 0.00.                                        | "The guest has 45 USDC left. Nothing is held."                                                                           | Balances read from the chain.                                                              |
| 15  | 2:02 to 2:18 | stellar.expert: the guest wallet's calls (deploy, faucet, hold, capture). | "Every step is a real Stellar testnet transaction."<br>"Anyone can check them on stellar.expert."                        | Public explorer page of this run's wallet; release is a policy call, listed on the policy. |
| 16  | 2:18 to 2:30 | Landing: Example uses cards.                                              | "The same hold fits rentals, EV charging, AI agents and orders."<br>"These are example uses, not integrations."          | None; examples only.                                                                       |
| 17  | 2:30 to 2:38 | Card: what this demo is and is not.                                       | "Testnet only, with test USDC. No audit yet."                                                                            | Matches docs/LIMITATIONS.md.                                                               |
| 18  | 2:38 to 2:46 | Card: Arrha, Built on Stellar, github.com/gizdusum/arrha.                 | "Built on Stellar. The code is open source."                                                                             | Repository link.                                                                           |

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
2. Laptop, in the repository: `pnpm install`. If the staging site asks for a login, set it for this
   terminal only (it is not saved anywhere):
   `export ARRHA_HTTP_USER=... ARRHA_HTTP_PASSWORD=...`

The take:

1. iPhone: open Control Center, long-press Screen Recording, microphone **off**, Start.
2. Laptop: `pnpm --filter @arrha/demo-video record --base https://staging.arrha.app --guest phone`
   A browser window opens and sets up the front desk. Wait for the QR code.
3. iPhone: scan the QR with the Camera, open the link in Safari.
4. Tap **Create wallet with passkey**, confirm with Face ID. Wait for the 50 test USDC (pull to
   refresh if needed).
5. Tap **Approve hold**, confirm with Face ID. Scroll to the balances and hold still for 3 seconds
   (30 available, 20 held).
6. Optional, for the "guard" shot: in Send, paste any Stellar address, type 31, tap Send, and hold
   still on the error for 2 seconds. Skip it if it is fiddly; the render can drop that shot.
7. Leave the phone alone: the laptop captures 5, tries 16 (refused) and releases 15 by itself.
8. When the terminal says the clips are saved, refresh the wallet on the iPhone: 45 available,
   0 held. Hold still for 3 seconds, then stop the screen recording.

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
- Next.js's dev-mode indicator is hidden in recordings (`pnpm demo` runs `next dev`); it is a
  developer tool, not part of the product.

## Draft 1 (17 Dec 2026, Istanbul 18 Dec)

Route (a): `pnpm demo` on the laptop (real testnet, the relay in the app), then
`record --guest virtual` and `render`. Every step is a real testnet transaction; the guest's passkey
is the virtual authenticator, and the frames say so.

- Wallet `CDL7XM6CP4O4OJDDFPO54GTC2P4RPOM33ULJRZJ5COHAORCJXTUHW3G2`
- Merchant `GBY36HUFCDCMHUUMUNLJLCL2IKD5UPNYKEN6RAH4IMHQNG7OGANQGFFZ`

The draft video stays out of the repository, on the owner's machine.

Known rough edges, for the final cut:

- Ledger waits are sped up (the frames say "Sped up"); the merchant setup shot changes subtitle
  while the account is still being set up.
- The phone frame is a desktop browser at iPhone size; the mixed run replaces it with the real
  screen.
- stellar.expert lists the wallet's own calls (deploy, faucet, hold, capture). The release is a
  call on the policy contract, so it is not on that page.
