"use client";

import { usePathname } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { useAnnounce, useRetract } from "@/components/ui/live-region";
import { useT } from "@/lib/i18n/client";
import { Arri, type ArriState } from "./arri";
import { ARRI_DELAY_MS, ARRI_DONE, ARRI_DONE_MS, arriLine, type ArriWorkKind } from "./arri-lines";
import {
  clearArriWork,
  endArriBeat,
  readArriWork,
  readServerArriWork,
  subscribeArriWork,
  type ArriWork,
} from "./arri-work";
import "./arri-work-ghost.css";

/**
 * What Arri does with his points for each kind of action. Not "inspecting": its ledger reads
 * "140 USDC", which would be a wrong amount next to a real one.
 */
const POSE: Record<ArriWorkKind, ArriState> = {
  create: "building",
  connect: "stargazing",
  approve: "sealing",
  send: "pointing",
  topup: "releasing",
  remove: "reading",
  charge: "signing",
  release: "releasing",
  setup: "building",
  request: "pointing",
  settle: "pointing",
};

/** Marks the panel that acts (the guided demo's desk): Arri shows inside it, not over the page. */
export const ARRI_STAGE = { "data-arri-stage": "" } as const;

/** The running action once it has lasted long enough to show, and the time it has taken. */
function useShown(work: ArriWork | null): { shown: boolean; elapsed: number } {
  const [tick, setTick] = useState<{ id: number; elapsed: number } | null>(null);
  useEffect(() => {
    if (!work) return;
    const read = () => {
      setTick({ id: work.id, elapsed: Date.now() - work.since });
    };
    let interval: number | undefined;
    const first = window.setTimeout(
      () => {
        read();
        interval = window.setInterval(read, 250);
      },
      Math.max(0, work.since + ARRI_DELAY_MS - Date.now()),
    );
    return () => {
      window.clearTimeout(first);
      window.clearInterval(interval);
    };
  }, [work]);
  return work && tick?.id === work.id
    ? { shown: true, elapsed: tick.elapsed }
    : { shown: false, elapsed: 0 };
}

/**
 * Arri, a friendly ghost in the middle of the screen while an action is with the network: a soft
 * dim, Arri at work, and a bubble with a new line every 3 s (arri-lines.ts). Mounted once, in the
 * app's shell; actions reach it through arri-work.ts.
 *
 * It is company, not status. It takes no clicks and no focus, screen readers skip it (an action
 * whose page has no status of its own has the first line read out once), and the page under it
 * keeps the truthful progress. In the top layer, so it also shows over the approval sheet.
 */
export function ArriWorkGhost() {
  const { current, finished } = useSyncExternalStore(
    subscribeArriWork,
    readArriWork,
    readServerArriWork,
  );
  const { shown, elapsed } = useShown(current);

  // Another page: the last page's action is not this page's business.
  const pathname = usePathname();
  const from = useRef(pathname);
  useEffect(() => {
    if (from.current === pathname) return;
    from.current = pathname;
    clearArriWork();
  }, [pathname]);

  useEffect(() => {
    if (!finished) return;
    const timer = window.setTimeout(endArriBeat, ARRI_DONE_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [finished]);

  const t = useT();
  const announce = useAnnounce();
  const retract = useRetract();
  const say = shown && current?.say ? t(arriLine(current.kind, 0)) : "";
  useEffect(() => {
    if (say === "") return;
    announce(say);
    return () => {
      retract(say);
    };
  }, [announce, retract, say]);

  if (finished)
    return (
      <GhostView key={finished.id} kind={finished.kind} line={t(ARRI_DONE[finished.kind])} done />
    );
  if (!current || !shown) return null;
  return (
    <GhostView key={current.id} kind={current.kind} line={t(arriLine(current.kind, elapsed))} />
  );
}

function GhostView({
  kind,
  line,
  done = false,
}: {
  kind: ArriWorkKind;
  line: string;
  done?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // Only ever rendered in the browser, after an action: the page and its panels are there.
  const [stage] = useState(() => document.querySelector("[data-arri-stage]"));
  useLayoutEffect(() => {
    const el = ref.current;
    // The top layer shows over an open approval sheet. A browser without popovers shows it as a
    // fixed layer instead.
    if (stage || !el || typeof el.showPopover !== "function") return;
    if (!el.matches(":popover-open")) el.showPopover();
  }, [stage]);
  const view = (
    <div
      ref={ref}
      popover={stage ? undefined : "manual"}
      className={`arri-work ${stage ? "arri-work-in" : ""} ${done ? "arri-work-done" : ""}`}
      aria-hidden="true"
      data-testid="arri-work"
      data-kind={kind}
      data-phase={done ? "done" : "working"}
    >
      <div className="arri-work-body">
        <p className="arri-work-bubble" key={line} data-testid="arri-work-line">
          {line}
        </p>
        <div className="arri-work-star">
          <Arri state={done ? "greeting" : POSE[kind]} size={168} glow={false} />
        </div>
        <span className="arri-work-shadow" />
      </div>
    </div>
  );
  return createPortal(view, stage ?? document.body);
}
