"use client";

import { Arri } from "./arri";
import { ArriSwitch } from "./companion";
import { useArriHidden } from "./hide";

/**
 * The goodbye at the bottom of every public page (scroll system v2, beat 6): Arri sits on the
 * footer's edge and waves, right beside the "Hide Arri" switch that sends it away. Its wave
 * starts as it scrolls into view (an Arri pauses itself off screen) and stops with the
 * landing's motion control; under reduced motion it is the still wave pose.
 */
export function FooterWave() {
  const hidden = useArriHidden();
  return (
    <span className="footer-wave">
      {hidden ? null : (
        <span className="footer-wave-arri" aria-hidden="true">
          <Arri mode="waving" size={52} />
        </span>
      )}
      <ArriSwitch />
    </span>
  );
}
