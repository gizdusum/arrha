"use client";

/**
 * "Settlement wallet (Fystack)": moves captured USDC from the desk's account to the merchant's
 * Fystack custody wallet, then shows when Fystack's signed deposit webhook reports it.
 *
 * The hold policy pays every capture to the hold's merchant signer (`to == hold.merchant`), so a
 * capture cannot go to Fystack directly. This is a second, ordinary USDC payment signed by the
 * desk key from the desk's own balance; guest funds are never touched (docs/fystack.md).
 * Shown only with NEXT_PUBLIC_ARRHA_FYSTACK=on.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { beginArriWork } from "@/components/arri/arri-work";
import { ActionError, Address, MockBadge, TxLink } from "@/components/ui";
import { formatUsdc, parseUsdc } from "@/lib/arrha";
import { errorText } from "@/lib/arrha/action";
import { type PaymentState, recheckPayment } from "@/lib/arrha/chain/payment";
import {
  Followers,
  type LockLike,
  SETTLEMENTS_KEY,
  type SentSettlement,
  SettlementBlocked,
  StorageCorrupt,
  StorageUnavailable,
  LockBusy,
  crossTabLock,
  fetchFystackWallet,
  fetchSettlementStatus,
  markReceived,
  mockLookup,
  mockTxHash,
  readSettlements,
  sendSettlement,
  acknowledgeUnknown,
  keepUnreadable,
  setAsideUnreadable,
  setChainState,
  toFollowUp,
  unresolvedSettlement,
  updateSettlements,
} from "@/lib/fystack/settlements";
import type { FystackWalletInfo } from "@/lib/fystack/types";
import type { MerchantState } from "@/lib/merchant/use-merchant";
import styles from "./desk.module.css";
import own from "./fystack-settlement.module.css";

const POLL_MS = 5_000;

type WalletState =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "ready"; info: FystackWalletInfo };

const loadTestnetMerchant = () =>
  import("@/lib/merchant/testnet-merchant").then((m) => m.testnetMerchant());

/** What the desk says after following a payment it just sent. */
function outcomeText(state: PaymentState, answerLost: boolean): string | null {
  switch (state) {
    case "confirmed":
      return null;
    case "failed":
      return "The payment failed on chain; no USDC moved.";
    case "expired":
      return "The payment was not included in time; no USDC moved. You can send again.";
    case "pending":
      return `Status unknown${answerLost ? " (the network's answer was lost)" : ""}: the payment may still land. The desk keeps checking it; sending again is off until it resolves.`;
    case "unknown":
      return "The network no longer shows whether the payment landed. It may have; sending again is off until it is checked.";
  }
}

type StorageHealth =
  | { kind: "ok"; list: SentSettlement[] }
  | { kind: "unavailable" }
  | { kind: "corrupt"; raw: string };

/** What is stored now, and whether it can be trusted for sending. Never throws. */
function storageHealth(store: Storage): StorageHealth {
  try {
    return { kind: "ok", list: readSettlements(store) };
  } catch (e) {
    if (e instanceof StorageCorrupt) {
      try {
        keepUnreadable(store, e.raw);
      } catch {
        // Could not copy it aside: it stays where it is, untouched, and sending stays off.
      }
      return { kind: "corrupt", raw: e.raw };
    }
    return { kind: "unavailable" };
  }
}

/** The lock shared by this desk's tabs for anything that decides whether a payment may go. */
function sendLock() {
  const locks = (navigator as Navigator & { locks?: LockLike }).locks;
  return crossTabLock("arrha.fystack-send", window.localStorage, locks);
}

