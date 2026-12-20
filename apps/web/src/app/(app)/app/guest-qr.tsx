"use client";

import QRCode from "qrcode";
import { useEffect, useState } from "react";

/** A new hand-off well before the last one's 15 minutes are up (lib/beta/gate.ts). */
const REDRAW_MS = 10 * 60 * 1000;

/**
 * A short-lived hand-off token for this visitor's phone (`POST /api/beta/handoff`), or null
 * with the gate off or when none can be had: the QR is then the plain `/wallet`, and the phone
 * asks for the code as before.
 */
async function handoffToken(): Promise<string | null> {
  try {
    const res = await fetch("/api/beta/handoff", { method: "POST", cache: "no-store" });
    if (!res.ok) return null;
    const body = (await res.json()) as { handoff?: unknown };
    return typeof body.handoff === "string" ? body.handoff : null;
  } catch {
    return null;
  }
}

/**
 * The guest wallet on a phone: a QR of this site's own `/wallet`, drawn here from the address
 * the tester is on. With the beta gate on it carries a 15-minute hand-off token (never the
 * code), so the phone opens the wallet already unlocked under the same code; it redraws itself
 * before the token ends.
 */
export function GuestQr() {
  const [drawn, setDrawn] = useState<{ url: string; qr: string | null } | null>(null);
  const qr = drawn ? (drawn.qr ?? "failed") : null;
  const target = drawn ? `${new URL(drawn.url).origin}/wallet` : null;

  useEffect(() => {
    let live = true;
    const draw = async () => {
      const token = await handoffToken();
      const url = new URL("/wallet", window.location.origin);
      if (token !== null) url.searchParams.set("handoff", token);
      const href = url.toString();
      const next = await QRCode.toDataURL(href, {
        margin: 4,
        width: 320,
        errorCorrectionLevel: "M",
        color: { dark: "#0b1621", light: "#ffffff" },
      }).then(
        (dataUrl) => ({ url: href, qr: dataUrl }),
        () => ({ url: href, qr: null }),
      );
      if (live) setDrawn(next);
    };
    void draw();
    const timer = window.setInterval(() => void draw(), REDRAW_MS);
    return () => {
      live = false;
      window.clearInterval(timer);
    };
  }, []);

  return (
    <figure className="home-qr" data-testid="guest-qr" data-url={drawn?.url}>
      <div className="home-qr-box">
        {qr && qr !== "failed" ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={qr} width={200} height={200} alt="" />
        ) : null}
      </div>
      <figcaption>
        <strong>Guest wallet on your phone</strong>
        <span>
          Scan to open the wallet on your phone, already unlocked: no beta code to type. The QR
          renews itself every few minutes.
        </span>
        {qr === "failed" ? <span>Could not draw the QR code. Use the link instead.</span> : null}
        {target ? <a href="/wallet">{target.replace(/^https?:\/\//, "")}</a> : null}
      </figcaption>
    </figure>
  );
}
