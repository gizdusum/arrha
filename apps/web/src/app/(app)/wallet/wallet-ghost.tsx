"use client";

import { useEffect, useRef, useState } from "react";
import { Arri } from "@/components/arri/arri";
import { ghostLine, type GhostKind } from "./ghost-lines";

/**
 * The wallet before it exists (beta UX phase 2, PR C): while a passkey wallet is made, or found,
 * the page shows the wallet that is about to appear as a ghost (balance, bar, a hold) with a
 * small Arri and one short line in Arri's voice. The line moves on every 4 s, and after 25 s it
 * says plainly that the network is slow and that nothing is charged. The placeholders shimmer,
 * or hold still under reduced motion. Only the line is read out (a polite status); the ghost is
 * decoration.
 */
function useElapsed(): number {
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    const start = Date.now();
    const t = window.setInterval(() => {
      setElapsed(Date.now() - start);
    }, 1_000);
    return () => {
      window.clearInterval(t);
    };
  }, []);
  return elapsed;
}

export function WalletGhost({
  kind,
  specimen = false,
}: {
  kind: GhostKind;
  /** The design-system specimen: silent (no live region of its own) and never takes focus. */
  specimen?: boolean;
}) {
  const line = ghostLine(kind, useElapsed());
  // The button that started the wait is gone: focus moves to the line that replaces it.
  const lineRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (!specimen) lineRef.current?.focus({ preventScroll: true });
  }, [specimen]);
  return (
    <section className="gw-ghost" data-testid="wallet-ghost" data-kind={kind}>
      <div className="gw-ghost-voice">
        <Arri state={kind === "create" ? "building" : "inspecting"} size={64} />
        <p
          ref={lineRef}
          tabIndex={-1}
          className="gw-ghost-line"
          role={specimen ? undefined : "status"}
          data-testid="wallet-ghost-line"
        >
          {line}
        </p>
      </div>
      <div className="gw-ghost-wallet" aria-hidden="true">
        <div className="gw-ghost-card">
          <span className="gw-ghost-bone gw-ghost-label" />
          <span className="gw-ghost-bone gw-ghost-amount" />
          <span className="gw-ghost-bone gw-ghost-bar" />
          <span className="gw-ghost-bone gw-ghost-text" />
          <span className="gw-ghost-bone gw-ghost-text gw-ghost-short" />
        </div>
        <span className="gw-ghost-bone gw-ghost-title" />
        <div className="gw-ghost-card gw-ghost-hold">
          <span className="gw-ghost-bone gw-ghost-text" />
          <span className="gw-ghost-bone gw-ghost-amount gw-ghost-short" />
          <span className="gw-ghost-bone gw-ghost-steps" />
        </div>
      </div>
    </section>
  );
}
