"use client";

import Image from "next/image";
import QRCode from "qrcode";
import { useEffect, useState, useSyncExternalStore } from "react";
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
import { HOLD_TOKEN, formatUsdc, parseUsdc, type HoldRecord } from "@/lib/arrha";
import { mockMerchantSigner } from "@/lib/arrha/mock-backend";
import { useHoldBackend, useHolds } from "@/lib/arrha/react";

/**
 * MOCK: the demo merchant's settlement address. A real merchant connects its
 * own account; that flow does not exist yet (docs/LIMITATIONS.md).
 */
const DEMO_MERCHANT = "GDEMOHOTELGALATAFRONTDESKXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX";
/** MOCK: carries the merchant address, signs nothing. */
const merchantSigner = mockMerchantSigner(DEMO_MERCHANT);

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
  const holds = useHolds({ merchant: DEMO_MERCHANT });
  const [shared, setShared] = useState<HoldRecord | null>(null);

  const open = holds.filter((h) => h.status === "requested" || h.status === "active");
  const closed = holds.filter((h) => h.status !== "requested" && h.status !== "active");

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

      <div className="split">
        <NewHoldForm onCreated={setShared} />
        {shared ? (
          <ShareCard key={shared.id} hold={shared} onDone={() => setShared(null)} />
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
              <HoldRow key={h.id} hold={h} onShare={() => setShared(h)} />
            ))}
          </ul>
        )}
      </Card>

      {closed.length > 0 && (
        <Card title="Closed">
          <ul className="hold-list">
            {closed.map((h) => (
              <HoldRow key={h.id} hold={h} />
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}

function NewHoldForm({ onCreated }: { onCreated: (h: HoldRecord) => void }) {
  const backend = useHoldBackend();
  const [merchantName, setMerchantName] = useState("Hotel Galata · Front desk");
  const [reference, setReference] = useState("Room 204");
  const [amount, setAmount] = useState("200");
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
                merchant: DEMO_MERCHANT,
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

const QR_SIZE = 360;
const noSubscribe = () => () => undefined;

function ShareCard({ hold, onDone }: { hold: HoldRecord; onDone: () => void }) {
  // The QR is a convenience; if it cannot be drawn, the link below still works.
  const [qr, setQr] = useState<{ dataUrl: string } | "failed" | null>(null);
  const origin = useSyncExternalStore(
    noSubscribe,
    () => window.location.origin,
    () => "",
  );
  const link = origin ? `${origin}/wallet?hold=${hold.id}` : "";

  useEffect(() => {
    if (!link) return;
    QRCode.toDataURL(link, {
      margin: 1,
      width: QR_SIZE,
      color: { dark: "#1d1b18", light: "#ffffff" },
    }).then(
      (dataUrl) => {
        setQr({ dataUrl });
      },
      () => {
        setQr("failed");
      },
    );
  }, [link]);

  return (
    <Card
      title="Share with the guest"
      aside={
        <button className="btn btn-ghost" onClick={onDone}>
          Done
        </button>
      }
    >
      <div className="share">
        {qr === "failed" ? (
          <p className="qr error" role="alert">
            Could not draw the QR code. Share the link instead.
          </p>
        ) : qr ? (
          <Image
            src={qr.dataUrl}
            alt="QR code for the hold request link"
            className="qr"
            width={QR_SIZE}
            height={QR_SIZE}
            unoptimized
          />
        ) : (
          <div className="qr" />
        )}
        <div className="share-body">
          <p className="amount-lg">{formatUsdc(hold.authorized)} USDC</p>
          <p className="muted">
            {hold.reference || "No reference"} · until {formatDate(hold.expiresAt)}
          </p>
          <div className="link-box">
            <input readOnly value={link} aria-label="Hold request link" data-testid="share-link" />
            <CopyButton text={link} />
          </div>
          <p className="hint">
            <MockBadge /> The mock backend stores holds in this browser. Open the link in another
            tab of the same browser.
          </p>
        </div>
      </div>
    </Card>
  );
}

function HoldRow({ hold, onShare }: { hold: HoldRecord; onShare?: () => void }) {
  const backend = useHoldBackend();
  const remaining = hold.authorized - hold.captured;
  const [captureAmt, setCaptureAmt] = useState(formatUsdc(remaining).replace(/,/g, ""));
  const [releaseRest, setReleaseRest] = useState(true);
  const { busy, error, run } = useAction();

  return (
    <li className="hold" data-testid="merchant-hold">
      <div className="hold-main">
        <div>
          <p className="hold-ref">{hold.reference || "No reference"}</p>
          <p className="muted small">
            Until {formatDate(hold.expiresAt)}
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
        <form
          className="hold-actions"
          onSubmit={(e) => {
            e.preventDefault();
            run(() =>
              requireBackend(backend).capture(
                { holdId: hold.id, amount: parseUsdc(captureAmt), final: releaseRest },
                merchantSigner,
              ),
            );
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
          <button className="btn btn-primary" type="submit" disabled={busy}>
            Capture
          </button>
          <button
            className="btn btn-ghost"
            type="button"
            disabled={busy}
            onClick={() => run(() => requireBackend(backend).release(hold.id, merchantSigner))}
          >
            Release all
          </button>
        </form>
      )}
      <ActionError message={error} />
    </li>
  );
}
