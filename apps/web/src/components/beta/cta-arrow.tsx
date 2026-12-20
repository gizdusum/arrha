/** The small arrow on the way-in buttons: it nudges forward on hover (globals.css). */
export function CtaArrow() {
  return (
    <svg
      className="cta-arrow"
      viewBox="0 0 16 16"
      width="16"
      height="16"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M3 8h9M8.5 4 12.5 8l-4 4"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
