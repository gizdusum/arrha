"use client";

import {
  Arri,
  ARRI_STATES,
  ArriHideToggle,
  CounterScene,
  CounterSet,
  type CounterStep,
} from "@/components/arri";
import "./arri-preview.css";

const SIZES = [16, 24, 48, 96, 400] as const;
const STEPS: CounterStep[] = [0, 1, 2, 3, 4, 5, 6];

export function ArriPreview() {
  return (
    <div className="ap" data-testid="arri-preview">
      <header className="ap-head">
        <h1>Arri</h1>
        <p>
          Arrha&apos;s companion: the star itself is the body. Seven states, drawn as one SVG rig.
          Decorative only; under reduced motion each state is a still.
        </p>
        <ArriHideToggle />
      </header>

      <section aria-labelledby="ap-states">
        <h2 id="ap-states">States</h2>
        <ul className="ap-grid">
          {ARRI_STATES.map((s) => (
            <li key={s} className="ap-tile" data-testid={`arri-state-${s}`}>
              <Arri state={s} size={200} />
              <span>{s}</span>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="ap-sizes">
        <h2 id="ap-sizes">Sizes</h2>
        <div className="ap-sizes">
          {SIZES.map((n) => (
            <figure key={n} className="ap-size">
              <Arri size={n} />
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