export function FystackSettlement({
  merchant,
  isMock,
}: {
  merchant: MerchantState;
  isMock: boolean;
}) {
  const [wallet, setWallet] = useState<WalletState>({ kind: "loading" });
  const [trustline, setTrustline] = useState<boolean | null>(null);
  const [balance, setBalance] = useState<bigint | null>(null);
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  /** The txHash whose double-pay risk the merchant ticked: a different open payment is unticked. */
  const [riskFor, setRiskFor] = useState<string | null>(null);
  const [setAsideRisk, setSetAsideRisk] = useState(false);
  const [sent, setSent] = useState<SentSettlement[]>([]);
  /** null until read. Sending is off unless "ok": storage throws, or the stored list is unreadable. */
  const [storage, setStorage] = useState<StorageHealth | null>(null);

  /** Reads the shared list and how healthy it is; never throws. */
  const reload = useCallback(() => {
    const h = storageHealth(window.localStorage);
    setStorage(h);
    setSent(h.kind === "ok" ? h.list : []);
  }, []);

  /** Read, change, write the shared list (all tabs); throws (and writes nothing) if it cannot. */
  const record = useCallback(
    (f: (l: SentSettlement[]) => SentSettlement[]) => {
      try {
        setSent(updateSettlements(window.localStorage, f));
      } catch (e) {
        reload();
        throw e;
      }
    },
    [reload],
  );

  useEffect(() => {
    let live = true;
    // The list is read with the wallet, after mount: localStorage is not there on the server.
    fetchFystackWallet()
      .then(
        (info) => live && setWallet({ kind: "ready", info }),
        (e: unknown) => live && setWallet({ kind: "error", message: errorText(e) }),
      )
      .finally(() => {
        if (live) reload();
      });
    // Another tab of this desk sent or resolved a payment.
    const onStorage = (e: StorageEvent) => {
      if (e.key === SETTLEMENTS_KEY || e.key === null) reload();
    };
    window.addEventListener("storage", onStorage);
    return () => {
      live = false;
      window.removeEventListener("storage", onStorage);
    };
  }, [reload]);

  const info = wallet.kind === "ready" ? wallet.info : null;
  // The offline demo sends only to the mock wallet; the testnet desk only to a sandbox one.
  const mismatch = info !== null && (info.mode === "mock") !== isMock;
  const onChain = !isMock && merchant.kind === "testnet" && merchant.ready === true;

  const refreshChain = useCallback(() => {
    if (!info || !onChain || mismatch) return;
    void loadTestnetMerchant().then(
      async (m) => {
        const [ok, bal] = await Promise.all([m.canReceiveUsdc(info.address), m.usdcBalance()]);
        setTrustline(ok);
        setBalance(bal);
      },
      () => undefined,
    );
  }, [info, onChain, mismatch]);
  useEffect(refreshChain, [refreshChain]);
  const refreshRef = useRef(refreshChain);
  useEffect(() => {
    refreshRef.current = refreshChain;
  }, [refreshChain]);

  // Payments whose outcome is not known (a slow ledger, a lost answer, a reload, another tab):
  // followed by hash until they resolve, by one long-lived follower set per panel.
  const followersRef = useRef<Followers | null>(null);
  const followers = useCallback((): Followers => {
    followersRef.current ??= new Followers(
      async (s) =>
        s.mock ? mockLookup(s, new Date()) : (await loadTestnetMerchant()).lookupUsdc(s.txHash),
      (hash, state) => {
        try {
          record((l) => setChainState(l, hash, state));
        } catch {
          // Storage failed: the next reload follows it again.
        }
        refreshRef.current();
      },
    );
    return followersRef.current;
  }, [record]);
  useEffect(() => {
    followers().sync(sent);
  }, [sent, followers]);
  useEffect(() => () => followersRef.current?.stop(), []);

  // Ask the server whether Fystack reported each recent settlement.
  const pendingKey = toFollowUp(sent, new Date())
    .map((s) => s.txHash)
    .join(",");
  useEffect(() => {
    if (!pendingKey) return;
    const hashes = pendingKey.split(",");
    const tick = () => {
      for (const h of hashes) {
        fetchSettlementStatus(h).then(
          (st) => {
            if (!st.received) return;
            try {
              record((l) => markReceived(l, h, st));
            } catch {
              // Shown again on the next tick.
            }
          },
          () => undefined,
        );
      }
    };
    tick();
    const t = window.setInterval(tick, POLL_MS);
    return () => window.clearInterval(t);
  }, [pendingKey, record]);

  const send = async () => {
    if (!info) return;
    setFailure(null);
    let a: bigint;
    try {
      a = parseUsdc(amount);
      if (a <= 0n) throw new Error("Enter an amount above 0");
    } catch (e) {
      setFailure(errorText(e));
      return;
    }
    if (balance !== null && a > balance) {
      setFailure(`The desk holds ${formatUsdc(balance)} USDC; enter that or less.`);
      return;
    }
    setBusy(true);
    const arri = beginArriWork("settle", { say: true });
    const step: { submitted: boolean } = { submitted: false };
    try {
      const m = isMock ? null : await loadTestnetMerchant();
      const out = await sendSettlement(
        { amount: a, to: info.address, ...(m ? { from: m.address } : {}) },
        {
          load: () => readSettlements(window.localStorage),
          lock: sendLock(),
          prepare: async () =>
            m
              ? m.prepareUsdc(info.address, a, info.memo)
              : { hash: mockTxHash(), xdr: "", submittedLedger: 0, maxLedger: 0 },
          submit: (xdr) => {
            step.submitted = true;
            return m ? m.submitUsdc(xdr) : Promise.resolve("accepted");
          },
          follow: (p) =>
            followers().follow({
              txHash: p.hash,
              amount: a.toString(),
              to: info.address,
              ...(m ? { from: m.address } : {}),
              sentAt: new Date().toISOString(),
              mock: isMock,
              chain: "pending",
              submittedLedger: p.submittedLedger,
              maxLedger: p.maxLedger,
              received: null,
            }),
          record,
          now: () => new Date(),
          mock: isMock,
        },
      );
      if (out.kind === "rejected") {
        setFailure("The network refused the payment. Nothing was sent.");
      } else {
        setFailure(outcomeText(out.state, out.answerLost));
        if (out.state === "confirmed") {
          arri.done();
          setAmount("");
        }
      }
    } catch (e) {
      if (e instanceof SettlementBlocked) {
        setFailure(
          e.state === "unknown"
            ? "An earlier payment from this desk may have landed (its outcome is unknown). Check it below before sending again. Nothing was sent."
            : "Another payment from this desk is still unconfirmed (maybe from another tab). Wait for it to resolve before sending again.",
        );
      } else if (e instanceof LockBusy) {
        setFailure(`${e.message} Nothing was sent.`);
      } else if (e instanceof StorageUnavailable || e instanceof StorageCorrupt) {
        reload();
        setFailure(
          step.submitted ? `Status unknown: ${e.message}` : `${e.message} Nothing was sent.`,
        );
      } else {
        // Before it was sent nothing left the desk; after that it is in the list as pending.
        setFailure(
          step.submitted ? `Status unknown: ${errorText(e)}` : `${errorText(e)} Nothing was sent.`,
        );
      }
    } finally {
      arri.stop(); // anything but a confirmed payment: Arri leaves, the page says what happened
      setBusy(false);
      refreshChain();
    }
  };

  const open = unresolvedSettlement(sent);

  // An "unknown" payment: look again, and resolve it only on proof from the chain.
  const recheck = async (s: SentSettlement) => {
    setChecking(true);
    setFailure(null);
    setRiskFor(null); // whatever the answer, the merchant decides again from it
    try {
      let next: PaymentState;
      if (s.mock) {
        next = recheckPayment(mockLookup(s, new Date()), s, null);
      } else {
        const m = await loadTestnetMerchant();
        const [l, seq] = await Promise.all([m.lookupUsdc(s.txHash), m.sequence()]);
        // The sequence proves "can no longer land" only for this desk's own account: a payment
        // sent from another tab's demo desk (or an older record) is checked by hash alone.
        next = recheckPayment(l, s, s.from === m.address ? seq : null);
      }
      // Under the send lock: never interleaves with another tab's "check pending, send".
      await sendLock()(() => {
        record((l) => setChainState(l, s.txHash, next));
        return Promise.resolve();
      });
      if (next === "unknown") {
        setFailure(
          "Still no proof either way. Check the transaction link; if it did not land, you can allow a new payment below.",
        );
      }
    } catch (e) {
      setFailure(`Could not check the payment: ${errorText(e)}`);
    } finally {
      setChecking(false);
    }
  };

  // The merchant's deliberate way out, after checking the transaction themselves.
  const allowAgain = async (s: SentSettlement) => {
    try {
      await sendLock()(() => {
        record((l) => acknowledgeUnknown(l, s.txHash));
        return Promise.resolve();
      });
      setFailure(null);
    } catch (e) {
      setFailure(errorText(e));
    } finally {
      setRiskFor(null);
    }
  };

  // An unreadable list: the merchant's deliberate way past it, kept aside first, never lost.
  const setAside = async (raw: string) => {
    try {
      const key = await sendLock()(() =>
        Promise.resolve(setAsideUnreadable(window.localStorage, raw)),
      );
      setFailure(`The unreadable record is kept under "${key}". A new list was started.`);
    } catch (e) {
      setFailure(errorText(e));
    } finally {
      setSetAsideRisk(false);
      reload();
    }
  };
  const blocked =
    !info ||
    mismatch ||
    open !== null ||
    storage?.kind !== "ok" ||
    (!isMock && (!onChain || trustline !== true));

  return (
    <section className={styles.panel} aria-labelledby="fystack-title" data-testid="fystack-panel">
      <header className={styles.panelHead}>
        <h2 id="fystack-title">Settlement wallet (Fystack)</h2>
        {(isMock || info?.mode === "mock") && <MockBadge title="Mock: no Fystack account" />}
      </header>

      {wallet.kind === "loading" && <p className={styles.formNote}>Reading the Fystack wallet…</p>}
      {wallet.kind === "error" && (
        <p className={styles.badLine}>Fystack wallet unavailable: {wallet.message}</p>
      )}
      {info && (
        <div className={own.body}>
          <p className={styles.formNote}>
            Captures land in this desk&rsquo;s account. Send them on to the merchant&rsquo;s Fystack
            custody wallet{info.mode === "sandbox" ? " (Fystack sandbox, Stellar testnet)" : ""}.
            The desk key signs a plain USDC payment from the desk&rsquo;s own balance; guest funds
            are never touched.
          </p>
          <p className={own.addr} data-testid="fystack-address">
            Fystack deposit address <Address value={info.address} label="Fystack address" />
          </p>
          {info.memo && <p className={styles.meta}>Memo {info.memo}</p>}
          {mismatch && (
            <p className={styles.badLine}>
              {isMock
                ? "The offline demo cannot send to a real Fystack wallet."
                : "This server runs Fystack in mock mode; sending from testnet is off."}
            </p>
          )}
          {onChain && trustline === false && (
            <p className={styles.badLine}>
              The Fystack wallet has no USDC trustline yet. Opt in to USDC for it in the Fystack
              sandbox, then reload.
            </p>
          )}
          {onChain && trustline === true && (
            <p className={styles.okLine}>The Fystack wallet accepts USDC.</p>
          )}
          {balance !== null && (
            <p className={styles.meta}>Desk balance {formatUsdc(balance)} USDC</p>
          )}

          <form
            className={own.form}
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              void send();
            }}
          >
            <div className={styles.amountField}>
              <label htmlFor="fystack-amount" className={styles.fieldLabel}>
                Amount to settle (USDC)
              </label>
              <input
                id="fystack-amount"
                inputMode="decimal"
                autoComplete="off"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className={styles.money}
              />
            </div>
            <button className="btn btn-primary" type="submit" disabled={blocked || busy}>
              {busy ? "Sending…" : "Send to Fystack wallet"}
            </button>
          </form>
          {storage?.kind === "unavailable" && (
            <p className={styles.badLine} data-testid="fystack-storage">
              {new StorageUnavailable().message}
            </p>
          )}
          {storage?.kind === "corrupt" && (
            <div className={own.unknown} data-testid="fystack-corrupt">
              <p className={styles.badLine} data-testid="fystack-storage">
                {new StorageCorrupt(storage.raw).message}
              </p>
              <label className={own.risk}>
                <input
                  type="checkbox"
                  checked={setAsideRisk}
                  onChange={(e) => setSetAsideRisk(e.target.checked)}
                />
                I checked this desk&rsquo;s recent payments to the Fystack wallet. If one is still
                unconfirmed, a new payment may pay twice.
              </label>
              <button
                type="button"
                className="btn"
                disabled={!setAsideRisk}
                onClick={() => void setAside(storage.raw)}
              >
                Keep it aside and start a new list
              </button>
            </div>
          )}
          {open?.chain === "pending" && (
            <p className={styles.waitLine} data-testid="fystack-unresolved">
              Waiting for the network on the last payment; sending again is off until it resolves.
            </p>
          )}
          {open?.chain === "unknown" && (
            <div className={own.unknown} data-testid="fystack-unknown">
              <p className={styles.badLine} data-testid="fystack-unresolved">
                The payment of {formatUsdc(BigInt(open.amount))} USDC may have landed: the network
                no longer shows its outcome. Sending again is off, so it is not paid twice.
              </p>
              <p className={styles.meta}>
                {open.mock ? (
                  <code className={own.mockHash}>mock tx {open.txHash.slice(0, 8)}</code>
                ) : (
                  <TxLink hash={open.txHash} />
                )}
              </p>
              <button
                type="button"
                className="btn"
                disabled={checking}
                onClick={() => void recheck(open)}
              >
                {checking ? "Checking…" : "Check again"}
              </button>
              <label className={own.risk}>
                <input
                  type="checkbox"
                  checked={riskFor === open.txHash}
                  onChange={(e) => setRiskFor(e.target.checked ? open.txHash : null)}
                />
                I checked this transaction and it did not land. If it did, a new payment pays the
                Fystack wallet twice.
              </label>
              <button
                type="button"
                className="btn"
                disabled={riskFor !== open.txHash}
                onClick={() => void allowAgain(open)}
              >
                Allow a new payment
              </button>
            </div>
          )}
          <ActionError message={failure} />
        </div>
      )}

      {sent.length > 0 && (
        <ul className={own.list} aria-label="Settlements to Fystack">
          {sent.map((s) => (
            <li key={s.txHash} className={own.item} data-testid="fystack-settlement">
              <span className={styles.outcome}>{formatUsdc(BigInt(s.amount))} USDC</span>
              {s.mock ? (
                <code className={own.mockHash} data-testid="fystack-mock-tx" data-tx={s.txHash}>
                  mock tx {s.txHash.slice(0, 8)}
                </code>
              ) : (
                <TxLink hash={s.txHash} pending={s.chain === "pending"} />
              )}
              {s.chain === "pending" ? (
                <span className={styles.waitLine}>Status unknown; checking the network</span>
              ) : s.chain === "failed" || s.chain === "expired" ? (
                <span className={styles.badLine}>Not sent: no USDC moved</span>
              ) : s.chain === "unknown" ? (
                <span className={styles.meta}>
                  {s.acknowledged
                    ? "Outcome unknown; you allowed a new payment"
                    : "Outcome unknown; it may have landed"}
                </span>
              ) : s.received ? (
                <span className={styles.okLine} data-testid="fystack-received">
                  Received in Fystack wallet
                </span>
              ) : toFollowUp([s], new Date()).length > 0 ? (
                <span className={styles.waitLine}>Sent; waiting for Fystack to confirm</span>
              ) : (
                <span className={styles.meta}>Sent; Fystack has not confirmed it</span>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
