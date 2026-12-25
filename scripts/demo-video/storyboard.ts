/**
 * The demo video, shot by shot. This file is the single source for timing and subtitles:
 * render.ts cuts the clips and burns the captions from it, and `pnpm storyboard` prints the
 * table that docs/demo-video.md carries.
 *
 * A clip shot is one or more beats: a span between two markers that record.ts logged while driving
 * the app, how long it lasts in the video, and the part of the page the camera looks at. A span
 * longer than its beat is sped up (the frame then says "Sped up"), a shorter one holds its last
 * frame. The camera glides from one beat's view to the next, also across shots of the same clip.
 */

export type ClipName = "landing" | "story" | "explorer";

/** A view of the 1440x810 page: its centre and width in CSS pixels. The height follows. */
export interface View {
  x: number;
  y: number;
  width: number;
}

/**
 * Where the camera stands. The front desk's panel is at 304,68 (640x716) and the guest's phone at
 * 1000,114 (359x670) in the guided demo.
 */
export const VIEWS = {
  wide: { x: 720, y: 405, width: 1700 },
  deskTop: { x: 624, y: 243, width: 720 },
  deskMiddle: { x: 624, y: 365, width: 720 },
  deskLow: { x: 624, y: 620, width: 720 },
  phoneRequest: { x: 1180, y: 425, width: 860 },
  phoneSheet: { x: 1180, y: 533, width: 930 },
  phoneTop: { x: 1180, y: 270, width: 740 },
  phoneBalance: { x: 1180, y: 350, width: 740 },
  phoneSend: { x: 1180, y: 545, width: 740 },
  phoneLow: { x: 1180, y: 625, width: 740 },
  explorerStatus: { x: 385, y: 345, width: 680 },
  explorerCall: { x: 620, y: 500, width: 1160 },
  explorerTransfer: { x: 852, y: 567, width: 700 },
} as const satisfies Record<string, View>;

export interface Beat {
  /** Marker names from run.json; a number adds or takes seconds ("approved+2", "charged-1"). */
  from: string;
  to: string;
  seconds: number;
  view: keyof typeof VIEWS;
}

export interface ClipSource {
  kind: "clip";
  clip: ClipName;
  beats: readonly Beat[];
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
  /** Burned-in subtitles, one after another: in equal parts of the shot unless `starts` is set. */
  subtitles: readonly string[];
  /** When each subtitle begins, in seconds of the shot, so that it goes with what is seen. */
  starts?: readonly number[];
  onScreen: string;
  proof: string;
}

type Look = Omit<Shot, "seconds" | "source">;
const beat = (view: Beat["view"], from: string, to: string, seconds: number): Beat => ({
  from,
  to,
  seconds,
  view,
});
const card = (name: CardSource["card"], seconds: number, look: Look): Shot => ({
  ...look,
  seconds,
  source: { kind: "card", card: name },
});
const clip = (name: ClipName, beats: readonly Beat[], look: Look): Shot => ({
  ...look,
  seconds: beats.reduce((sum, b) => sum + b.seconds, 0),
  source: { kind: "clip", clip: name, beats },
});

