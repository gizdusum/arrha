"use client";

import { useRef, useState } from "react";
import { ActionError } from "@/components/ui";
import { requireBackend } from "@/components/use-action";
import { HOLD_TOKEN, parseUsdc, type HoldRecord } from "@/lib/arrha";
import { errorText } from "@/lib/arrha/action";
import { config } from "@/lib/arrha/config";
import { useHoldBackend } from "@/lib/arrha/react";
import styles from "./desk.module.css";
import { defaultRequestAmount } from "./request-defaults";

const HOUR = 3600_000;
const NIGHT = 24 * HOUR;
const DEFAULT_EXPIRY_MS = 3 * NIGHT;
const EXPIRY_OPTIONS = [
  { label: "1 hour (demo)", ms: HOUR },
  { label: "1 night", ms: NIGHT },
  { label: "3 nights", ms: DEFAULT_EXPIRY_MS },
  { label: "7 nights", ms: 7 * NIGHT },
];

/** The request form. Nothing is held until the guest approves; nothing here touches the chain. */
export function NewRequest({
  merchant,
  onCreated,
  hidden,
}: {
  merchant: string;
  onCreated: (h: HoldRecord) => void;
  hidden: boolean;
}) {
  const backend = useHoldBackend();
  const [merchantName, setMerchantName] = useState("Hotel Galata, front desk");
  const [reference, setReference] = useState("Room 204");
  const [amount, setAmount] = useState(() => defaultRequestAmount(config.backend));
  const [amountError, setAmountError] = useState<string | null>(null);
  const [expiry, setExpiry] = useState(String(DEFAULT_EXPIRY_MS));
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const amountRef = useRef<HTMLInputElement>(null);

  const checkAmount = (value: string): bigint | null => {
    try {
      const a = parseUsdc(value);
      if (a <= 0n) throw new Error("Enter an amount above 0");
      setAmountError(null);
      return a;
    } catch (e) {
      setAmountError(errorText(e));
      return null;
    }
  };

  return (
    <section className={styles.panel} aria-labelledby="new-title" hidden={hidden}>
      <header className={styles.panelHead}>
        <h2 id="new-title">New hold request</h2>
      </header>
      <form
        className="form"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          const a = checkAmount(amount);
          if (a === null) {
            amountRef.current?.focus();
            return;
          }
          setBusy(true);
          setFailure(null);
          requireBackend(backend)
            .createHoldRequest({
              merchant,
              token: HOLD_TOKEN,
              merchantName: merchantName.trim() || "Merchant",
              reference: reference.trim(),
              amount: a,
              expiresAt: new Date(Date.now() + Number(expiry)),
            })
            .then(
              (h) => {
                setReference(""); // the next guest gets their own reference (M-06)
                onCreated(h);
              },
              (err: unknown) => {
                setFailure(`${errorText(err)} Nothing was sent to the guest.`);
              },
            )
            .finally(() => setBusy(false));
        }}
      >
        <label>
          Shown to the guest as
          <input
            value={merchantName}
            onChange={(e) => setMerchantName(e.target.value)}
            maxLength={60}
            autoComplete="organization"
          />
        </label>
        <label>
          Reference
          <input
            value={reference}
            onChange={(e) => setReference(e.target.value)}
            maxLength={40}
            placeholder="Room or booking number"
            autoComplete="off"
          />
        </label>
        <div className="row">
          <div className={styles.amountField}>
            <label htmlFor="request-amount" className={styles.fieldLabel}>
              Amount (USDC)
            </label>
            <input
              ref={amountRef}
              id="request-amount"
              name="amount"
              inputMode="decimal"
              autoComplete="off"
              value={amount}
              onChange={(e) => {
                setAmount(e.target.value);
                if (amountError) checkAmount(e.target.value);
              }}
              aria-invalid={amountError ? true : undefined}
              aria-describedby={amountError ? "amount-error" : undefined}
              className={styles.money}
            />
            {amountError && (
              <span id="amount-error" className={styles.fieldError}>
                {amountError}
              </span>
            )}
          </div>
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
        <ActionError message={failure} />
        <button className="btn btn-primary" type="submit" disabled={!backend || busy}>
          {busy ? "Creating…" : "Create hold request"}
        </button>
        <p className={styles.formNote}>
          Nothing is held until the guest approves with their passkey.
        </p>
      </form>
    </section>
  );
}
