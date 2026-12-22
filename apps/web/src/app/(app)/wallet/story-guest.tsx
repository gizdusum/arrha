"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSyncExternalStore } from "react";
import { DeskIcon, StoryBar } from "@/components/story/story-bar";
import type { HoldStatus } from "@/lib/arrha";
import { useT } from "@/lib/i18n/client";
import { guestView } from "@/lib/story/story";
import { inStoryFrame, saveStory, useStory } from "@/lib/story/story-store";

const noSubscribe = () => () => undefined;

/**
 * The guided demo on the guest's side: "Step 2 of 4, You are the guest" above the wallet, and
 * the way back to the front desk at its foot, for the story's own hold only. Inside the phone
 * frame of the wide-screen story the desk is beside it, so there is no handoff button.
 */
export function useStoryHold(): string | null {
  const story = useStory();
  return story && !story.finished ? story.holdId : null;
}

export function StoryGuestBar({ status }: { status: HoldStatus }) {
  const v = guestView(status);
  if (v.step === 0 || v.step === 5) return null;
  return <StoryBar step={v.step} role="guest" />;
}

export function StoryGuestFoot({ status }: { status: HoldStatus }) {
  const t = useT();
  const router = useRouter();
  const story = useStory();
  const framed = useSyncExternalStore(noSubscribe, inStoryFrame, () => false);
  const v = guestView(status);
  if (framed || !story) return null;
  // After a refusal too: the desk shows what a refused request looks like, and starts again.
  if (v.screen === "approved" || v.screen === "declined") {
    return (
      <div className="story-foot" data-testid="story-foot">
        <Link href="/app/demo" className="btn btn-to-desk btn-block gw-big-btn">
          <DeskIcon />
          {t("Back to the front desk")}
        </Link>
      </div>
    );
  }
  if (v.screen === "result") {
    return (
      <div className="story-foot" data-testid="story-foot">
        <button
          type="button"
          className="btn btn-primary btn-block gw-big-btn"
          onClick={() => {
            saveStory({ ...story, finished: true });
            router.push("/app/demo");
          }}
        >
          {t("Finish the story")}
        </button>
      </div>
    );
  }
  return null;
}
