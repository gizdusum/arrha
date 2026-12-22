"use client";

import { useId, useState } from "react";
import { HoldBar } from "@/components/ui";
import { formatUsdc } from "@/lib/arrha/amount";
import { useT } from "@/lib/i18n/client";
import { msg } from "@/lib/i18n/translate";
import { LIFE_HOURS, STOPS, momentAt, type EventKind } from "./hold-slider-model";

const MARK: Record<EventKind, string> = {
  request: msg("Request##noun"),
  approve: msg("Held"),
  refused: msg("Refused"),
  capture: msg("Captured"),
  release: msg("Released"),
  end: msg("Ended"),
};

/**
 * "The hold, in your hand": drag time across one hold's life. A native range input, so it
 * works with arrows, Page Up and Down, Home and End, and a screen reader hears one sentence per
 * moment (`aria-valuetext`). The step buttons jump to each event. Nothing animates on its own;
 * the server renders the finished stay, which is also what a reader without scripts sees.
 */
export function HoldSlider({ initial = 45 }: { initial?: number }) {
  const t = useT();
  const [hours, setHours] = useState(initial);
  const id = useId();
  const m = momentAt(hours, t);
  const done = new Set(m.events.map((e) => e.kind));

  return (
    <div className="slider" data-testid="hold-slider" data-hours={hours}>
      <div className="slider-control">
        <div className="slider-head">
          <label htmlFor={`${id}-time`} className="slider-label">
            {t("Time in the stay")}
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
          value={hours}
          aria-valuetext={m.summary}
          onChange={(e) => setHours(Number(e.target.value))}
        />
        <div className="slider-stops" role="group" aria-label={t("Jump to a moment")}>
          {STOPS.map((s) => (
            <button
              key={s.at}
              type="button"
              className="slider-stop"
              aria-pressed={hours === s.at}
              onClick={() => setHours(s.at)}
            >
              {t(s.label)}
            </button>
          ))}
        </div>
        <p className="slider-summary" aria-hidden="true">
          {m.summary}
        </p>
      </div>

      <div className="slider-panels">
        <section className="slider-panel" aria-label={t("Guest wallet")}>
          <h3 className="slider-panel-title">{t("Guest wallet")}</h3>
          <p className="slider-figures">
            <span>
              <span className="slider-k">{t("Free")}</span>
              <span className="slider-v">{t.number(formatUsdc(m.free))}</span>
            </span>
            <span>
              <span className="slider-k">{t("Held")}</span>
              <span className="slider-v slider-held">{t.number(formatUsdc(m.held))}</span>
            </span>
          </p>
          <HoldBar free={m.free} held={m.held} size="lg" />
          <p className="slider-note">
            {t("The held money never leaves this wallet until it is captured.")}
          </p>
        </section>

        <section className="slider-panel" aria-label="Hotel Galata">
          <h3 className="slider-panel-title">Hotel Galata</h3>
          <p className="slider-figures">
            <span>
              <span className="slider-k">{t("Received")}</span>
              <span className="slider-v">{t.number(formatUsdc(m.merchant))}</span>
            </span>
            <span>
              <span className="slider-k">{t("Can still take")}</span>
              <span className="slider-v">
                {t.number(formatUsdc(done.has("end") ? 0n : m.held))}
              </span>
            </span>
          </p>
          <ol className="slider-log" aria-label={t("On chain, so far")}>
            {m.events.map((e) => (
              <li key={e.kind} className={`slider-event slider-event-${e.kind}`}>
                <span className="slider-mark">{t(MARK[e.kind])}</span>
                <span className="slider-text">{t(e.text)}</span>
                {e.id && <code className="slider-id">{e.id}</code>}
              </li>
            ))}
          </ol>
        </section>
      </div>
      <p className="slider-fine">
        {t("An illustration with made-up ids. Real holds are in the ledger below.")}
      </p>
    </div>
  );
}
