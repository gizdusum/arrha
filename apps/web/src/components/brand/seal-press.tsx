import { Mark } from "./mark";

/**
 * The seal press (design/v4/emblem-seal): shown once a passkey approval is confirmed, never
 * before. The press runs once in 250 ms on mount; under reduced motion it is the sealed end
 * state. Pure CSS, so there is nothing to pause off screen.
 */
export function SealPress({ label }: { label: string }) {
  return (
    <p className="seal-press" data-testid="seal-press">
      <span className="seal-press-mark">
        <Mark size={22} />
      </span>
      <span>{label}</span>
    </p>
  );
}
