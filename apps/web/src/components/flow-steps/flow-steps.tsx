import "./flow-steps.css";

/** The four moments of a hold, in the words the beta uses everywhere. */
export const FLOW_STEPS = ["Request", "Guest approves", "Charge", "Done"] as const;

export type FlowStep = 0 | 1 | 2 | 3;

/**
 * Where a hold is, as four numbered steps: done ones ticked, the current one lit. On "Done"
 * (3) every step is complete. A plain ordered list with `aria-current="step"`, so a screen
 * reader hears the same progress the picture shows.
 */
export function FlowSteps({
  current,
  label = "Progress",
  className,
}: {
  current: FlowStep;
  label?: string;
  className?: string | undefined;
}) {
  return (
    <ol
      className={className ? `flow-steps ${className}` : "flow-steps"}
      aria-label={label}
      data-testid="flow-steps"
      data-step={current}
    >
      {FLOW_STEPS.map((name, i) => {
        const state = i < current || current === 3 ? "done" : i === current ? "current" : "todo";
        return (
          <li key={name} data-state={state} aria-current={state === "current" ? "step" : undefined}>
            <span className="flow-steps-dot" aria-hidden="true">
              {state === "done" ? (
                <svg viewBox="0 0 16 16" width="14" height="14">
                  <path d="M3 8.5l3 3 7-7" fill="none" stroke="currentColor" strokeWidth="2" />
                </svg>
              ) : (
                i + 1
              )}
            </span>
            <span className="flow-steps-name">
              {name}
              {state === "done" ? <span className="sr-only"> (done)</span> : null}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
