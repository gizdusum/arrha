"use client";

import Image from "next/image";
import QRCode from "qrcode";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  ActionError,
  Address,
  Card,
  CopyButton,
  MockBadge,
  StatusPill,
  formatDate,
} from "@/components/ui";
import { requireBackend, useAction } from "@/components/use-action";
import {
  HOLD_TOKEN,
  formatUsdc,
  parseUsdc,
  type HoldRecord,
  type MerchantSigner,
} from "@/lib/arrha";
import { useHoldBackend, useHoldList } from "@/lib/arrha/react";
import { isOpen, mergeDeskHolds, remainingOf } from "@/lib/merchant/desk";
import { type MerchantState, useMerchant } from "@/lib/merchant/use-merchant";
import styles from "./desk.module.css";

const HOUR = 3600_000;
const NIGHT = 24 * HOUR;
const DEFAULT_EXPIRY_MS = 3 * NIGHT;
const EXPIRY_OPTIONS = [
  { label: "1 hour (demo)", ms: HOUR },
  { label: "1 night", ms: NIGHT },
  { label: "3 nights", ms: DEFAULT_EXPIRY_MS },
  { label: "7 nights", ms: 7 * NIGHT },
];

export function MerchantConsole() {
  const backend = useHoldBackend();
  const merchant = useMerchant();
  const ready = merchant.kind === "mock" || merchant.ready === true;
  const signer = merchant.signer;
  const address = merchant.address && ready ? merchant.address : null;
  const chain = useHoldList(address ? { merchant: address } : null);
  // Requests kept in this browser, listed at once while the chain scan catches up (M-01).
  const local = useHoldList(address ? {} : null);
  const holds = address ? mergeDeskHolds(chain.value, local.value, address) : [];
  const [sharedId, setSharedId] = useState<{ hold: HoldRecord; focus: boolean } | null>(null);
  // The share card follows the live record, so it can say when the guest approved.
  const shared = sharedId ? (holds.find((h) => h.id === sharedId.hold.id) ?? sharedId.hold) : null;
  const setShared = (h: HoldRecord | null, focus = false) =>
    setSharedId(h ? { hold: h, focus } : null);

  const open = holds.filter(isOpen);
  const closed = holds.filter((h) => !isOpen(h));

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <p className="eyebrow">Front desk</p>
          <h1>Merchant console</h1>
        </div>
        {backend?.isMock && (
          <MockBadge title="Mock backend: holds live in this browser only, nothing on chain" />
        )}
      </div>

      {merchant.kind === "testnet" && <MerchantSetup merchant={merchant} />}

      <div className="split">
        {ready && merchant.address && signer ? (
          <NewHoldForm merchant={merchant.address} onCreated={(h) => setShared(h, true)} />
        ) : (
          <Card title="Request a hold">
            <p className="muted">Set up the merchant account first.</p>
          </Card>
        )}
        {shared ? (
          <ShareCard
            key={shared.id}
            hold={shared}
            focusOnMount={sharedId?.focus === true}
            onDone={() => setShared(null)}
          />
        ) : (
          <Card title="How it works">
            <ol className="steps">
              <li>Enter the deposit and how long to hold it.</li>
              <li>Show the QR or send the link to the guest.</li>
              <li>
                The guest approves with a passkey. Funds stay in their account, reserved for you.
              </li>
              <li>At checkout, capture what was spent. The rest goes back automatically.</li>
            </ol>
          </Card>
        )}
      </div>

      <Card title={`Open holds (${open.length})`}>
        {open.length === 0 ? (
          <p className="empty">No open holds. Create a hold request above.</p>
        ) : (
          <ul className="hold-list">
            {open.map((h) => (
              <HoldRow key={h.id} hold={h} signer={signer} onShare={() => setShared(h, true)} />
            ))}
          </ul>
        )}
      </Card>

      {closed.length > 0 && (
        <Card title="Closed">
          <ul className="hold-list">
            {closed.map((h) => (
              <HoldRow key={h.id} hold={h} signer={signer} />
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}

/** Testnet merchant: a key in this browser that needs XLM and a USDC trustline once. */
function MerchantSetup({ merchant }: { merchant: Extract<MerchantState, { kind: "testnet" }> }) {
  return (
    <Card title="Merchant account" aside={<span className="badge badge-net">Testnet</span>}>
      <div className="account">
        {merchant.address ? <Address value={merchant.address} /> : <span className="muted">…</span>}
        {merchant.ready === true && <span className="success">Ready to receive USDC</span>}
      </div>
      <p className="hint">
        Demo merchant key, kept in this browser only. Captures are paid to this testnet address.
      </p>
      {merchant.ready === false && (
        <button className="btn btn-primary" onClick={merchant.setup} disabled={merchant.settingUp}>
          {merchant.settingUp ? "Setting up…" : "Set up testnet merchant account"}
        </button>
      )}
      <ActionError message={merchant.error} />
    </Card>
  );
}

function NewHoldForm({
  merchant,
  onCreated,
}: {
  merchant: string;
  onCreated: (h: HoldRecord) => void;
}) {
  const backend = useHoldBackend();
  const [merchantName, setMerchantName] = useState("Hotel Galata · Front desk");
  const [reference, setReference] = useState("Room 204");
  // The testnet faucet gives a new wallet 50 USDC.
  const [amount, setAmount] = useState(backend?.isMock === false ? "20" : "200");
  const [expiry, setExpiry] = useState(String(DEFAULT_EXPIRY_MS));
  const { busy, error, run } = useAction();

  return (
    <Card title="Request a hold">
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          run(
            () =>
              requireBackend(backend).createHoldRequest({
                merchant,
                token: HOLD_TOKEN,
                merchantName: merchantName.trim() || "Merchant",
                reference: reference.trim(),
                amount: parseUsdc(amount),
                expiresAt: new Date(Date.now() + Number(expiry)),
              }),
            onCreated,
          );
        }}
      >
        <label>
          Shown to guest as
          <input
            value={merchantName}
            onChange={(e) => setMerchantName(e.target.value)}
            maxLength={60}
          />
        </label>
        <label>
          Reference
          <input value={reference} onChange={(e) => setReference(e.target.value)} maxLength={40} />
        </label>
        <div className="row">
          <label>
            Amount (USDC)
            <input
              name="amount"
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              required
            />
          </label>
          <label>
            Hold for
            <select value={expiry} onChange={(e) => setExpiry(e.target.value)}>
              {EXPIRY_OPTIONS.map((o) => (
                <option key={o.ms} value={o.ms}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <ActionError message={error} />
        <button className="btn btn-primary" type="submit" disabled={!backend || busy}>
          {busy ? "Creating…" : "Create hold request"}
        </button>
      </form>
    </Card>
  );
}

/** Drawn at 2x the shown size so it stays sharp; the shown size is set in desk.module.css. */
const QR_SIZE = 640;
const noSubscribe = () => () => undefined;

function ShareCard({
  hold,
  focusOnMount,
  onDone,
}: {
  hold: HoldRecord;
  focusOnMount: boolean;
  onDone: () => void;
}) {
  const backend = useHoldBackend();
  const headRef = useRef<HTMLHeadingElement>(null);
  const bigRef = useRef<HTMLDialogElement>(null);
  // On a phone the card sits below the form: bring it into view and move focus to it (M-05).
  useEffect(() => {
    if (!focusOnMount) return;
    const head = headRef.current;
    if (!head) return;
    head.focus({ preventScroll: true });
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    head.scrollIntoView({ block: "start", behavior: reduce ? "auto" : "smooth" });
  }, [focusOnMount]);
  // The QR is a convenience; if it cannot be drawn, the link below still works.
  const [qr, setQr] = useState<{ dataUrl: string } | "failed" | null>(null);
  const origin = useSyncExternalStore(
    noSubscribe,
    () => window.location.origin,
    () => "",
  );
  const link = origin && backend ? `${origin}/wallet?${backend.shareQuery(hold)}` : "";

  useEffect(() => {
    if (!link) return;
    // A 4-module quiet zone and level M: dense testnet links stay readable across a desk (M-02).
    QRCode.toDataURL(link, {
      margin: 4,
      width: QR_SIZE,
      errorCorrectionLevel: "M",
      color: { dark: "#0b1621", light: "#ffffff" },
    }).then(
      (dataUrl) => {
        setQr({ dataUrl });
      },
      () => {
        setQr("failed");
      },
    );
  }, [link]);

  const approved = hold.status === "active";
  const qrImage =
    qr && qr !== "failed" ? (
      <Image
        src={qr.dataUrl}
        alt="QR code for the hold request link"
        className={styles.qr}
        width={QR_SIZE}
        height={QR_SIZE}
        unoptimized
      />
    ) : null;

  return (
    <section className="card" aria-labelledby="share-title" data-testid="share-card">
      <header className="card-head">
        <h2 id="share-title" ref={headRef} tabIndex={-1} className={styles.focusTarget}>
          {approved ? "The guest approved" : "Share with the guest"}
        </h2>
        <button className="btn btn-ghost" onClick={onDone}>
          Done
        </button>
      </header>
      <div className={styles.share}>
        {qr === "failed" ? (
          <p className={`${styles.qr} ${styles.qrFailed} error`} role="alert">
            Could not draw the QR code. Share the link instead.
          </p>
        ) : qrImage ? (
          <button
            type="button"
            className={styles.qrButton}
            onClick={() => bigRef.current?.showModal()}
            aria-label="Show the QR code full screen"
          >
            {qrImage}
          </button>
        ) : (
          <div className={styles.qr} />
        )}
        <div className="share-body">
          <p className="amount-lg">{formatUsdc(hold.authorized)} USDC</p>
          <p className="muted">
            {hold.reference || "No reference"} · until {formatDate(hold.expiresAt)}
          </p>
          <p role="status" className={approved ? "success" : "muted small"}>
            {approved
              ? "Approved with a passkey. The hold is in Open holds."
              : "Waiting for the guest to approve."}
          </p>
          {qrImage && (
            <button
              type="button"
              className="btn"
              onClick={() => bigRef.current?.showModal()}
              data-testid="qr-enlarge"
            >
              Show large QR
            </button>
          )}
          <div className="link-box">
            <input readOnly value={link} aria-label="Hold request link" data-testid="share-link" />
            <CopyButton text={link} />
          </div>
          {backend?.isMock ? (
            <p className="hint">
              <MockBadge /> The mock backend stores holds in this browser. Open the link in another
              tab of the same browser.
            </p>
          ) : (
            <p className="hint">
              The link carries the request. The guest can open it on any device, then approves with
              a passkey on Stellar testnet.
            </p>
          )}
        </div>
      </div>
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
          <p className="amount-lg">{formatUsdc(hold.authorized)} USDC</p>
          <p className="muted">Scan with the phone camera to open the request.</p>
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

function HoldRow({
  hold,
  signer,
  onShare,
}: {
  hold: HoldRecord;
  signer: MerchantSigner | null;
  onShare?: () => void;
}) {
  const backend = useHoldBackend();
  const requireSigner = () => {
    if (!signer) throw new Error("The merchant key is still loading. Try again in a moment.");
    return signer;
  };
  // Never treat an on-chain hold as valid without the merchant-side checks.
  const verified = hold.verification.state === "verified";
  const canCapture = backend?.isMock === true || verified;
  const { busy, error, run } = useAction();

  return (
    <li className="hold" data-testid="merchant-hold">
      <div className="hold-main">
        <div>
          <p className="hold-ref">{hold.reference || "No reference"}</p>
          <p className="muted small">
            Until {formatDate(hold.expiresAt)}
            {hold.validUntilLedger !== null && <> (ledger {hold.validUntilLedger})</>}
            {hold.ruleId !== null && <> · rule #{hold.ruleId}</>}
            {hold.payer && (
              <>
                {" "}
                · guest <Address value={hold.payer} />
              </>
            )}
          </p>
        </div>
        <div className="hold-figs">
          <p className="amount">{formatUsdc(hold.authorized)} USDC</p>
          {hold.captured > 0n && (
            <p className="muted small">captured {formatUsdc(hold.captured)}</p>
          )}
          <StatusPill status={hold.status} />
        </div>
      </div>
      {hold.status === "active" && <Verification hold={hold} isMock={backend?.isMock === true} />}

      {hold.status === "requested" && (
        <div className="hold-actions">
          {onShare && (
            <button className="btn" onClick={onShare}>
              Show QR
            </button>
          )}
          <button
            className="btn btn-ghost"
            disabled={busy}
            onClick={() => run(() => requireBackend(backend).cancelRequest(hold.id))}
          >
            Cancel request
          </button>
        </div>
      )}

      {hold.status === "active" && (
        <CaptureForm
          key={`${hold.id}:${hold.captured}`}
          hold={hold}
          busy={busy}
          canCapture={canCapture}
          onCapture={(amount, final) =>
            run(() =>
              requireBackend(backend).capture({ holdId: hold.id, amount, final }, requireSigner()),
            )
          }
          onRelease={() => run(() => requireBackend(backend).release(hold.id, requireSigner()))}
        />
      )}
      <ActionError message={error} />
    </li>
  );
}

/**
 * Capture and release for a held deposit. Keyed by `hold.captured` in the row, so the amount
 * resets to what is left after every capture (M-03).
 */
function CaptureForm({
  hold,
  busy,
  canCapture,
  onCapture,
  onRelease,
}: {
  hold: HoldRecord;
  busy: boolean;
  canCapture: boolean;
  onCapture: (amount: bigint, final: boolean) => void;
  onRelease: () => void;
}) {
  const remaining = remainingOf(hold);
  const [captureAmt, setCaptureAmt] = useState(formatUsdc(remaining).replace(/,/g, ""));
  const [releaseRest, setReleaseRest] = useState(true);
  return (
    <form
      className="hold-actions"
      onSubmit={(e) => {
        e.preventDefault();
        onCapture(parseUsdc(captureAmt), releaseRest);
      }}
    >
      <label className="inline">
        <span className="sr-only">Capture amount (USDC)</span>
        <input
          inputMode="decimal"
          value={captureAmt}
          onChange={(e) => setCaptureAmt(e.target.value)}
          aria-label="Capture amount (USDC)"
        />
        <span className="muted small">of {formatUsdc(remaining)}</span>
      </label>
      <label className="check">
        <input
          type="checkbox"
          checked={releaseRest}
          onChange={(e) => setReleaseRest(e.target.checked)}
        />
        Release the rest
      </label>
      <button className="btn btn-primary" type="submit" disabled={busy || !canCapture}>
        Capture
      </button>
      <button className="btn btn-ghost" type="button" disabled={busy} onClick={onRelease}>
        Release all
      </button>
    </form>
  );
}

/** Whether the hold passed the merchant-side checks (docs/threat-model.md). */
function Verification({ hold, isMock }: { hold: HoldRecord; isMock: boolean }) {
  const v = hold.verification;
  if (isMock) {
    return (
      <p className="hint" data-testid="verification">
        <MockBadge title="Mock: nothing is on chain, so nothing is verified" /> Not verified on
        chain (mock backend).
      </p>
    );
  }
  switch (v.state) {
    case "verified":
      return (
        <p className="success small" data-testid="verification">
          Verified on chain: Arrha wallet, guard on, hold rule only for you.
        </p>
      );
    case "failed":
      return (
        <p className="error" role="alert" data-testid="verification">
          Not verified: {v.reason} Do not hand over goods against this hold.
        </p>
      );
    case "unchecked":
      return (
        <p className="muted small" data-testid="verification">
          Checking the hold on chain…
        </p>
      );
  }
}
