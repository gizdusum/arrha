import { useT } from "@/lib/i18n/client";
import { STEP_TEXT, type Role } from "@/lib/story/story";

export function DeskIcon() {
  return (
    <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
      <path
        d="M4 18h16M6 18a6 6 0 0 1 12 0M12 9V7M10 7h4"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function PhoneIcon() {
  return (
    <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
      <rect
        x="7"
        y="2.5"
        width="10"
        height="19"
        rx="2.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
      />
      <path d="M11 18.5h2" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

export function RoleBadge({ role }: { role: Role }) {
  const t = useT();
  return role === "desk" ? (
    <span className="story-role story-role-desk" data-testid="story-role">
      <DeskIcon />
      {t("You are the front desk")}
    </span>
  ) : (
    <span className="story-role story-role-guest" data-testid="story-role">
      <PhoneIcon />
      {t("You are the guest")}
    </span>
  );
}

/**
 * "Step 2 of 4" with four ticks and whose turn it is (beta UX phase 2, guided demo). The ticks
 * are a picture; the words carry the meaning.
 */
export function StoryBar({ step, role }: { step: 1 | 2 | 3 | 4; role: Role | null }) {
  const t = useT();
  return (
    <div className="story-bar" data-testid="story-bar" data-step={step}>
      <div className="story-ticks" aria-hidden="true">
        {([1, 2, 3, 4] as const).map((n) => (
          <i
            key={n}
            className={
              n < step
                ? "on"
                : n === step
                  ? `cur ${role === "guest" ? "guest" : "desk"}`
                  : undefined
            }
          />
        ))}
      </div>
      <div className="story-line">
        <p className="story-step">
          {t("Step {step} of 4", { step })}
          <span className="sr-only">: {t(STEP_TEXT[step])}</span>
        </p>
        {role && <RoleBadge role={role} />}
      </div>
    </div>
  );
}
