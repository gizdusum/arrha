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
import {
  HOLD_TOKEN,
  formatUsdc,
  parseUsdc,
  type HoldRecord,
  type MerchantSigner,
} from "@/lib/arrha";
import { useHoldBackend, useHolds } from "@/lib/arrha/react";
import { type MerchantState, useMerchant } from "@/lib/merchant/use-merchant";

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
  const holds = useHolds(merchant.address && ready ? { merchant: merchant.address } : null);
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

      {merchant.kind === "testnet" && <MerchantSetup merchant={merchant} />}

      <div className="split">
        {ready && merchant.address && signer ? (
          <NewHoldForm merchant={merchant.address} onCreated={setShared} />
        ) : (
          <Card title="Request a hold">
            <p className="muted">Set up the merchant account first.</p>
          </Card>
        )}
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
              <HoldRow key={h.id} hold={h} signer={signer} onShare={() => setShared(h)} />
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

const QR_SIZE = 360;
const noSubscribe = () => () => undefined;

function ShareCard({ hold, onDone }: { hold: HoldRecord; onDone: () => void }) {
  const backend = useHoldBackend();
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
    </Card>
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
        <form
          className="hold-actions"
          onSubmit={(e) => {
            e.preventDefault();
            run(() =>
              requireBackend(backend).capture(
                { holdId: hold.id, amount: parseUsdc(captureAmt), final: releaseRest },
                requireSigner(),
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
          <button className="btn btn-primary" type="submit" disabled={busy || !canCapture}>
            Capture
          </button>
          <button
            className="btn btn-ghost"
            type="button"
            disabled={busy}
            onClick={() => run(() => requireBackend(backend).release(hold.id, requireSigner()))}
          >
            Release all
          </button>
        </form>
      )}
      <ActionError message={error} />
    </li>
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
