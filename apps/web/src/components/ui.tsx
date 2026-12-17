"use client";

import { useState, type ReactNode } from "react";
import type { HoldStatus } from "@/lib/arrha/types";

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

export function Address({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  const short = value.length > 14 ? `${value.slice(0, 6)}…${value.slice(-6)}` : value;
  return (
    <button
      type="button"
      className="address"
      title={value}
      onClick={() => {
        void navigator.clipboard?.writeText(value);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1200);
      }}
    >
      <code>{short}</code>
      <span className="address-hint">{copied ? "Copied" : "Copy"}</span>
    </button>
  );
}

export function Card({ title, aside, children }: { title: ReactNode; aside?: ReactNode; children: ReactNode }) {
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

export function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
