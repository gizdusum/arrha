# Demo video

Plan and tooling for the DoraHacks demo video: silent, English subtitles burned in, 2:26 long,
1920x1080. A draft exists on the owner's machine; the final cut is planned for 28 Dec 2026.

Everything shown is Stellar testnet with test USDC. Nothing in the video may suggest real funds, an
audit, or more than the repository delivers (`docs/LIMITATIONS.md`).

## Story

1. The problem: some payments only know their final amount at the end. The slogan: "Secure the
   promise, not the money."
2. The idea, on the landing page.
3. The app's own guided demo (`/app/demo`), in one take. One wide shot shows both sides, the front
   desk on the left and the guest's phone on the right; after it the picture is close on whichever side
   is acting. The desk asks for $200, the guest makes a passkey wallet, gets
   250 test USDC and approves once.
4. The money is held and still in the guest's wallet: $50 free, and sending $51 is refused.
5. Checkout: charging $201 is refused, $140 is charged, $60 is free again, the guest has $110.
6. The $140 charge on stellar.expert.
7. How this differs from an escrow hold, what it is not (testnet, no audit), then "Built on Stellar",
   the addresses and "Made by two people in Türkiye". No Stellar logo of ours anywhere.

## Storyboard

`scripts/demo-video/storyboard.ts` is the source of truth for timing and subtitles; this table is
its output (`pnpm --filter @arrha/demo-video storyboard`).

| #   | Time         | On screen                                                                 | Subtitle                                                                                                                                                  | Proof                                                                              |
| --- | ------------ | ------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| 1   | 0:00 to 0:05 | Title card: Arrha wordmark and the slogan.                                | "Some payments only know their final amount at the end."                                                                                                  | None; sets up the problem.                                                         |
| 2   | 0:05 to 0:10 | Landing: the wordmark, the slogan and Arri.                               | "A hotel, a charging session, an AI agent: the bill comes later."                                                                                         | None. The hotel is the demo; the other two are examples.                           |
| 3   | 0:10 to 0:24 | Landing: the scroll story, from the unknown bill to $140 paid.            | "Nobody knows the final amount yet."<br>"Approve a limit once. The money stays in your wallet."<br>"At the end, the merchant takes only the real amount." | None; the landing's own animation of the pattern.                                  |
| 4   | 0:24 to 0:29 | Guided demo, whole window: the only wide shot.                            | "The app: front desk on the left, the guest's phone on the right."                                                                                        | The app at /app/demo, on Stellar testnet.                                          |
| 5   | 0:29 to 0:39 | Desk, close: hold up to $200, then Ask to hold $200.                      | "The front desk asks to hold $200 of test USDC."                                                                                                          | A new testnet account for the desk. The request itself moves nothing.              |
| 6   | 0:39 to 0:50 | Phone, close: the request, Create wallet, then a $250 balance.            | "A passkey creates the guest's wallet. No app, no seed phrase."<br>"The demo faucet gives it 250 test USDC."                                              | Wallet deployed by the Arrha factory with the guard on; test USDC transfer.        |
| 7   | 0:50 to 1:00 | Phone, close: Review and approve, the approval sheet, the passkey.        | "The guest approves $200 once, with the passkey."<br>"Nothing is sent to the hotel."                                                                      | add_context_rule on the wallet, signed by the passkey.                             |
| 8   | 1:00 to 1:07 | Phone, close: $250 in the wallet, $50 free, $200 on hold.                 | "$200 is held, $50 is free. All $250 is still the guest's."                                                                                               | Balances read from the chain.                                                      |
| 9   | 1:07 to 1:19 | Phone, close: send $51, refused: you can send up to $50.                  | "But the guest cannot spend held money."<br>"$51 is refused: only $50 is free."                                                                           | The app refuses here; on chain the wallet's guard refuses it too (contract tests). |
| 10  | 1:19 to 1:34 | Desk, close: Try to overcharge ($201), then The network said no.          | "Checkout. First, the hotel tries to charge $201."<br>"The contract refuses it. Nothing moves."                                                           | Refused by the policy contract when the network simulates the call.                |
| 11  | 1:34 to 1:46 | Desk, close: Charge $140 and release $60, then $140 charged.              | "The stay cost $140, so the hotel charges $140."<br>"The other $60 is freed."                                                                             | USDC transfer of 140 from the guest's wallet to the hotel.                         |
| 12  | 1:46 to 1:54 | Phone, close: $140 charged, $60 back, then $110 free.                     | "The guest sees $60 come back."<br>"$110 to spend. Nothing is held."                                                                                      | Balances read from the chain.                                                      |
| 13  | 1:54 to 2:06 | stellar.expert, close: the success status, then the transfer of this run. | "That $140 charge, public on stellar.expert: successful."<br>"1400000000 is 140 USDC: the token has seven decimals."                                      | The public transaction page.                                                       |
| 14  | 2:06 to 2:14 | Card: how this differs from an escrow hold.                               | "At the deadline, a hold ends on its own."                                                                                                                | docs/threat-model.md, the trade-off table.                                         |
| 15  | 2:14 to 2:20 | Card: what this demo is and is not.                                       | "Testnet only, with test USDC. Not audited yet."                                                                                                          | Matches docs/LIMITATIONS.md.                                                       |
| 16  | 2:20 to 2:26 | Card: Arrha, Built on Stellar, two people in Türkiye, the addresses.      | "The code is open source."                                                                                                                                | Repository link.                                                                   |

