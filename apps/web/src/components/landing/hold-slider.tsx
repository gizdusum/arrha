"use client";

import { useId, useState } from "react";
import { HoldBar } from "@/components/ui";
import { formatUsdc } from "@/lib/arrha/amount";
import { LIFE_HOURS, STOPS, momentAt, type EventKind } from "./hold-slider-model";

const MARK: Record<EventKind, string> = {
  request: "Request",
  approve: "Held",
  refused: "Refused",
  capture: "Captured",
  release: "Released",
  end: "Ended",
};

/**
 * "The hold, in your hand": drag time across one hold's life. A native range input, so it
 * works with arrows, Page Up and Down, Home and End, and a screen reader hears one sentence per
 * moment (`aria-valuetext`). The step buttons jump to each event. Nothing animates on its own;
 * the server renders the finished stay, which is also what a reader without scripts sees.
 */
export function HoldSlider({ initial = 45 }: { initial?: number }) {
  const [t, setT] = useState(initial);
  const id = useId();
  const m = momentAt(t);
  const done = new Set(m.events.map((e) => e.kind));

  return (
    <div className="slider" data-testid="hold-slider" data-hours={t}>
      <div className="slider-control">
        <div className="slider-head">
          <label htmlFor={`${id}-time`} className="slider-label">
            Time in the stay
          </label>
          <output htmlFor={`${id}-time`} className="slider-clock" aria-hidden="true">
            {m.clock}
          </output>
        </div>
        <input
          id={`${id}-time`}
          className="slider-range"
          type="range"
          min={0}
          max={LIFE_HOURS}
          step={1}
          value={t}
          aria-valuetext={m.summary}
          onChange={(e) => setT(Number(e.target.value))}
        />
        <div className="slider-stops" role="group" aria-label="Jump to a moment">
          {STOPS.map((s) => (
            <button
              key={s.at}
              type="button"
              className="slider-stop"
              aria-pressed={t === s.at}
              onClick={() => setT(s.at)}
            >
              {s.label}
            </button>
          ))}
        </div>
        <p className="slider-summary" aria-hidden="true">
          {m.summary}
        </p>
      </div>

      <div className="slider-panels">
        <section className="slider-panel" aria-label="Guest wallet">
          <h3 className="slider-panel-title">Guest wallet</h3>
          <p className="slider-figures">
            <span>
              <span className="slider-k">Free</span>
              <span className="slider-v">{formatUsdc(m.free)}</span>
            </span>
            <span>
              <span className="slider-k">Held</span>
              <span className="slider-v slider-held">{formatUsdc(m.held)}</span>
            </span>
          </p>
          <HoldBar free={m.free} held={m.held} size="lg" />
          <p className="slider-note">
            The held money never leaves this wallet until it is captured.
          </p>
        </section>

        <section className="slider-panel" aria-label="Hotel Galata">
          <h3 className="slider-panel-title">Hotel Galata</h3>
          <p className="slider-figures">
            <span>
              <span className="slider-k">Received</span>
              <span className="slider-v">{formatUsdc(m.merchant)}</span>
            </span>
            <span>
              <span className="slider-k">Can still take</span>
              <span className="slider-v">{formatUsdc(done.has("end") ? 0n : m.held)}</span>
            </span>
          </p>
          <ol className="slider-log" aria-label="On chain, so far">
            {m.events.map((e) => (
              <li key={e.kind} className={`slider-event slider-event-${e.kind}`}>
                <span className="slider-mark">{MARK[e.kind]}</span>
                <span className="slider-text">{e.text}</span>
                {e.id && <code className="slider-id">{e.id}</code>}
              </li>
            ))}
          </ol>
        </section>
      </div>
      <p className="slider-fine">
        An illustration with made-up ids. Real holds are in the ledger below.
      </p>
    </div>
  );
}
