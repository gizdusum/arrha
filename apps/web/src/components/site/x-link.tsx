import { X_URL } from "@/lib/slogan";

/** The X glyph: two crossing strokes, drawn here (no brand file). */
function XGlyph() {
  return (
    <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" focusable="false">
      <path d="M3.5 3h3.7l9.3 14h-3.7z" fill="currentColor" />
      <path d="M16 3h-1.9l-4.6 5.3 1 1.5zM4 17h1.9l4.6-5.3-1-1.5z" fill="currentColor" />
    </svg>
  );
}

/** Arrha on X, in a new tab: the footer and the menu sheet. */
export function XLink({ className = "", label = false }: { className?: string; label?: boolean }) {
  return (
    <a
      href={X_URL}
      className={`x-link ${className}`.trim()}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Arrha on X"
      data-testid="x-link"
    >
      <XGlyph />
      {label ? <span aria-hidden="true">@arrhaapp</span> : null}
    </a>
  );
}
