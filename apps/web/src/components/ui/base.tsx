"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import type { HoldStatus } from "@/lib/arrha/types";
import { useAnnounce } from "./live-region";
import { formatDateTime, type TimeOptions } from "./time";

export { errorText } from "@/lib/arrha/action";

/** Marks anything not backed by the chain yet. Listed in docs/LIMITATIONS.md. */
/**
 * The orchid "Mock" mark. Use it once per screen, next to behaviour that differs from the real
 * app. `quiet` is for repeated marks (one per row or receipt): muted, no orchid, so the mock
 * colour does not compete with the amber primary (audit A2-08).
 */
export function MockBadge({
  title = "Mock: not on chain yet",
  quiet = false,
}: {
  title?: string;
  quiet?: boolean;
}) {
  return (
    <span
      className={quiet ? "badge badge-mock-quiet" : "badge badge-mock"}
      title={title}
      data-testid="mock-badge"
    >
      Mock
    </span>
  );
}

const STATUS_LABEL: Record<HoldStatus, string> = {
  requested: "Waiting for guest",
  declined: "Declined",
  cancelled: "Cancelled",
  active: "Held",
  captured: "Captured",
  released: "Released",
  expired: "Expired",
};

export function StatusPill({ status }: { status: HoldStatus }) {
  return <span className={`pill pill-${status}`}>{STATUS_LABEL[status]}</span>;
}

/** Copies to the clipboard; resolves false when the browser refuses (no permission, no API). */
async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

type CopyState = "idle" | "copied" | "failed";
const COPY_LABEL: Record<CopyState, string> = {
  idle: "Copy",
  copied: "Copied",
  failed: "Copy failed",
};

/**
 * Copies `text` and reports the result twice: a visible state that returns to idle after 1.5 s,
 * and one sentence through the page's live region (`what` names the thing, e.g. "Address").
 */
function useCopy(text: string, what: string) {
  const [state, setState] = useState<CopyState>("idle");
  const announce = useAnnounce();
  const timer = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    [],
  );
  const copy = () => {
    void copyText(text).then((ok) => {
      setState(ok ? "copied" : "failed");
      announce(
        ok
          ? `${what} copied.`
          : `Could not copy the ${what.toLowerCase()}. Select it and copy it by hand.`,
      );
      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setState("idle"), 1500);
    });
  };
  return { state, label: COPY_LABEL[state], copy };
}

export function CopyButton({ text, what = "Link" }: { text: string; what?: string }) {
  const { label, copy } = useCopy(text, what);
  return (
    <button className="btn" type="button" onClick={copy}>
      {label}
    </button>
  );
}

function CopyIcon({ state }: { state: CopyState }) {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
      {state === "copied" ? (
        <path d="M3 8.5l3 3 7-7" fill="none" stroke="currentColor" strokeWidth="1.75" />
      ) : state === "failed" ? (
        <path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" strokeWidth="1.75" />
      ) : (
        <>
          <rect
            x="5.5"
            y="5.5"
            width="8"
            height="8"
            rx="1.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
          />
          <path d="M10.5 3.5v-1h-8v8h1" fill="none" stroke="currentColor" strokeWidth="1.5" />
        </>
      )}
    </svg>
  );
}

/**
 * An address with a copy button. The text stays selectable; the 44 px icon button copies it,
 * shows a check (or a cross when the browser refuses) and announces the result.
 * `full` shows every character (for addresses the user should check).
 */
export function Address({
  value,
  full = false,
  label = "address",
}: {
  value: string;
  full?: boolean;
  /** What the address is, for the buttons' names: "Copy merchant address", "Show full merchant address". */
  label?: string;
}) {
  const { state, copy } = useCopy(value, label.charAt(0).toUpperCase() + label.slice(1));
  // G-08: the short form hides the middle; a tap shows the whole address in place, because a
  // `title` tooltip never shows on touch.
  const [open, setOpen] = useState(false);
  const short = value.length > 14 ? `${value.slice(0, 6)}…${value.slice(-6)}` : value;
  const expandable = !full && short !== value;
  const cls = ["address", full && "address-full", open && "address-open"].filter(Boolean).join(" ");
  return (
    <span className={cls} data-testid="address">
      {expandable ? (
        <button
          type="button"
          className="address-reveal"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
          data-testid="address-reveal"
        >
          <span className="sr-only">{open ? `Hide full ${label}: ` : `Show full ${label}: `}</span>
          <code className="address-text" title={value}>
            {open ? value : short}
          </code>
        </button>
      ) : (
        <code title={value}>{full ? value : short}</code>
      )}
      <button
        type="button"
        className={`icon-btn copy-btn copy-btn-${state}`}
        onClick={copy}
        aria-label={state === "copied" ? `${label} copied` : `Copy ${label} ${value}`}
        data-state={state}
      >
        <CopyIcon state={state} />
      </button>
    </span>
  );
}

/** The failure of a user action. Announced to screen readers; never hidden. */
export function ActionError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p className="error" role="alert" data-testid="action-error">
      {message}
    </p>
  );
}

export function Card({
  title,
  aside,
  children,
}: {
  title: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="card">
      <header className="card-head">
        <h2>{title}</h2>
        {aside}
      </header>
      {children}
    </section>
  );
}

const never = () => () => undefined;

/**
 * False on the server and during hydration, true after: for content that depends on the
 * reader's clock or zone, which a server render would get wrong.
 */
export function useMounted(): boolean {
  return useSyncExternalStore(
    never,
    () => true,
    () => false,
  );
}

/** The UI kit's date: one format for the whole app (time.ts, audit A2-06). */
export function formatDate(iso: string, opts?: TimeOptions): string {
  return formatDateTime(iso, opts);
}
