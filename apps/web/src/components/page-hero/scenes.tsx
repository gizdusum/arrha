import { MARK_PATH } from "@/components/brand/mark";

/**
 * The illustration sets behind Arri in each page hero (design v4, "Arri on every page"). Flat
 * vector, drawn from a few shapes in the brand tokens (classes in page-hero.css), so they stay
 * crisp at any size and follow night and dawn. Each scene has a far layer (sky, backdrop) and a
 * mid layer (props); Arri is the near layer, outside the SVG. Motion is CSS: an entrance that
 * plays once (`hs-in`, `hs-draw`, delays `hs-d1` to `hs-d8`) and a short action that ends
 * within five seconds. Live text (ledger, safety) arrives as props.
 */

export type SceneName =
  | "choosing"
  | "explaining"
  | "guarding"
  | "inspecting"
  | "building"
  | "stargazing"
  | "posing"
  | "reading"
  | "signing"
  | "lost";

export interface SceneLive {
  /** Ledger: the newest event, in words ("20.00 held"), and when. */
  event?: { kind: string; what: string; when: string } | null;
  /** Safety: how many deployed contracts match this repository's build. */
  match?: { ok: number; of: number } | null;
}

/** A field of small stars for the far layer. Fixed positions, so nothing shifts per render. */
function Stars({ n = 18, seed = 7 }: { n?: number; seed?: number }) {
  const out = [];
  let s = seed;
  for (let i = 0; i < n; i += 1) {
    s = (s * 9301 + 49297) % 233280;
    const x = 12 + (s / 233280) * 456;
    s = (s * 9301 + 49297) % 233280;
    const y = 10 + (s / 233280) * 150;
    out.push(
      <circle
        key={i}
        className={`hs-star${i % 5 === 0 ? " hs-star-twinkle" : ""}`}
        cx={x.toFixed(1)}
        cy={y.toFixed(1)}
        r={i % 3 === 0 ? 1.6 : 1}
      />,
    );
  }
  return <>{out}</>;
}

/** The Bosphorus skyline as one quiet silhouette. */
function Skyline({ y = 250 }: { y?: number }) {
  return (
    <path
      className="hs-skyline"
      d={`M0 ${y}V${y - 18}h30v-14h10v14h26v-30l6-14 6 14v30h40v-22c0-14 34-14 34 0v22h22v-46l4-10 4 10v46h40v-16h18v16h34v-24h12v24h40v-12h26v12h34v-20l8-8 8 8v20h44v18z`}
    />
  );
}

function Water({ y = 250 }: { y?: number }) {
  return (
    <g className="hs-water">
      <rect x="0" y={y} width="480" height={360 - y} />
      <path className="hs-ripple" d={`M40 ${y + 22}h90M190 ${y + 40}h120M340 ${y + 20}h80`} />
      <path className="hs-ripple" d={`M90 ${y + 62}h60M250 ${y + 74}h140`} />
    </g>
  );
}

/** A phone, front on. `children` draw on its screen (origin at the screen's top left). */
function Phone({
  x,
  y,
  w = 128,
  h = 236,
  children,
  className = "",
}: {
  x: number;
  y: number;
  w?: number;
  h?: number;
  children?: React.ReactNode;
  className?: string;
}) {
  return (
    <g className={`hs-phone ${className}`.trim()} transform={`translate(${x} ${y})`}>
      <rect className="hs-device" width={w} height={h} rx="20" />
      <rect className="hs-screen" x="7" y="9" width={w - 14} height={h - 18} rx="14" />
      <rect className="hs-notch" x={w / 2 - 16} y="14" width="32" height="5" rx="2.5" />
      <g transform="translate(7 9)">{children}</g>
    </g>
  );
}