export const SHOTS: readonly Shot[] = [
  card("title", 5, {
    id: "open",
    subtitles: ["Some payments only know their final amount at the end."],
    onScreen: "Title card: Arrha wordmark and the slogan.",
    proof: "None; sets up the problem.",
  }),
  clip("landing", [beat("wide", "hero", "hero+5", 5)], {
    id: "hero",
    subtitles: ["A hotel, a charging session, an AI agent: the bill comes later."],
    onScreen: "Landing: the wordmark, the slogan and Arri.",
    proof: "None. The hotel is the demo; the other two are examples.",
  }),
  clip("landing", [beat("wide", "story", "storyEnd-1.6", 14)], {
    id: "idea",
    subtitles: [
      "Nobody knows the final amount yet.",
      "Approve a limit once. The money stays in your wallet.",
      "At the end, the merchant takes only the real amount.",
    ],
    onScreen: "Landing: the scroll story, from the unknown bill to $140 paid.",
    proof: "None; the landing's own animation of the pattern.",
  }),
  clip("story", [beat("wide", "intro", "intro+5", 5)], {
    id: "intro",
    subtitles: ["The app: front desk on the left, the guest's phone on the right."],
    onScreen: "Guided demo, whole window: the only wide shot.",
    proof: "The app at /app/demo, on Stellar testnet.",
  }),
  clip(
    "story",
    [
      beat("deskTop", "ask", "ask+2", 3.5),
      beat("deskLow", "ask+2", "asking+0.6", 2.5),
      beat("deskMiddle", "asking+0.6", "asked", 2),
      beat("deskMiddle", "asked", "guest-0.3", 2),
    ],
    {
      id: "ask",
      subtitles: ["The front desk asks to hold $200 of test USDC."],
      onScreen: "Desk, close: hold up to $200, then Ask to hold $200.",
      proof: "A new testnet account for the desk. The request itself moves nothing.",
    },
  ),
  clip(
    "story",
    [
      beat("phoneRequest", "guest", "creating+0.5", 5),
      beat("phoneRequest", "creating+0.5", "funded-0.3", 2),
      beat("phoneLow", "funded-0.3", "review", 4),
    ],
    {
      id: "wallet",
      starts: [0, 7],
      subtitles: [
        "A passkey creates the guest's wallet. No app, no seed phrase.",
        "The demo faucet gives it 250 test USDC.",
      ],
      onScreen: "Phone, close: the request, Create wallet, then a $250 balance.",
      proof: "Wallet deployed by the Arrha factory with the guard on; test USDC transfer.",
    },
  ),
  clip(
    "story",
    [
      beat("phoneSheet", "review", "approving+0.6", 7),
      beat("phoneSheet", "approving+0.6", "approved", 2.5),
    ],
    {
      id: "approve",
      starts: [0, 6],
      subtitles: [
        "The guest approves $200 once, with the passkey.",
        "Nothing is sent to the hotel.",
      ],
      onScreen: "Phone, close: Review and approve, the approval sheet, the passkey.",
      proof: "add_context_rule on the wallet, signed by the passkey.",
    },
  ),
  clip("story", [beat("phoneBalance", "held", "send", 7)], {
    id: "held",
    subtitles: ["$200 is held, $50 is free. All $250 is still the guest's."],
    onScreen: "Phone, close: $250 in the wallet, $50 free, $200 on hold.",
    proof: "Balances read from the chain.",
  }),
  {
    ...clip(
      "story",
      [
        beat("phoneLow", "send", "sending+0.3", 6),
        beat("phoneLow", "sending+0.3", "sendRefused", 1),
        beat("phoneSend", "sendRefused", "sendRefused+4", 5),
      ],
      {
        id: "guard",
        starts: [0, 7],
        subtitles: ["But the guest cannot spend held money.", "$51 is refused: only $50 is free."],
        onScreen: "Phone, close: send $51, refused: you can send up to $50.",
        proof: "The app refuses here; on chain the wallet's guard refuses it too (contract tests).",
      },
    ),
    optional: true,
  },
  clip(
    "story",
    [
      beat("deskMiddle", "deskSees", "overAsk+0.5", 4.5),
      beat("deskLow", "overAsk+0.5", "overSent+0.3", 4),
      beat("deskTop", "overSent+0.3", "overRefused", 2),
      beat("deskTop", "overRefused", "overRefused+4", 4.5),
    ],
    {
      id: "over",
      starts: [0, 10.5],
      subtitles: [
        "Checkout. First, the hotel tries to charge $201.",
        "The contract refuses it. Nothing moves.",
      ],
      onScreen: "Desk, close: Try to overcharge ($201), then The network said no.",
      proof: "Refused by the policy contract when the network simulates the call.",
    },
  ),
  clip(
    "story",
    [
      beat("deskLow", "charge", "chargeSent+0.3", 5),
      beat("deskMiddle", "chargeSent+0.3", "charged", 2.5),
      beat("deskMiddle", "charged", "charged+5", 5),
    ],
    {
      id: "charge",
      starts: [0, 7.5],
      subtitles: ["The stay cost $140, so the hotel charges $140.", "The other $60 is freed."],
      onScreen: "Desk, close: Charge $140 and release $60, then $140 charged.",
      proof: "USDC transfer of 140 from the guest's wallet to the hotel.",
    },
  ),
  {
    ...clip(
      "story",
      [beat("phoneTop", "back", "free", 4), beat("phoneTop", "free", "free+4", 3.5)],
      {
        id: "back",
        starts: [0, 4],
        subtitles: ["The guest sees $60 come back.", "$110 to spend. Nothing is held."],
        onScreen: "Phone, close: $140 charged, $60 back, then $110 free.",
        proof: "Balances read from the chain.",
      },
    ),
    optional: true,
  },
  clip(
    "explorer",
    [
      beat("explorerStatus", "charge", "charge+4", 4),
      beat("explorerCall", "charge+4", "charge+7", 3),
      beat("explorerTransfer", "charge+7", "charge+12", 5),
    ],
    {
      id: "explorer",
      starts: [0, 6],
      subtitles: [
        "That $140 charge, public on stellar.expert: successful.",
        "1400000000 is 140 USDC: the token has seven decimals.",
      ],
      onScreen: "stellar.expert, close: the success status, then the transfer of this run.",
      proof: "The public transaction page.",
    },
  ),
  card("different", 8, {
    id: "different",
    subtitles: ["At the deadline, a hold ends on its own."],
    onScreen: "Card: how this differs from an escrow hold.",
    proof: "docs/threat-model.md, the trade-off table.",
  }),
  card("honesty", 6, {
    id: "honesty",
    subtitles: ["Testnet only, with test USDC. Not audited yet."],
    onScreen: "Card: what this demo is and is not.",
    proof: "Matches docs/LIMITATIONS.md.",
  }),
  card("outro", 6, {
    id: "outro",
    subtitles: ["The code is open source."],
    onScreen: "Card: Arrha, Built on Stellar, two people in Türkiye, the addresses.",
    proof: "Repository link.",
  }),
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

/** The subtitles of one shot, with their times in it. */
export function captions(shot: Shot): { start: number; end: number; text: string }[] {
  const part = shot.seconds / shot.subtitles.length;
  const from = shot.starts ?? shot.subtitles.map((_, i) => i * part);
  return shot.subtitles.map((text, i) => ({
    start: from[i] ?? 0,
    end: from[i + 1] ?? shot.seconds,
    text,
  }));
}

/** Subtitle cues on the final timeline: each shot's lines share its length equally. */
export function cues(
  shots: readonly Shot[] = SHOTS,
): { start: number; end: number; text: string }[] {
  return timeline(shots).flatMap(({ shot, start }) => {
    return captions(shot).map((c) => ({ ...c, start: start + c.start, end: start + c.end }));
  });
}

const mmss = (s: number): string =>
  `${String(Math.floor(Math.round(s) / 60))}:${String(Math.round(s) % 60).padStart(2, "0")}`;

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
