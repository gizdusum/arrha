import Link from "next/link";

/** The Arrha seal's flat mark (design/v4/emblem-seal): two piers and the pledge between them. */
export const MARK_PATH = "M3 20V9l7-5v4L6 11v9zm18 0V9l-7-5v4l4 3v9zM12 12l3 4-3 4-3-4z";

/** The seal mark, drawn in the current amber fill. Decorative unless given a `title`. */
export function Mark({
  size = 20,
  className = "",
  title,
}: {
  size?: number;
  className?: string;
  title?: string;
}) {
  return (
    <svg
      className={`mark ${className}`.trim()}
      viewBox="0 0 24 24"
      width={size}
      height={size}
      aria-hidden={title ? undefined : true}
      role={title ? "img" : undefined}
      focusable="false"
    >
      {title ? <title>{title}</title> : null}
      <path d={MARK_PATH} />
    </svg>
  );
}

/**
 * The lockup: the seal mark beside the wordmark, which keeps its own amber dot. The link's name
 * is the word "Arrha" (the mark is decorative).
 */
export function Wordmark({ href = "/", className = "" }: { href?: string; className?: string }) {
  return (
    <Link href={href} className={`wordmark ${className}`.trim()}>
      <Mark size={22} className="wordmark-mark" />
      <span>
        Arrha
        <span className="wordmark-dot" aria-hidden="true">
          .
        </span>
      </span>
    </Link>
  );
}