function Explaining() {
  return (
    <>
      <g className="hs-far">
        <Stars seed={3} />
        <Skyline y={262} />
        <Water y={262} />
      </g>
      <g className="hs-mid">
        <Phone x={236} y={58} className="hs-in hs-rise hs-d1">
          <text className="hs-t-xs hs-muted" x="12" y="34">
            Hotel Galata
          </text>
          <text className="hs-t-sm hs-ink" x="12" y="52">
            asks to hold
          </text>
          <text className="hs-t-lg hs-ink hs-mono" x="12" y="82">
            200
          </text>
          <text className="hs-t-xs hs-muted hs-mono" x="60" y="82">
            USDC
          </text>
          <rect className="hs-bar-free" x="12" y="96" width="58" height="7" rx="2" />
          <rect className="hs-bar-held" x="72" y="96" width="30" height="7" rx="2" />
          <text className="hs-t-xs hs-muted" x="12" y="124">
            until 22 Dec, 11:00
          </text>
          <g className="hs-approve">
            <rect className="hs-btn" x="12" y="150" width="90" height="26" rx="7" />
            <text className="hs-t-sm hs-on-amber hs-swap-a" x="57" y="167" textAnchor="middle">
              Approve
            </text>
            <text className="hs-t-sm hs-on-amber hs-swap-b" x="57" y="167" textAnchor="middle">
              Held 200
            </text>
          </g>
          <circle className="hs-tap" cx="57" cy="163" r="10" />
          <circle className="hs-passkey" cx="57" cy="196" r="9" />
        </Phone>
        <g className="hs-in hs-d4 hs-pop">
          <circle className="hs-glow" cx="352" cy="58" r="16" />
          <path className="hs-check" d="M344 58l6 6 11-12" />
        </g>
      </g>
    </>
  );
}

function Guarding({ live }: { live: SceneLive }) {
  const m = live.match;
  const chip =
    m === undefined
      ? "Reading testnet…"
      : m === null
        ? "Testnet did not answer"
        : `${m.ok} of ${m.of} contracts match`;
  return (
    <>
      <g className="hs-far">
        <Stars seed={11} n={14} />
        <Skyline y={268} />
        <Water y={268} />
      </g>
      <g className="hs-mid">
        <circle className="hs-shield hs-draw hs-d1" cx="170" cy="178" r="96" pathLength={1} />
        <circle className="hs-shield-inner" cx="170" cy="178" r="84" />
        <g className="hs-coin">
          <circle className="hs-coin-face" cx="400" cy="160" r="30" />
          <text className="hs-t-md hs-ink hs-mono" x="400" y="166" textAnchor="middle">
            141
          </text>
        </g>
        <g className="hs-in hs-d5 hs-pop">
          <rect className="hs-tag hs-tag-no" x="300" y="210" width="94" height="24" rx="12" />
          <text className="hs-t-xs hs-no" x="347" y="226" textAnchor="middle">
            Refused
          </text>
        </g>
        <g className="hs-in hs-d6 hs-rise" data-live={m ? "ready" : "waiting"}>
          <rect className="hs-chip" x="254" y="44" width="196" height="30" rx="15" />
          <circle className={m && m.ok === m.of ? "hs-dot-ok" : "hs-dot"} cx="272" cy="59" r="4" />
          <text className="hs-t-xs hs-ink" x="284" y="63">
            {chip}
          </text>
        </g>
      </g>
    </>
  );
}

function Inspecting({ live }: { live: SceneLive }) {
  const e = live.event;
  const rows = [
    e
      ? { k: e.kind, w: e.what, t: e.when }
      : { k: "HOLD", w: e === null ? "nothing new" : "reading…", t: "" },
    { k: "CAPTURE", w: "140.00 captured", t: "" },
    { k: "RELEASE", w: "60.00 released", t: "" },
  ];
  return (
    <>
      <g className="hs-far">
        <Stars seed={5} n={12} />
        <rect className="hs-panel" x="40" y="70" width="400" height="200" rx="16" />
      </g>
      <g className="hs-mid">
        {rows.map((r, i) => (
          <g
            key={i}
            className={`hs-in hs-rise hs-d${i + 1}`}
            transform={`translate(60 ${94 + i * 56})`}
          >
            <rect
              className={i === 0 ? "hs-row hs-row-hot" : "hs-row"}
              width="360"
              height="44"
              rx="10"
            />
            <rect className="hs-kind" x="12" y="12" width="68" height="20" rx="10" />
            <text className="hs-t-xs hs-muted hs-mono" x="46" y="26" textAnchor="middle">
              {r.k}
            </text>
            <text className="hs-t-sm hs-ink hs-mono" x="94" y="27">
              {r.w}
            </text>
            <text className="hs-t-xs hs-muted" x="346" y="27" textAnchor="end">
              {r.t}
            </text>
          </g>
        ))}
        <g className="hs-lens">
          <circle className="hs-lens-glass" cx="0" cy="0" r="30" />
          <circle className="hs-lens-rim" cx="0" cy="0" r="30" />
          <path className="hs-lens-handle" d="M21 21l26 26" />
        </g>
        <g className="hs-in hs-d6 hs-pop">
          <circle className="hs-glow" cx="424" cy="92" r="15" />
          <path className="hs-check" d="M417 92l5 5 10-11" />
        </g>
      </g>
    </>
  );
}

