"use client";

import { useState } from "react";
import { useMounted } from "@/components/ui";
import { RequestTerms } from "@/app/wallet/approval-sheet";
import { parseUsdc, type HoldRecord } from "@/lib/arrha";

/**
 * The real approval sheet on the landing (audit A2-14, L-01): the wallet's own `RequestTerms`,
 * in a phone frame, for the hotel example. It is a picture of the product, so it is inert and
 * hidden from assistive tech; the timeline beside it carries the same story as text.
 *
 * The hold ends three days from now at 11:00 in the reader's zone, so it is built after mount:
 * a server render would print the server's zone and a stale date.
 */
function sampleHold(now: Date): HoldRecord {
  const end = new Date(now);
  end.setDate(end.getDate() + 3);
  end.setHours(11, 0, 0, 0);
  const at = now.toISOString();
  return {
    id: "landing-sample",
    merchant: "",
    merchantName: "Hotel Galata, front desk",
    reference: "Room 204, three nights",
    token: "USDC",
    payer: null,
    ruleId: null,
    authorized: parseUsdc("200"),
    captured: 0n,
    expiresAt: end.toISOString(),
    validUntilLedger: null,
    createdAt: at,
    updatedAt: at,
    status: "requested",
    verification: { state: "unchecked" },
    events: [],
  };
}

export function ApprovalPreview() {
  const [now] = useState(() => new Date());
  const mounted = useMounted();
  const hold = mounted ? sampleHold(now) : null;

  return (
    <figure className="phone-preview" data-testid="approval-preview">
      <div className="phone" aria-hidden="true" inert>
        <div className="phone-screen">
          {hold && (
            <RequestTerms
              hold={hold}
              onChain={false}
              after={{ free: parseUsdc("300"), held: parseUsdc("200") }}
            >
              <div className="sheet-actions">
                <span className="btn btn-primary btn-block">Approve hold</span>
                <span className="btn btn-ghost btn-block">Decline</span>
              </div>
            </RequestTerms>
          )}
        </div>
      </div>
      <figcaption className="phone-caption">
        The guest&apos;s approval sheet, as the wallet shows it. Nothing moves until the guest
        approves with a passkey.
      </figcaption>
    </figure>
  );
}
