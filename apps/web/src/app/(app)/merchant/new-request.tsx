"use client";

import { useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { beginArriWork } from "@/components/arri/arri-work";
import { ActionError, formatEnds } from "@/components/ui";
import { requireBackend } from "@/components/use-action";
import { HOLD_TOKEN, parseTyped, type HoldRecord } from "@/lib/arrha";
import { errorText } from "@/lib/arrha/action";
import { config } from "@/lib/arrha/config";
import { useHoldBackend } from "@/lib/arrha/react";
import { useT } from "@/lib/i18n/client";
import { msg, type T } from "@/lib/i18n/translate";
import styles from "./desk.module.css";
import { defaultRequestAmount } from "./request-defaults";
import { DEFAULT_EXPIRY, EXPIRY_OPTIONS, type ExpiryId, expiresAtFor } from "./request-expiry";

const subscribeMinute = (tick: () => void) => {
  const t = window.setInterval(tick, 15_000);
  return () => window.clearInterval(t);
};
/** The current minute, as a stable number between ticks. */
const minuteNow = () => Math.floor(Date.now() / 60_000) * 60_000;

/**
 * The current time to the minute, for the "Ends today at" preview. null on the server and in
 * the first client render, so the server's clock and zone never show (no hydration mismatch).
 */
function useMinute(): Date | null {
  const at = useSyncExternalStore(subscribeMinute, minuteNow, () => null);
  return at === null ? null : new Date(at);
}

/**
 * The request form. Nothing is held until the guest approves; nothing here touches the chain.
 * How long to hold is a row of radio buttons read from the form at submit (request-expiry.ts
 * says why: an iPhone picker once sent "1 night" for "1 hour").
 */
export function NewRequest({
  merchant,
  onCreated,
  hidden,
}: {
  merchant: string;
  onCreated: (h: HoldRecord) => void;
  hidden: boolean;
}) {
  const t = useT();
  const backend = useHoldBackend();
  const [merchantName, setMerchantName] = useState(() => t("Hotel Galata, front desk"));
  const [reference, setReference] = useState(() => t("Room 204"));
  const [amount, setAmount] = useState(() => defaultRequestAmount(config.backend));
  const [amountError, setAmountError] = useState<string | null>(null);
  // For the preview line only: the request itself reads the checked button at submit.
  const [shown, setShown] = useState<ExpiryId>(DEFAULT_EXPIRY);
  const [busy, setBusy] = useState(false);
  // A sentence, said when it is shown: switching the language changes it too.
  const [failure, setFailure] = useState<{ say: (t: T) => string } | null>(null);
  const amountRef = useRef<HTMLInputElement>(null);
  const referenceRef = useRef<HTMLInputElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  // On a slow connection the desk can type before React takes over. React would put its own
  // starting values back ("40" silently became 200), so what was typed is adopted first.
  useLayoutEffect(() => {
    if (amountRef.current) setAmount(amountRef.current.value);
    if (referenceRef.current) setReference(referenceRef.current.value);
    if (nameRef.current) setMerchantName(nameRef.current.value);
  }, []);
  const now = useMinute();
  const preview = now ? formatEnds(expiresAtFor(shown, now), { now, t }) : "\u00a0";

  const checkAmount = (value: string): bigint | null => {
    try {
      const a = parseTyped(value, t.locale);
      if (a <= 0n) throw new Error(msg("Enter an amount above 0"));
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
        <h2 id="new-title">{t("New hold request")}</h2>
      </header>
      <form
        className={`form ${styles.requestForm}`}
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          const a = checkAmount(amount);
          if (a === null) {
            amountRef.current?.focus();
            return;
          }
          let expiresAt: Date;
          try {
            // The checked button, as the form holds it now: what the desk sees is what is sent.
            expiresAt = expiresAtFor(new FormData(e.currentTarget).get("expiry"), new Date());
          } catch (err) {
            setFailure({ say: (t) => t.message(errorText(err)) });
            return;
          }
          setBusy(true);
          setFailure(null);
          const arri = beginArriWork("request");
          requireBackend(backend)
            .createHoldRequest({
              merchant,
              token: HOLD_TOKEN,
              merchantName: merchantName.trim() || t("Merchant"),
              reference: reference.trim(),
              amount: a,
              expiresAt,
            })
            .then(
              (h) => {
                arri.done();
                setReference(""); // the next guest gets their own reference (M-06)
                onCreated(h);
              },
              (err: unknown) => {
                arri.fail();
                setFailure({
                  say: (t) => `${t.message(errorText(err))} ${t("Nothing was sent to the guest.")}`,
                });
              },
            )
            .finally(() => setBusy(false));
        }}
      >
        <div className={styles.amountField}>
          <label htmlFor="request-amount" className={styles.fieldLabel}>
            {t("Amount ($, test USDC)")}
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
            aria-describedby={amountError ? "amount-error" : "amount-help"}
            className={`${styles.money} ${styles.moneyBig}`}
          />
          {amountError ? (
            <span id="amount-error" className={styles.fieldError}>
              {t.message(amountError)}
            </span>
          ) : (
            <span id="amount-help" className={styles.fieldHelp}>
              {t("The most you may charge at checkout.")}
            </span>
          )}
        </div>

        <fieldset className={styles.choices} aria-describedby="expiry-ends">
          <legend className={styles.fieldLabel}>{t("Hold for")}</legend>
          <div className={styles.choiceRow}>
            {EXPIRY_OPTIONS.map((o) => (
              <label key={o.id} className={styles.choice}>
                <input
                  type="radio"
                  name="expiry"
                  value={o.id}
                  defaultChecked={o.id === DEFAULT_EXPIRY}
                  onChange={() => setShown(o.id)}
                />
                <span>{t(o.label)}</span>
              </label>
            ))}
          </div>
          <p id="expiry-ends" className={styles.endsPreview} data-testid="request-ends">
            {preview}
          </p>
        </fieldset>

        <label>
          {t("Reference")}
          <input
            ref={referenceRef}
            value={reference}
            onChange={(e) => setReference(e.target.value)}
            maxLength={40}
            placeholder={t("Room or booking number")}
            autoComplete="off"
          />
        </label>

        <details className={styles.moreFields}>
          <summary>{t("Name shown to the guest")}</summary>
          <label>
            {t("Shown to the guest as")}
            <input
              ref={nameRef}
              value={merchantName}
              onChange={(e) => setMerchantName(e.target.value)}
              maxLength={60}
              autoComplete="organization"
            />
          </label>
        </details>

        <ActionError message={failure?.say(t) ?? null} />
        <button className="btn btn-primary btn-block" type="submit" disabled={!backend || busy}>
          {busy ? t("Creating…") : t("Create hold request")}
        </button>
        <p className={styles.formNote}>
          {t("Nothing is held until the guest approves with Face ID, fingerprint or screen lock.")}
        </p>
      </form>
    </section>
  );
}