function Building() {
  const lines = [
    { c: "hs-code-key", t: "const hold = await verifyHold(reader, args);" },
    { c: "hs-code", t: "if (!hold.ok) throw new Error(hold.reason);" },
    { c: "hs-code-hot", t: "buildCapture({ ...hold, amount: 140n });" },
    { c: "hs-code-dim", t: "// 140 of 200. Never more than approved." },
  ];
  return (
    <>
      <g className="hs-far">
        <Stars seed={9} n={14} />
        <Skyline y={286} />
      </g>
      <g className="hs-mid">
        <g className="hs-in hs-rise hs-d1">
          <rect className="hs-device" x="74" y="76" width="332" height="194" rx="12" />
          <rect className="hs-screen" x="86" y="88" width="308" height="170" rx="6" />
          <path className="hs-base" d="M40 270h400l-22 18H62z" />
        </g>
        {lines.map((l, i) => (
          <text
            key={i}
            className={`hs-t-code ${l.c} hs-type hs-d${i + 2}`}
            x="102"
            y={122 + i * 28}
          >
            {l.t}
          </text>
        ))}
        <rect className="hs-caret" x="102" y="222" width="7" height="14" />
      </g>
    </>
  );
}

function Stargazing() {
  return (
    <>
      <g className="hs-far">
        <Stars seed={21} n={30} />
        <path className="hs-roof" d="M0 360V268l64-30 52 22 40-18 66 28v16h268v74z" />
      </g>
      <g className="hs-mid">
        <circle className="hs-moon" cx="392" cy="64" r="16" />
        <path
          className="hs-constellation hs-draw hs-d2"
          d="M92 132L210 84L336 120"
          pathLength={1}
        />
        {[
          { x: 92, y: 132, l: "Built", c: "hs-ms-done" },
          { x: 210, y: 84, l: "Next", c: "hs-ms-next" },
          { x: 336, y: 120, l: "Later", c: "hs-ms-later" },
        ].map((m, i) => (
          <g key={m.l} className={`hs-in hs-pop hs-d${i + 3}`}>
            <circle className={`hs-ms ${m.c}`} cx={m.x} cy={m.y} r={i === 1 ? 8 : 6} />
            <text className="hs-t-xs hs-muted hs-mono" x={m.x} y={m.y + 24} textAnchor="middle">
              {m.l.toUpperCase()}
            </text>
          </g>
        ))}
        <g className="hs-telescope">
          <path className="hs-scope-leg" d="M300 318l26-56 26 56M326 262v56" />
          <rect className="hs-scope" x="306" y="242" width="96" height="16" rx="6" />
        </g>
      </g>
    </>
  );
}

function Posing() {
  return (
    <>
      <g className="hs-far">
        <Stars seed={13} n={22} />
      </g>
      <g className="hs-mid">
        <circle className="hs-halo" cx="240" cy="176" r="122" />
        <g className="hs-in hs-pop hs-d1">
          <circle className="hs-ring-gold" cx="240" cy="176" r="96" />
          <circle className="hs-ring-bezel" cx="240" cy="176" r="80" />
          <path className="hs-seal" d={MARK_PATH} transform="translate(180 116) scale(5)" />
        </g>
        <path className="hs-sweep" d="M168 98a104 104 0 0 1 150 8" />
        {[
          [92, 92],
          [392, 120],
          [118, 276],
          [370, 268],
        ].map(([x, y], i) => (
          <path
            key={i}
            className={`hs-sparkle hs-in hs-pop hs-d${i + 3}`}
            d={`M${x} ${(y ?? 0) - 8}l2 6 6 2-6 2-2 6-2-6-6-2 6-2z`}
          />
        ))}
      </g>
    </>
  );
}

