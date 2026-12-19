import type { ComponentType } from "react";
import { Arri, type ArriProps, type ArriState } from "@/components/arri/arri";

/**
 * Arri's page modes (docs/design-v4-plan.md, "Arri on every page"). ARRHA ARRI adds `mode` and
 * `framing="closeup"` to `<Arri>`; until that lands the slot only knows its seven states, so
 * every mode also names the nearest state as a fallback. This file writes against the new API
 * (the props are passed through) and needs no change when it lands; it never edits
 * components/arri.
 */
export const ARRI_MODES = [
  "choosing",
  "explaining",
  "guarding",
  "inspecting",
  "building",
  "stargazing",
  "posing",
  "reading",
  "greeting",
  "lost",
] as const;

export type ArriMode = (typeof ARRI_MODES)[number];

const FALLBACK: Record<ArriMode, ArriState> = {
  choosing: "greeting",
  explaining: "greeting",
  guarding: "guarding",
  inspecting: "peek",
  building: "sealing",
  stargazing: "peek",
  posing: "sealing",
  reading: "peek",
  greeting: "greeting",
  lost: "peek",
};

type ModeProps = ArriProps & { mode?: ArriMode; framing?: "closeup" | undefined };

/** `<Arri>` as it will be typed once modes land; today's component ignores the extra props. */
const ArriWithModes = Arri as ComponentType<ModeProps>;

export function ArriInMode({
  mode,
  closeup = false,
  size = 120,
  className = "",
}: {
  mode: ArriMode;
  closeup?: boolean;
  size?: number;
  className?: string;
}) {
  return (
    <ArriWithModes
      state={FALLBACK[mode]}
      mode={mode}
      {...(closeup ? { framing: "closeup" as const } : {})}
      size={size}
      className={className}
    />
  );
}
