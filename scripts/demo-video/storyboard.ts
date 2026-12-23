/**
 * The demo video, shot by shot. This file is the single source for timing and subtitles:
 * render.ts cuts the clips and burns the captions from it, and `pnpm storyboard` prints the
 * table that docs/demo-video.md carries.
 *
 * Clip shots name a recorded clip and two markers that record.ts logged while driving the app.
 * The span between them is fitted to the shot's length: sped up when longer (the frame then says
 * "Sped up"), held on its last frame when shorter.
 */

export type ClipName = "landing" | "merchant" | "guest" | "explorer";

export interface ClipSource {
  kind: "clip";
  clip: ClipName;
  /** Marker names from run.json; a number adds seconds to the marker ("approved+2"). */
  from: string;
  to: string;
}

export interface CardSource {
  kind: "card";
  card: "title" | "honesty" | "outro";
}

export interface Shot {
  id: string;
  seconds: number;
  source: ClipSource | CardSource;
  /**
   * An optional shot is left out of a final render (`render --final`) when its clip is missing,
   * instead of showing a placeholder. Drafts still show it as a labelled placeholder.
   */
  optional?: boolean;
  /** Burned-in subtitles, shown one after another in equal parts of the shot. */
  subtitles: readonly string[];
  onScreen: string;
  proof: string;
}

export const SHOTS: readonly Shot[] = [
  {
    id: "open",
    seconds: 6,
    source: { kind: "card", card: "title" },
    subtitles: ["Some payments only know their final amount at the end."],
    onScreen: "Title card: Arrha wordmark, card-style holds for USDC.",
    proof: "None; sets up the problem.",
  },
  {
    id: "problem",
    seconds: 8,
    source: { kind: "clip", clip: "landing", from: "hero", to: "hero+8" },
    subtitles: [
      "A hotel, a charger, an AI agent: the bill comes later.",
      "Arrha holds the money first, in the customer's own wallet.",
    ],
    onScreen: "Landing hero with the hold animation running.",
    proof: "The product's own definition, as on the landing and in the README.",
  },
  {
    id: "idea",
    seconds: 10,
    source: { kind: "clip", clip: "landing", from: "flow", to: "flow+10" },
    subtitles: ["Authorize now. Capture what was used. Release the rest."],
    onScreen: "Landing: the hotel steps (authorize, capture, release).",
    proof: "None; explains the pattern before the live run.",
  },
  {
    id: "arri",
    seconds: 14,
    optional: true,
    source: { kind: "clip", clip: "landing", from: "arri1", to: "arriEnd" },
    subtitles: [
      "Held, not taken. The money stays with the guest.",
      "The hold ends at a set time. Not a minute longer.",
      "Only what was used. Never more than approved.",
      "The rest is free again, on its own.",
    ],
    onScreen: "Landing: Arri's four moves over the booking (hold, time, capture, release).",
    proof: "None; the landing's own animation of the pattern.",
  },
  {
    id: "merchant-setup",
    seconds: 6,
    source: { kind: "clip", clip: "merchant", from: "setupStart", to: "setupDone+1" },
    subtitles: ["Front desk: a fresh merchant account on Stellar testnet."],
    onScreen: "Merchant console: Set up the front desk, address appears.",
    proof: "Merchant account funded by friendbot, USDC trustline on testnet.",
  },
  {
    id: "merchant-request",
    seconds: 6,
    source: { kind: "clip", clip: "merchant", from: "requestStart", to: "requestCreated+2" },
    subtitles: ["It asks for a 20 USDC hold for Room 204."],
    onScreen: "Merchant console: hold request for Room 204, QR and link.",
    proof: "The request names merchant, amount and end; nothing moves until the guest approves.",
  },
  {
    id: "guest-create",
    seconds: 12,
    source: { kind: "clip", clip: "guest", from: "open", to: "created+1" },
    subtitles: [
      "The guest opens the link on a phone.",
      "A passkey creates the wallet. No seed phrase.",
    ],
    onScreen: "Phone: the hold request, then Create wallet with passkey.",
    proof: "Wallet deployed by the Arrha factory with the guard installed.",
  },
  {
    id: "faucet",
    seconds: 6,
    source: { kind: "clip", clip: "guest", from: "created", to: "funded+3" },
    subtitles: ["The demo faucet sends 50 test USDC."],
    onScreen: "Phone: balances fill in, 50.00 USDC.",
    proof: "Test USDC transfer from the faucet account.",
  },
  {
    id: "approve",
    seconds: 10,
    source: { kind: "clip", clip: "guest", from: "approveStart", to: "approved+1" },
    subtitles: [
      "The guest approves the hold with the passkey.",
      "Nothing is sent. The money stays in the wallet.",
    ],
    onScreen: "Phone: Approve hold, then Active holds (1).",
    proof: "add_context_rule on the wallet, signed by the passkey.",
  },
  {
    id: "held",
    seconds: 8,
    source: { kind: "clip", clip: "guest", from: "approved", to: "sendStart" },
    subtitles: ["30 free, 20 held. All 50 still in the guest's wallet."],
    onScreen: "Phone: Free 30.00, Held 20.00, Total 50.00.",
    proof: "Balances read from the chain.",
  },
  {
    id: "guard",
    seconds: 9,
    source: { kind: "clip", clip: "guest", from: "sendStart", to: "sendRefused+4" },
    subtitles: ["Even the guest cannot spend held funds.", "Sending 31 of the 30 free is refused."],
    onScreen: "Phone: send 31 USDC, refused: you can send up to 30.00 USDC.",
    proof:
      "The app refuses; on chain the guard refuses it too (testnet script run, contract tests).",
  },
  {
    id: "verify",
    seconds: 8,
    source: { kind: "clip", clip: "merchant", from: "holdSeen", to: "holdVerified+4.5" },
    subtitles: ["The front desk sees the hold, verified on chain."],
    onScreen: "Merchant console: hold row Held, Verified on chain.",
    proof: "verifyHold: Arrha wallet from the factory, guard on, rule for this merchant.",
  },
  {
    id: "capture",
    seconds: 10,
    source: { kind: "clip", clip: "merchant", from: "captureStart", to: "captured+1" },
    subtitles: ["Checkout: the stay cost 5 USDC.", "The hotel captures 5 and keeps 15 held."],
    onScreen: "Merchant console: capture 5, captured 5.00, still Held.",
    proof: "USDC transfer of 5 from the wallet to the merchant.",
  },
  {
    id: "over-capture",
    seconds: 8,
    source: { kind: "clip", clip: "merchant", from: "overStart", to: "overRefused+2" },
    subtitles: ["Taking more than what is left fails on chain."],
    onScreen: "Merchant console: capture 16, refused: larger than what is left.",
    proof: "Refused in the network's simulation; nothing moves.",
  },
  {
    id: "release",
    seconds: 8,
    source: { kind: "clip", clip: "merchant", from: "releaseStart", to: "released+1" },
    subtitles: ["The other 15 is released to the guest."],
    onScreen: "Merchant console: Release all, row moves to Closed, Charged $5.",
    proof: "Policy release, authorized by the merchant.",
  },
  {
    id: "guest-final",
    seconds: 7,
    source: { kind: "clip", clip: "guest", from: "finalStart", to: "finalBalances+4" },
    subtitles: ["The guest has 45 USDC left. Nothing is held."],
    onScreen: "Phone: Free 45.00, Held 0.00.",
    proof: "Balances read from the chain.",
  },
  {
    id: "explorer",
    seconds: 16,
    source: { kind: "clip", clip: "explorer", from: "wallet", to: "end" },
    subtitles: [
      "Every step is a real Stellar testnet transaction.",
      "Anyone can check them on stellar.expert.",
    ],
    onScreen:
      "stellar.expert: the guest wallet's calls (deploy, faucet, hold, capture), then the release.",
    proof:
      "Public explorer pages of this run: the wallet, then the release transaction on the policy.",
  },
  {
    id: "uses",
    seconds: 12,
    source: { kind: "clip", clip: "landing", from: "uses", to: "uses+12" },
    subtitles: [
      "The same hold fits rentals, EV charging, AI agents and orders.",
      "These are example uses, not integrations.",
    ],
    onScreen: "Landing: Example uses cards.",
    proof: "None; examples only.",
  },
  {
    id: "honesty",
    seconds: 8,
    source: { kind: "card", card: "honesty" },
    subtitles: ["Testnet only, with test USDC. No audit yet."],
    onScreen: "Card: what this demo is and is not.",
    proof: "Matches docs/LIMITATIONS.md.",
  },
  {
    id: "outro",
    seconds: 8,
    source: { kind: "card", card: "outro" },
    subtitles: ["Built on Stellar. The code is open source."],
    onScreen: "Card: Arrha, Built on Stellar, github.com/gizdusum/arrha.",
    proof: "Repository link.",
  },
];

