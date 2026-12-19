"use client";

import {
  Arri,
  ARRI_GESTURES,
  ARRI_PAGE_MODES,
  ARRI_STORY_STATES,
  ArriHideToggle,
  CounterScene,
  CounterSet,
  type CounterStep,
} from "@/components/arri";
import "./arri-preview.css";

const SIZES = [16, 24, 48, 96, 400] as const;
const STEPS: CounterStep[] = [0, 1, 2, 3, 4, 5, 6];
const SCREENS = ["choice", "approve", "held", "released"] as const;

export function ArriPreview() {
  return (
    <div className="ap" data-testid="arri-preview">
      <header className="ap-head">
        <h1>Arri</h1>
        <p>
          Arrha&apos;s companion: the star itself is the body. One SVG rig: the counter story&apos;s
          states, a mode for every page hero and the landing&apos;s gestures, in full or close-up
          framing. Decorative only; under reduced motion each is a still.
        </p>
        <ArriHideToggle />
      </header>

      <section aria-labelledby="ap-states">
        <h2 id="ap-states">The counter story</h2>
        <ul className="ap-grid">
          {ARRI_STORY_STATES.map((s) => (
            <li key={s} className="ap-tile" data-testid={`arri-state-${s}`}>
              <Arri state={s} size={200} />
              <span>{s}</span>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="ap-modes">
        <h2 id="ap-modes">Page modes</h2>
        <ul className="ap-grid">
          {ARRI_PAGE_MODES.map((m) => (
            <li key={m} className="ap-tile" data-testid={`arri-mode-${m}`}>
              <Arri mode={m} size={220} />
              <span>{m}</span>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="ap-facing">
        <h2 id="ap-facing">Facing left (labels stay readable)</h2>
        <ul className="ap-grid">
          {(["inspecting", "guarding", "building", "explaining"] as const).map((m) => (
            <li key={m} className="ap-tile" data-testid={`arri-left-${m}`}>
              <Arri mode={m} size={220} facing="left" />
              <span>{m}, facing left</span>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="ap-throw">
        <h2 id="ap-throw">Sealing, the ring thrown</h2>
        <ul className="ap-grid">
          <li className="ap-tile" data-testid="arri-throw">
            <Arri state="sealing" ring="throw" size={220} />
            <span>sealing, ring=&quot;throw&quot;</span>
          </li>
        </ul>
      </section>

      <section aria-labelledby="ap-gestures">
        <h2 id="ap-gestures">Landing gestures</h2>
        <ul className="ap-grid">
          {ARRI_GESTURES.map((m) => (
            <li key={m} className="ap-tile" data-testid={`arri-mode-${m}`}>
              <Arri mode={m} size={200} />
              <span>{m}</span>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="ap-close">
        <h2 id="ap-close">Close-up: a phone held up to the viewer</h2>
        <ul className="ap-grid">
          {SCREENS.map((sc) => (
            <li key={sc} className="ap-tile" data-testid={`arri-closeup-${sc}`}>
              <Arri
                mode={sc === "choice" ? "choosing" : "explaining"}
                framing="closeup"
                screen={sc}
                size={240}
              />
              <span>closeup · {sc}</span>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="ap-sizes">
        <h2 id="ap-sizes">Sizes</h2>
        <p>With a mouse, the largest follows the pointer (look=&quot;pointer&quot;).</p>
        <div className="ap-sizes">
          {SIZES.map((n) => (
            <figure key={n} className="ap-size" data-testid={`arri-size-${String(n)}`}>
              <Arri size={n} look={n >= 96 ? "pointer" : "none"} />
              <figcaption>{n} px</figcaption>
            </figure>
          ))}
        </div>
      </section>

      <section aria-labelledby="ap-steps">
        <h2 id="ap-steps">Counter scene, step by step</h2>
        <ul className="ap-steps">
          {STEPS.map((s) => (
            <li key={s} className="ap-step" data-testid={`counter-step-${String(s)}`}>
              <CounterSet step={s} />
              <span>Step {s}</span>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="ap-scene">
        <h2 id="ap-scene">Counter scene, pinned</h2>
        <CounterScene />
      </section>
    </div>
  );
}