function Paper({ sign }: { sign: boolean }) {
  return (
    <>
      <g className="hs-far">
        <Stars seed={sign ? 17 : 15} n={14} />
      </g>
      <g className="hs-mid">
        <g className="hs-in hs-unroll hs-d1">
          <rect className="hs-paper" x="196" y="52" width="208" height="252" rx="6" />
          <rect className="hs-roll" x="186" y="42" width="228" height="16" rx="8" />
          <rect className="hs-roll" x="186" y="298" width="228" height="16" rx="8" />
          {[0, 1, 2, 3, 4, 5, 6].map((i) => (
            <rect
              key={i}
              className={`hs-paper-line hs-in hs-d${Math.min(i + 2, 8)}`}
              x="218"
              y={82 + i * 24}
              width={i % 3 === 2 ? 110 : 164}
              height="6"
              rx="3"
            />
          ))}
        </g>
        {sign ? (
          <>
            <path
              className="hs-signature hs-draw hs-d6"
              d="M222 270c14-18 22-4 30-12s12-16 18-4 10 10 22-2 14 6 26 0"
              pathLength={1}
            />
            <g className="hs-in hs-pop hs-d8">
              <circle className="hs-ring-gold" cx="368" cy="266" r="18" />
              <path className="hs-seal" d={MARK_PATH} transform="translate(356 254) scale(1)" />
            </g>
          </>
        ) : (
          <g className="hs-in hs-pop hs-d7">
            <rect className="hs-lock" x="350" y="252" width="34" height="28" rx="6" />
            <path className="hs-lock-arc" d="M357 252v-8a10 10 0 0 1 20 0v8" />
          </g>
        )}
      </g>
    </>
  );
}

function Lost() {
  return (
    <>
      <g className="hs-far">
        <Stars seed={29} n={20} />
        <Water y={290} />
      </g>
      <g className="hs-mid">
        <g className="hs-map">
          <path className="hs-map-a" d="M150 96l60-20v196l-60 20z" />
          <path className="hs-map-b" d="M210 76l60 20v196l-60-20z" />
          <path className="hs-map-a" d="M270 96l60-20v196l-60 20z" />
          <path
            className="hs-map-route"
            d="M170 250c30-30 40-80 80-90s50-40 60-74"
            pathLength={1}
          />
          <path className="hs-map-x" d="M302 78l14 14m0-14l-14 14" />
          <circle className="hs-map-here" cx="170" cy="250" r="6" />
        </g>
        <g className="hs-in hs-pop hs-d7">
          <rect className="hs-chip" x="300" y="300" width="126" height="30" rx="15" />
          <text className="hs-t-xs hs-ink" x="363" y="319" textAnchor="middle">
            Home is this way
          </text>
        </g>
      </g>
    </>
  );
}

function Choosing() {
  return (
    <>
      <g className="hs-far">
        <circle className="hs-halo" cx="300" cy="190" r="150" />
      </g>
      <g className="hs-mid">
        <Phone x={214} y={34} w={176} h={300} className="hs-in hs-rise hs-d1">
          <text className="hs-t-xs hs-muted hs-mono" x="16" y="36">
            BETA · TESTNET
          </text>
          <text className="hs-t-md hs-ink" x="16" y="64">
            Who are you today?
          </text>
          <g className="hs-choice hs-choice-a">
            <rect className="hs-choice-box" x="16" y="88" width="130" height="58" rx="12" />
            <text className="hs-t-sm hs-ink" x="30" y="112">
              Front desk
            </text>
            <text className="hs-t-xs hs-muted" x="30" y="130">
              Request, capture
            </text>
          </g>
          <g className="hs-choice hs-choice-b">
            <rect className="hs-choice-box" x="16" y="158" width="130" height="58" rx="12" />
            <text className="hs-t-sm hs-ink" x="30" y="182">
              Guest
            </text>
            <text className="hs-t-xs hs-muted" x="30" y="200">
              Approve, watch
            </text>
          </g>
          <circle className="hs-tap hs-tap-choice" cx="120" cy="117" r="10" />
        </Phone>
      </g>
    </>
  );
}

export function Scene({ name, live }: { name: SceneName; live: SceneLive }) {
  switch (name) {
    case "explaining":
      return <Explaining />;
    case "guarding":
      return <Guarding live={live} />;
    case "inspecting":
      return <Inspecting live={live} />;
    case "building":
      return <Building />;
    case "stargazing":
      return <Stargazing />;
    case "posing":
      return <Posing />;
    case "reading":
      return <Paper sign={false} />;
    case "signing":
      return <Paper sign />;
    case "lost":
      return <Lost />;
    case "choosing":
      return <Choosing />;
  }
}
