/**
 * "Where it fits": four payments whose final amount is known only later, each with its held,
 * charged and freed amounts and the hold bar. The pictures are simple line drawings for now;
 * the design v4 illustrations replace `UseArt` when they land.
 */
import { HoldBar } from "@/components/ui";
import { getT } from "@/lib/i18n/server";
import { msg } from "@/lib/i18n/translate";
import { formatUsdc, parseUsdc } from "@/lib/arrha/amount";

type Art = "stay" | "charge" | "agent" | "weight";

const USES: readonly {
  art: Art;
  name: string;
  story: string;
  held: string;
  used: string;
}[] = [
  {
    art: "stay",
    name: msg("A hotel stay"),
    story: msg("Held at check-in for the room and extras; captured at checkout."),
    held: "200",
    used: "140",
  },
  {
    art: "charge",
    name: msg("An EV charging session"),
    story: msg("A cap before the cable locks; the session's real kWh after."),
    held: "40",
    used: "17.85",
  },
  {
    art: "agent",
    name: msg("An AI agent's budget"),
    story: msg("A ceiling for one job; the agent's merchant takes only what the job used."),
    held: "25",
    used: "6.12",
  },
  {
    art: "weight",
    name: msg("An order sold by weight"),
    story: msg("Held at the order; captured when the goods are weighed and packed."),
    held: "60",
    used: "47.30",
  },
];

/** A small original line drawing per use, in the brand's two colours. */
function UseArt({ art }: { art: Art }) {
  const stroke = {
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.6,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
  };
  return (
    <svg className="use-art" viewBox="0 0 96 64" width="96" height="64" aria-hidden="true">
      <path className="use-water" d="M4 54h88M14 60h68" {...stroke} />
      {art === "stay" && (
        <g {...stroke}>
          <path d="M28 50V22h40v28M28 30h40M38 50v-9h20v9" />
          <circle className="use-accent" cx="62" cy="16" r="3" />
        </g>
      )}
      {art === "charge" && (
        <g {...stroke}>
          <rect x="30" y="16" width="20" height="34" rx="3" />
          <path d="M50 24h6a4 4 0 0 1 4 4v14a4 4 0 0 0 8 0V30" />
          <path className="use-accent" d="M41 24l-5 9h8l-5 9" />
        </g>
      )}
      {art === "agent" && (
        <g {...stroke}>
          <rect x="30" y="20" width="36" height="26" rx="6" />
          <path d="M48 20v-6M40 34h0M56 34h0" />
          <circle className="use-accent" cx="48" cy="12" r="3" />
          <path d="M40 40h16" />
        </g>
      )}
      {art === "weight" && (
        <g {...stroke}>
          <path d="M26 50h44M48 50V20M30 24h36" />
          <path d="M30 24l-6 12h12zM66 24l-6 12h12z" />
          <circle className="use-accent" cx="48" cy="18" r="3" />
        </g>
      )}
    </svg>
  );
}

export async function UseCases() {
  const t = await getT();
  return (
    <ul className="uses">
      {USES.map((c) => {
        const held = parseUsdc(c.held);
        const used = parseUsdc(c.used);
        return (
          <li className="use" key={c.art}>
            <UseArt art={c.art} />
            <h3 className="use-name">{t(c.name)}</h3>
            <p className="use-story">{t(c.story)}</p>
            <dl className="use-figures">
              <div>
                <dt>{t("Held")}</dt>
                <dd>{t.number(formatUsdc(held))}</dd>
              </div>
              <div>
                <dt>{t("Charged##label")}</dt>
                <dd className="use-used">{t.number(formatUsdc(used))}</dd>
              </div>
              <div>
                <dt>{t("Freed")}</dt>
                <dd className="use-freed">{t.number(formatUsdc(held - used))}</dd>
              </div>
            </dl>
            <HoldBar captured={used} released={held - used} />
          </li>
        );
      })}
    </ul>
  );
}
