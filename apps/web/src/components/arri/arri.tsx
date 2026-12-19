/**
 * The slot for Arri, the brand character (docs/design-v4-plan.md, "The character: Arri").
 *
 * PLACEHOLDER. Arri itself (a flat vector amber star with the gold seal ring) is being drawn in
 * its own branch; this file is the one place that changes when it lands. Until then the slot
 * shows a neutral amber disc with the gold ring, so layouts, sizes and states are real and the
 * swap is one file. Keep the export name, the props and the `data-arri` attribute.
 *
 * Always decorative: Arri sits next to words that say the same thing, so it is hidden from
 * assistive technology. Motion belongs to the real component and stops under reduced motion.
 */
export const ARRI_STATES = [
  "peek",
  "greeting",
  "sealing",
  "guarding",
  "refusing",
  "releasing",
  "dozing",
] as const;

export type ArriState = (typeof ARRI_STATES)[number];

export interface ArriProps {
  state: ArriState;
  /** Rendered width and height in CSS pixels. */
  size?: number;
  className?: string;
}

export function Arri({ state, size = 96, className = "" }: ArriProps) {
  return (
    <svg
      className={`arri arri-placeholder ${className}`.trim()}
      data-arri={state}
      viewBox="0 0 64 64"
      width={size}
      height={size}
      aria-hidden="true"
      focusable="false"
    >
      <circle className="arri-glow" cx="32" cy="32" r="30" />
      <circle className="arri-body" cx="32" cy="32" r="18" />
      <circle className="arri-ring" cx="32" cy="32" r="24" fill="none" strokeWidth="3" />
    </svg>
  );
}
