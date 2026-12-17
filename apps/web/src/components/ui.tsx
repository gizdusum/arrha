"use client";

import { useState, type ReactNode } from "react";
import type { HoldStatus } from "@/lib/arrha/types";

export { errorText } from "@/lib/arrha/action";

/** Marks anything not backed by the chain yet. Listed in docs/LIMITATIONS.md. */
export function MockBadge({ title = "Mock: not on chain yet" }: { title?: string }) {
  return (
    <span className="badge badge-mock" title={title} data-testid="mock-badge">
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

function useCopy(text: string) {
  const [state, setState] = useState<CopyState>("idle");
  const copy = () => {
    void copyText(text).then((ok) => {
      setState(ok ? "copied" : "failed");
      window.setTimeout(() => setState("idle"), 1500);
    });
  };
  return { label: COPY_LABEL[state], copy };
}

export function CopyButton({ text }: { text: string }) {
  const { label, copy } = useCopy(text);
  return (
    <button className="btn" type="button" onClick={copy}>
      {label}
    </button>
  );
}

/** An address that copies on tap. `full` shows every character (for addresses to check). */
export function Address({ value, full = false }: { value: string; full?: boolean }) {
  const { label, copy } = useCopy(value);
  const short = value.length > 14 ? `${value.slice(0, 6)}…${value.slice(-6)}` : value;
  return (
    <button
      type="button"
      className={full ? "address address-full" : "address"}
      title={value}
      onClick={copy}
    >
      <code>{full ? value : short}</code>
      <span className="address-hint">{label}</span>
    </button>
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

export function formatDate(iso: string): string {
  return new Date(iso).toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}
