/**
 * The demo video, shot by shot. This file is the single source for timing and subtitles:
 * render.ts cuts the clips and burns the captions from it, and `pnpm storyboard` prints the
 * table that docs/demo-video.md carries.
 *
 * Clip shots name a recorded clip and two markers that record.ts logged while driving the app.
 * The span between them is fitted to the shot's length: sped up when longer (the frame then says
 * "Sped up"), held on its last frame when shorter.
 */

export type ClipName = "landing" | "story" | "explorer";

export interface ClipSource {
  kind: "clip";
  clip: ClipName;
  /** Marker names from run.json; a number adds seconds to the marker ("approved+2"). */
  from: string;
  to: string;
}

export interface CardSource {
  kind: "card";
  card: "title" | "different" | "honesty" | "outro";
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
    onScreen: "Title card: Arrha wordmark and the slogan.",
    proof: "None; sets up the problem.",
  },
  {
    id: "hero",
    seconds: 6,
    source: { kind: "clip", clip: "landing", from: "hero", to: "hero+6" },
    subtitles: ["A hotel, a charging session, an AI agent: the bill comes later."],
    onScreen: "Landing: the wordmark, the slogan and Arri.",
    proof: "None. The hotel is the demo; the other two are examples.",
  },
  {
    id: "idea",
    seconds: 16,
    source: { kind: "clip", clip: "landing", from: "story", to: "storyEnd" },
    subtitles: [
      "Nobody knows the final amount yet.",
      "Approve a limit once. The money stays in your wallet.",
      "At the end, the merchant takes only the real amount.",
    ],
    onScreen: "Landing: the scroll story, from the unknown bill to $140 paid.",
    proof: "None; the landing's own animation of the pattern.",
  },
  {
    id: "intro",
    seconds: 7,
    source: { kind: "clip", clip: "story", from: "intro", to: "intro+7" },
    subtitles: ["The app: front desk on the left, the guest's phone on the right."],
    onScreen: "Guided demo, start screen.",
    proof: "The app at /app/demo, on Stellar testnet.",
  },
  {
    id: "ask",
    seconds: 9,
    source: { kind: "clip", clip: "story", from: "ask", to: "guest+1" },
    subtitles: ["The front desk asks to hold $200 of test USDC."],
    onScreen: "Desk: Ask to hold $200, then waiting for the guest.",
    proof: "A new testnet account for the desk. The request itself moves nothing.",
  },
  {
    id: "wallet",
    seconds: 14,
    source: { kind: "clip", clip: "story", from: "guest", to: "funded+3" },
    subtitles: [
      "A passkey creates the guest's wallet. No app, no seed phrase.",
      "The demo faucet gives it 250 test USDC.",
    ],
    onScreen: "Phone: the request, Create wallet, then a $250 balance.",
    proof: "Wallet deployed by the Arrha factory with the guard on; test USDC transfer.",
  },
  {
    id: "approve",
    seconds: 13,
    source: { kind: "clip", clip: "story", from: "review", to: "approved" },
    subtitles: ["The guest approves $200 once, with the passkey.", "Nothing is sent to the hotel."],
    onScreen: "Phone: Review and approve, the approval sheet, the passkey.",
    proof: "add_context_rule on the wallet, signed by the passkey.",
  },
  {
    id: "held",
    seconds: 8,
    source: { kind: "clip", clip: "story", from: "held", to: "send" },
    subtitles: ["$200 is held, $50 is free. All $250 is still the guest's."],
    onScreen: "Phone: $250 in the wallet, $50 free, $200 on hold.",
    proof: "Balances read from the chain.",
  },
  {
    id: "guard",
    seconds: 11,
    optional: true,
    source: { kind: "clip", clip: "story", from: "send", to: "sendRefused+4" },
    subtitles: ["But the guest cannot spend held money.", "$51 is refused: only $50 is free."],
    onScreen: "Phone: send $51, refused: you can send up to $50.",
    proof: "The app refuses here; on chain the wallet's guard refuses it too (contract tests).",
  },
  {
    id: "over",
    seconds: 14,
    source: { kind: "clip", clip: "story", from: "deskSees", to: "overRefused+4" },
    subtitles: [
      "Checkout. First, the hotel tries to charge $201.",
      "The contract refuses it. Nothing moves.",
    ],
    onScreen: "Desk: Try to overcharge ($201), then The network said no.",
    proof: "Refused by the policy contract when the network simulates the call.",
  },
  {
    id: "charge",
    seconds: 14,
    source: { kind: "clip", clip: "story", from: "charge", to: "charged+4" },
    subtitles: ["The stay cost $140, so the hotel charges $140.", "The other $60 is freed."],
    onScreen: "Desk: Charge $140 and release $60, then $140 charged.",
    proof: "USDC transfer of 140 from the guest's wallet to the hotel.",
  },
  {
    id: "back",
    seconds: 7,
    optional: true,
    source: { kind: "clip", clip: "story", from: "back", to: "back+6" },
    subtitles: ["The guest has $110 to spend. Nothing is held."],
    onScreen: "Phone: $140 charged, $60 back, $110 free.",
    proof: "Balances read from the chain.",
  },
  {
    id: "explorer",
    seconds: 13,
    source: { kind: "clip", clip: "explorer", from: "charge", to: "charge+13" },
    subtitles: [
      "This is that $140 charge, public on stellar.expert.",
      "1400000000 is 140 USDC: the token has seven decimals.",
    ],
    onScreen: "stellar.expert: the transfer of this run, from the wallet to the hotel.",
    proof: "The public transaction page.",
  },
  {
    id: "different",
    seconds: 12,
    source: { kind: "card", card: "different" },
    subtitles: ["At the deadline, a hold ends on its own."],
    onScreen: "Card: how this differs from an escrow hold.",
    proof: "docs/threat-model.md, the trade-off table.",
  },
  {
    id: "honesty",
    seconds: 7,
    source: { kind: "card", card: "honesty" },
    subtitles: ["Testnet only, with test USDC. Not audited yet."],
    onScreen: "Card: what this demo is and is not.",
    proof: "Matches docs/LIMITATIONS.md.",
  },
  {
    id: "outro",
    seconds: 7,
    source: { kind: "card", card: "outro" },
    subtitles: ["The code is open source."],
    onScreen: "Card: Arrha, Built on Stellar, two people in Türkiye, the addresses.",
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
