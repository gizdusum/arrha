"use client";

import Image from "next/image";
import QRCode from "qrcode";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { CopyButton, formatDate } from "@/components/ui";
import { formatUsdc, type HoldRecord } from "@/lib/arrha";
import { useHoldBackend } from "@/lib/arrha/react";
import { useGuestLinkPass, withGuestPass } from "@/lib/beta/use-guest-link-pass";
import { isOpen, outcomeLine } from "@/lib/merchant/desk";
import styles from "./desk.module.css";

/** Drawn at 2x the shown size so it stays sharp; the shown size is set in desk.module.css. */
const QR_SIZE = 640;
const noSubscribe = () => () => undefined;

export function ShareCard({ hold, onDone }: { hold: HoldRecord; onDone: () => void }) {
  const backend = useHoldBackend();
  const headRef = useRef<HTMLHeadingElement>(null);
  const bigRef = useRef<HTMLDialogElement>(null);
  // The QR is a convenience; if it cannot be drawn, the link below still works.
  const [qr, setQr] = useState<{ dataUrl: string } | "failed" | null>(null);
  const origin = useSyncExternalStore(
    noSubscribe,
    () => window.location.origin,
    () => "",
  );
  // With the beta gate on, the link carries a pass for this request, so the guest's phone
  // opens it without a code (lib/beta/gate.ts). Wait for it rather than show a link that
  // would ask the guest for a code.
  const guestPass = useGuestLinkPass(hold.id, hold.expiresAt);
  const link =
    origin && backend && guestPass !== undefined
      ? withGuestPass(`${origin}/wallet?${backend.shareQuery(hold)}`, guestPass)
      : "";

  // On a phone the card replaces the form: bring it into view and move focus to it (M-05).
  useEffect(() => {
    const head = headRef.current;
    if (!head) return;
    head.focus({ preventScroll: true });
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    head.scrollIntoView({ block: "start", behavior: reduce ? "auto" : "smooth" });
  }, []);

  useEffect(() => {
    if (!link) return;
    // A 4-module quiet zone and level M: dense testnet links stay readable across a desk (M-02).
    QRCode.toDataURL(link, {
      margin: 4,
      width: QR_SIZE,
      errorCorrectionLevel: "M",
      color: { dark: "#0b1621", light: "#ffffff" },
    }).then(
      (dataUrl) => setQr({ dataUrl }),
      () => setQr("failed"),
    );
  }, [link]);

  const status = hold.status;
  const approved = status === "active";
  const closed = !isOpen(hold);
  const canShare = typeof navigator !== "undefined" && "share" in navigator;
  const isMock = backend?.isMock === true;

  return (
    <section
      className={`${styles.panel} ${styles.share}`}
      aria-labelledby="share-title"
      data-testid="share-card"
    >
      <header className={styles.panelHead}>
        <h2 id="share-title" ref={headRef} tabIndex={-1} className={styles.focusTarget}>
          {approved ? "The guest approved" : closed ? "Request closed" : "Show this to the guest"}
        </h2>
        <button className="btn btn-ghost" onClick={onDone}>
          {approved || closed ? "New request" : "Done"}
        </button>
      </header>

      <div className={styles.shareSummary}>
        <p className={styles.shareAmount}>
          {formatUsdc(hold.authorized)} <span>USDC</span>
        </p>
        <p className={styles.meta}>
          {hold.reference || "No reference"} · until {formatDate(hold.expiresAt)}
        </p>
        <p
          role="status"
          className={approved ? styles.okLine : styles.waitLine}
          data-testid="share-status"
        >
          {approved
            ? "Approved with a passkey. Capture it from Open holds."
            : closed
              ? outcomeLine(hold)
              : "Waiting for the guest to approve."}
        </p>
      </div>

      {!approved && !closed && (
        <>
          {/* In the offline demo a phone cannot open this browser's localhost link, and another
              browser does not have the request: lead with this tab's guest (A2-41). */}
          {isMock && link && (
            <a
              className={`btn btn-primary ${styles.guestLink}`}
              href={link}
              target="_blank"
              rel="noopener"
              data-testid="open-as-guest"
            >
              Open as guest in a new tab
            </a>
          )}
          {qr === "failed" ? (
            <p className={`${styles.qr} ${styles.qrFailed}`} role="alert">
              Could not draw the QR code. Share the link instead.
            </p>
          ) : qr ? (
            <button
              type="button"
              className={styles.qrButton}
              onClick={() => bigRef.current?.showModal()}
              aria-label="Show the QR code full screen"
            >
              <Image
                src={qr.dataUrl}
                alt="QR code for the hold request link"
                className={styles.qr}
                width={QR_SIZE}
                height={QR_SIZE}
                unoptimized
              />
            </button>
          ) : (
            <div className={styles.qr} aria-hidden="true" />
          )}
          {isMock && qr && qr !== "failed" && (
            <p className={styles.formNote}>
              The QR works on the testnet build. Here it points at this computer, which a phone
              cannot open.
            </p>
          )}
          <div className={styles.shareActions}>
            {qr && qr !== "failed" && (
              <button
                type="button"
                className="btn"
                onClick={() => bigRef.current?.showModal()}
                data-testid="qr-enlarge"
              >
                Show large QR
              </button>
            )}
            {canShare && link && (
              <button
                type="button"
                className="btn"
                onClick={() => {
                  void navigator.share({ title: "Hold request", url: link }).catch(() => undefined);
                }}
              >
                Send link
              </button>
            )}
          </div>
          <div className={styles.linkBox}>
            <input readOnly value={link} aria-label="Hold request link" data-testid="share-link" />
            <CopyButton text={link} />
          </div>
          <p className={styles.formNote}>
            {isMock
              ? "Offline demo: the link opens only in this browser, where the request is kept."
              : "The link carries the request. The guest opens it on any phone and approves with a passkey on Stellar testnet."}
          </p>
        </>
      )}

      <dialog
        ref={bigRef}
        className={styles.qrDialog}
        aria-label="Hold request QR code"
        onClick={(e) => {
          // A click on the backdrop closes it.
          if (e.target === e.currentTarget) e.currentTarget.close();
        }}
      >
        <div className={styles.qrDialogBody}>
          {qr && qr !== "failed" && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={qr.dataUrl}
              alt="QR code for the hold request link"
              className={styles.qrBig}
            />
          )}
          <p className={styles.shareAmount}>
            {formatUsdc(hold.authorized)} <span>USDC</span>
          </p>
          <p className={styles.meta}>
            {hold.merchantName} · {hold.reference || "No reference"}. Scan with the phone camera.
          </p>
          <form method="dialog">
            <button className="btn btn-primary" autoFocus>
              Close
            </button>
          </form>
        </div>
      </dialog>
    </section>
  );
}
