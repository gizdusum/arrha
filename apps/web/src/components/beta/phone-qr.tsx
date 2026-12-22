"use client";

import QRCode from "qrcode";
import { useEffect, useState } from "react";
import { useT } from "@/lib/i18n/client";
import { useBetaGate } from "./beta-gate";
import "./phone-qr.css";

/** Ask for a new hand-off this long before the current one ends (they last 15 minutes). */
const RENEW_BEFORE_MS = 3 * 60 * 1000;
/** With no hand-off (gate off, refused, offline), try again after this long. */
const RETRY_MS = 60 * 1000;

interface Handoff {
  readonly token: string;
  readonly endsMs: number;
}

/**
 * A short-lived hand-off for this visitor's own phone (`POST /api/beta/handoff`), or null with
 * the gate off or when none can be had.
 */
async function fetchHandoff(): Promise<Handoff | null> {
  try {
    const res = await fetch("/api/beta/handoff", { method: "POST", cache: "no-store" });
    if (!res.ok) return null;
    const body = (await res.json()) as { handoff?: unknown; expiresAt?: unknown };
    const endsMs = Date.parse(typeof body.expiresAt === "string" ? body.expiresAt : "");
    return typeof body.handoff === "string" && Number.isFinite(endsMs)
      ? { token: body.handoff, endsMs }
      : null;
  } catch {
    return null;
  }
}

export interface PhoneLink {
  /** The address the QR holds: `/wallet`, with `?handoff=` when this visitor is unlocked. */
  readonly url: string;
  /** The QR as a PNG data URL; null when it could not be drawn. */
  readonly qr: string | null;
  /** Whether the QR carries this visitor's hand-off (so the phone needs no code). */
  readonly personal: boolean;
}

/**
 * This visitor's own QR for their phone. With the beta gate on and this browser unlocked it
 * carries a 15-minute hand-off token signed for their code (never the code itself): the phone
 * opens `/wallet` with its own 30-day pass and is never asked for the code. It is renewed
 * before it ends while the page is open, and at once when the page comes back into view (a
 * sleeping tab's timers run late), so it never shows a token that has ended. Null until drawn.
 */
export function usePhoneLink(): PhoneLink | null {
  const [link, setLink] = useState<PhoneLink | null>(null);

  useEffect(() => {
    let live = true;
    let timer: number | undefined;
    let endsMs = 0;
    const draw = async () => {
      window.clearTimeout(timer);
      const handoff = await fetchHandoff();
      const url = new URL("/wallet", window.location.origin);
      if (handoff !== null) url.searchParams.set("handoff", handoff.token);
      const href = url.toString();
      const qr = await QRCode.toDataURL(href, {
        margin: 4,
        width: 320,
        errorCorrectionLevel: "M",
        color: { dark: "#0a0a0a", light: "#ffffff" },
      }).catch(() => null);
      if (!live) return;
      endsMs = handoff?.endsMs ?? 0;
      setLink({ url: href, qr, personal: handoff !== null });
      const wait =
        handoff === null ? RETRY_MS : Math.max(5_000, endsMs - RENEW_BEFORE_MS - Date.now());
      timer = window.setTimeout(() => void draw(), wait);
    };
    const onShow = () => {
      if (document.visibilityState === "visible" && Date.now() > endsMs - RENEW_BEFORE_MS) {
        void draw();
      }
    };
    void draw();
    document.addEventListener("visibilitychange", onShow);
    return () => {
      live = false;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onShow);
    };
  }, []);

  return link;
}

/**
 * "Continue on your phone": this visitor's own QR (`usePhoneLink`), for the screens after an
 * unlock. Shows nothing until the QR carries a hand-off, so it never offers a phone a code door.
 */
export function PhoneQr() {
  const t = useT();
  const link = usePhoneLink();
  if (link?.personal !== true || link.qr === null) return null;
  return (
    <figure className="phone-qr" data-testid="phone-qr" data-url={link.url}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={link.qr} width={120} height={120} alt="" />
      <figcaption>
        <strong>{t("Continue on your phone")}</strong>
        <span>
          {t(
            "Scan with the phone camera: the wallet opens already unlocked, no code to type. This QR is yours and renews itself every few minutes.",
          )}
        </span>
      </figcaption>
    </figure>
  );
}

/**
 * The same QR folded away, for screens where it must not compete with something else (the
 * desk, where the guest's per-request QR is the main one). Only for an unlocked visitor, and
 * no token is asked for until it is opened.
 */
export function PhoneQrDetails() {
  const t = useT();
  const gate = useBetaGate();
  const [open, setOpen] = useState(false);
  if (gate !== "unlocked") return null;
  return (
    <details
      className="phone-qr-more"
      data-testid="phone-qr-more"
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary>{t("Continue on your phone")}</summary>
      {open ? <PhoneQr /> : null}
    </details>
  );
}
