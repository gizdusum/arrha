"use client";

import Image from "next/image";
import QRCode from "qrcode";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Arri } from "@/components/arri/arri";
import { CopyButton, TestUsdcNote, formatEnds } from "@/components/ui";
import { formatMoney, formatUsdc, type HoldRecord } from "@/lib/arrha";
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
    // A 4-module quiet zone and level L: a screen is never torn or smudged, so the lowest
    // correction gives the fewest, largest modules and the long testnet link scans from further
    // away (M-02, owner test on iPhone 20 Dec).
    QRCode.toDataURL(link, {
      margin: 4,
      width: QR_SIZE,
      errorCorrectionLevel: "L",
      color: { dark: "#0a0a0a", light: "#ffffff" },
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
          {approved ? "The guest approved" : closed ? "Request closed" : "Guest scans this"}
        </h2>
        <button
          className="btn btn-ghost"
          onClick={onDone}
          aria-describedby={approved || closed ? undefined : "share-done-note"}
        >
          {approved || closed ? "New request" : "Done"}
        </button>
      </header>
      {!approved && !closed && (
        <p id="share-done-note" className={styles.formNote} data-testid="share-done-note">
          After Done, this QR stays under Open holds: tap &ldquo;Show QR&rdquo; to bring it back.
        </p>
      )}

      {!approved && !closed && (
        <>
          {/* In the offline demo a phone cannot open this browser's localhost link, and another
              browser does not have the request: lead with this tab's guest (A2-41). On testnet
              the same button lets one person play both sides on one device; the QR stays first
              for the guest's phone. */}
          {isMock && link && <OpenAsGuest link={link} primary />}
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
          <p className={styles.scanHint}>
            {isMock
              ? "The QR works on the testnet build. Here it points at this computer, which a phone cannot open."
              : "The guest points the phone camera at it and approves with Face ID or fingerprint."}
          </p>
          {!isMock && link && <OpenAsGuest link={link} primary={false} />}
        </>
      )}

      <div className={styles.shareSummary}>
        <p className={styles.shareAmount}>
          {formatMoney(hold.authorized)} <TestUsdcNote />
        </p>
        <p className={styles.shareEnds} data-testid="share-ends">
          {formatEnds(hold.expiresAt)}
        </p>
        <p className={styles.meta}>{hold.reference || "No reference"}</p>
        <div className={styles.shareStatus}>
          <Arri state={approved ? "sealing" : closed ? "releasing" : "timekeeping"} size={44} />
          <p
            role="status"
            className={approved ? styles.okLine : styles.waitLine}
            data-testid="share-status"
          >
            {approved
              ? "Approved with a passkey. Charge it from Open holds."
              : closed
                ? outcomeLine(hold)
                : "Waiting for the guest to approve."}
          </p>
        </div>
      </div>

      {!approved && !closed && (
        <>
          <div className={styles.shareActions}>
            <CopyButton text={link} />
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
            {qr && qr !== "failed" && (
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => bigRef.current?.showModal()}
                data-testid="qr-enlarge"
              >
                Full screen
              </button>
            )}
          </div>
          <div className={styles.linkBox}>
            <input readOnly value={link} aria-label="Hold request link" data-testid="share-link" />
          </div>
          <details className={styles.details}>
            <summary>Details</summary>
            <p className={styles.formNote}>
              {isMock
                ? "Offline demo: the link opens only in this browser, where the request is kept."
                : "The link carries the request itself (amount, desk address, end time). The guest opens it on any phone and approves with a passkey on Stellar testnet. The network never lets the desk take more than the guest approved."}
            </p>
            <p className={styles.formNote}>
              Exact amount: {formatUsdc(hold.authorized)}{" "}
              {isMock ? "USDC (offline demo)" : "test USDC"}
            </p>
          </details>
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
            {formatMoney(hold.authorized)} <TestUsdcNote />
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

/** The guest link in a new tab of this browser: one person can play the desk and the guest. */
function OpenAsGuest({ link, primary }: { link: string; primary: boolean }) {
  return (
    <a
      className={`btn ${primary ? "btn-primary" : ""} ${styles.guestLink}`}
      href={link}
      target="_blank"
      rel="noopener"
      data-testid="open-as-guest"
    >
      Open as guest on this device
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}
