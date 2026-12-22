"use client";

import { usePhoneLink } from "@/components/beta/phone-qr";
import { useT } from "@/lib/i18n/client";

/**
 * The guest wallet on a phone: this visitor's own QR of this site's `/wallet`
 * (components/beta/phone-qr.tsx). With the beta gate on it carries a 15-minute hand-off token
 * signed for their code (never the code), so the phone opens the wallet already unlocked, and
 * it renews itself while the page is open.
 */
export function GuestQr() {
  const t = useT();
  const link = usePhoneLink();
  const qr = link ? (link.qr ?? "failed") : null;
  const target = link ? `${new URL(link.url).origin}/wallet` : null;

  return (
    <figure className="home-qr" data-testid="guest-qr" data-url={link?.url}>
      <div className="home-qr-box">
        {qr && qr !== "failed" ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={qr} width={200} height={200} alt="" />
        ) : null}
      </div>
      <figcaption>
        <strong>{t("Guest wallet on your phone")}</strong>
        <span>
          {link?.personal
            ? t(
                "Your own QR: scan it to open the wallet on your phone, already unlocked, no beta code to type. It renews itself every few minutes.",
              )
            : t("Scan to open the wallet on your phone.")}
        </span>
        {qr === "failed" ? (
          <span>{t("Could not draw the QR code. Use the link instead.")}</span>
        ) : null}
        {target ? <a href="/wallet">{target.replace(/^https?:\/\//, "")}</a> : null}
      </figcaption>
    </figure>
  );
}