Recorded frames carry a line above the picture: "Scripted run, virtual passkey, no Face ID or
Touch ID, Stellar testnet" for anything the script drove, "Real iPhone, Face ID" for the owner's clip,
"stellar.expert" for the explorer, and "Sped up Nx" while a wait is compressed 1.5 times or more. The
app names the device's unlock on its buttons (on a Mac: "Touch ID"); that line says none was used.

## Make it

Start the app on testnet from a clean clone. It tops up its own fee sponsor when it runs low:

```bash
pnpm demo
```

In a second terminal, record (about five minutes, one real testnet run) and render (about two minutes):

```bash
pnpm --filter @arrha/demo-video record
```

```bash
pnpm --filter @arrha/demo-video render --final
```

It needs Google Chrome and ffmpeg (Homebrew's build is enough). The results are
`scripts/demo-video/out/arrha-demo.mp4`, `arrha-demo.srt` and `stills.png` (two frames of each shot,
640 pixels wide).
**Look at the stills, then watch the whole video, before using it.**

| File            | What it does                                                                                                                                    |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `storyboard.ts` | The shots: beats (source clip, markers, length, view), subtitles, what is on screen and what it proves. `VIEWS` holds the framings.             |
| `record.ts`     | Drives the app and writes `clips/*.mp4` and `clips/run.json` (step times, addresses, transactions). `--only landing` retakes the landing alone. |
| `screen.ts`     | Films a page from Chrome's screencast, the app and the explorer at 4320x2430, and prints the longest time without a new frame.                  |
| `render.ts`     | Cuts each beat, moves the camera between views, adds the line above and the subtitle below, and joins them.                                     |

- `clips/`, `out/`, `*.mp4`, `*.mov` and `*.webm` are git-ignored: video never enters the repository.
- The charge's transaction is looked up on Horizon, not taken from the page being shown.
- A shot without its clip renders as a labelled placeholder. `--final` leaves out optional shots without
  a clip and stops if a required one has none.
- If a take stops with "The network could not be read reliably just now", the app refused to charge on
  an uncertain read. It happened once in four full takes; record again.
- If the guest's balance stays at $0 and the take times out, look for `FAUCET_XLM_BUDGET` in the app's log:
  the demo faucet's budget is used up. Record again when it has room.
- The app dims the side whose turn it is not; the recorder lights the side the picture is close on.
- Nothing is enlarged past what was filmed: the render stops if a view is narrower than 640 page pixels.
  The figures ($200, $50, $201, $140, $60) are to be readable with the video 640 pixels wide; check that
  on `stills.png`, whose pictures have that size.
- The pointer in the picture is drawn by the recorder, because a screencast has none. Next.js's
  development badge is hidden.
- A build with the beta gate on needs `ARRHA_BETA_CODE` in the terminal (never in a file). The local
  demo needs no code.

## A real iPhone, if the owner wants it

The scripted run is real on chain, but nobody holds a phone in it. A clip of a real iPhone approving with
Face ID is stronger. This route has **not been rehearsed since the guided demo replaced the old one**.

1. iPhone: Do Not Disturb on, screen recording ready in Control Center, microphone off.
2. Laptop, against an HTTPS host the phone can open, with the beta code (and the site's login, if it
   has one: `ARRHA_HTTP_USER`, `ARRHA_HTTP_PASSWORD`) set in that terminal only:
   `pnpm --filter @arrha/demo-video record --guest phone --base https://...`
3. When the QR code shows: start the phone's recording, scan it, create the wallet, wait for $250,
   tap **Review and approve**, approve with Face ID, and hold still on the balances for three seconds.
4. The desk tries $201, then charges $140 by itself. Hold still on $110 for three seconds and stop.
5. Save the recording as `scripts/demo-video/clips/iphone.mov` and write `clips/iphone.json` with the
   seconds where each shot starts and ends (`null` drops a shot):

   ```json
   {
     "file": "iphone.mov",
     "shots": {
       "wallet": [3.0, 25.0],
       "approve": [25.0, 45.0],
       "held": [45.0, 50.0],
       "guard": null,
       "back": [90.0, 96.0]
     }
   }
   ```

6. Render with `--final`.

## Second draft, 25 Dec 2026

`pnpm demo` on the owner's Mac, `record`, then `render --final`. The contracts are those of 24 Dec
([`DEPLOYMENT.md`](../DEPLOYMENT.md)).

- Wallet `CB4TDXVY2G6KS2R3VN7XWSMF544MEYWYVHPS6VGGLHR77VREP6KLNIIU`
- Merchant `GCG3HER7HQQUGMIOYKF5ZZXYHDH4B5UVB77S4CLTRFQOXWXDROKYVUVO`
- Approval `7e2af318750b740a485eba6b5139682675827752fa7b89fb0dbe8655d7c4a7db`
- Charge of 140 USDC `400c8012bf9ea311eb12fc85b27f3ff11f2093fd460ca41c32b20f9ac13bf796`

The drafts of 17 and 19 Dec used other amounts and contracts that have since been replaced; they are not
to be used. The first draft of 25 Dec, with the whole window in every shot, is kept beside the video as
`arrha-demo-v1.mp4`.