export const TOTAL_SECONDS = SHOTS.reduce((sum, s) => sum + s.seconds, 0);

/** Start time of each shot on the final timeline. */
export function timeline(
  shots: readonly Shot[] = SHOTS,
): { shot: Shot; start: number; end: number }[] {
  let t = 0;
  return shots.map((shot) => {
    const start = t;
    t += shot.seconds;
    return { shot, start, end: t };
  });
}

/** Subtitle cues on the final timeline: each shot's lines share its length equally. */
export function cues(
  shots: readonly Shot[] = SHOTS,
): { start: number; end: number; text: string }[] {
  return timeline(shots).flatMap(({ shot, start }) => {
    const part = shot.seconds / shot.subtitles.length;
    return shot.subtitles.map((text, i) => ({
      start: start + i * part,
      end: start + (i + 1) * part,
      text,
    }));
  });
}

const mmss = (s: number): string =>
  `${String(Math.floor(s / 60))}:${String(Math.round(s % 60)).padStart(2, "0")}`;

/** The storyboard as a Markdown table, for docs/demo-video.md. */
export function markdownTable(): string {
  const rows = timeline().map(
    ({ shot, start, end }, i) =>
      `| ${String(i + 1)} | ${mmss(start)} to ${mmss(end)} | ${shot.onScreen} | ${shot.subtitles.map((t) => `"${t}"`).join("<br>")} | ${shot.proof} |`,
  );
  return [
    "| # | Time | On screen | Subtitle | Proof |",
    "| --- | --- | --- | --- | --- |",
    ...rows,
  ].join("\n");
}

// `node storyboard.ts` prints the table and the total length.
if (import.meta.url === `file://${process.argv[1] ?? ""}`) {
  console.log(markdownTable());
  console.log(`\nTotal: ${mmss(TOTAL_SECONDS)} (${String(TOTAL_SECONDS)} s)`);
}
