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
import { ActionError, Address, MockBadge, TxLink } from "@/components/ui";
import { formatUsdc, parseUsdc } from "@/lib/arrha";
import { errorText } from "@/lib/arrha/action";
import { type PaymentState, followPayment } from "@/lib/arrha/chain/payment";
import {
  type SentSettlement,
  addSettlement,
  fetchFystackWallet,
  fetchSettlementStatus,
  loadSettlements,
  markReceived,
  mockTxHash,
  saveSettlements,
  sendSettlement,
  setChainState,
  toFollowUp,
  unresolvedSettlement,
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
      return "The network no longer shows whether the payment landed; check the transaction link.";
  }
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
  const [sent, setSent] = useState<SentSettlement[]>([]);

  useEffect(() => {
    let live = true;
    // The list is read with the wallet, after mount: localStorage is not there on the server.
    fetchFystackWallet()
      .then(
        (info) => live && setWallet({ kind: "ready", info }),
        (e: unknown) => live && setWallet({ kind: "error", message: errorText(e) }),
      )
      .finally(() => live && setSent(loadSettlements(window.localStorage)));
    return () => {
      live = false;
    };
  }, []);

  const update = useCallback((f: (l: SentSettlement[]) => SentSettlement[]) => {
    setSent((list) => {
      const next = f(list);
      saveSettlements(window.localStorage, next);
      return next;
    });
  }, []);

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

  // Payments whose outcome is not known (a slow ledger, a lost answer, a reload): follow them by
  // hash until they resolve. Each is followed once at a time.
  const following = useRef(new Set<string>());
  const unresolvedKey = sent
    .filter((s) => s.chain === "pending" && !s.mock)
    .map((s) => s.txHash)
    .join(",");
  useEffect(() => {
    if (!unresolvedKey) return;
    const run: { live: boolean } = { live: true };
    for (const s of sent.filter((x) => unresolvedKey.split(",").includes(x.txHash))) {
      if (following.current.has(s.txHash)) continue;
      following.current.add(s.txHash);
      void (async () => {
        const m = await loadTestnetMerchant();
        let state: PaymentState = "pending";
        while (run.live && state === "pending") {
          state = await followPayment(
            () => (run.live ? m.lookupUsdc(s.txHash) : Promise.reject(new Error("closed"))),
            s,
          );
        }
        following.current.delete(s.txHash);
        if (state !== "pending") {
          update((l) => setChainState(l, s.txHash, state));
          refreshChain();
        }
      })().catch(() => following.current.delete(s.txHash));
    }
    return () => {
      run.live = false;
    };
    // `sent` is read only for the hashes in `unresolvedKey`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unresolvedKey, update, refreshChain]);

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
          (st) => st.received && update((l) => markReceived(l, h, st)),
          () => undefined,
        );
      }
    };
    tick();
    const t = window.setInterval(tick, POLL_MS);
    return () => window.clearInterval(t);
  }, [pendingKey, update]);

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
    try {
      if (isMock) {
        await new Promise((r) => setTimeout(r, 400));
        update((l) =>
          addSettlement(l, {
            txHash: mockTxHash(),
            amount: a.toString(),
            to: info.address,
            sentAt: new Date().toISOString(),
            mock: true,
            chain: "confirmed",
            submittedLedger: 0,
            maxLedger: 0,
            received: null,
          }),
        );
        setAmount("");
        return;
      }
      const m = await loadTestnetMerchant();
      const step: { prepared: boolean } = { prepared: false };
      try {
        const out = await sendSettlement(
          sent,
          { amount: a, to: info.address },
          {
            prepare: async () => {
              const p = await m.prepareUsdc(info.address, a, info.memo);
              step.prepared = true;
              return p;
            },
            submit: (xdr) => m.submitUsdc(xdr),
            follow: (p) => {
              following.current.add(p.hash);
              return followPayment(() => m.lookupUsdc(p.hash), p).finally(() =>
                following.current.delete(p.hash),
              );
            },
            record: update,
            now: () => new Date(),
          },
        );
        if (out.kind === "rejected") {
          setFailure("The network refused the payment. Nothing was sent.");
        } else {
          setFailure(outcomeText(out.state, out.answerLost));
          if (out.state === "confirmed") setAmount("");
        }
      } catch (e) {
        // Before it was signed nothing left the desk; after that it is in the list as pending.
        setFailure(
          step.prepared ? `Status unknown: ${errorText(e)}` : `${errorText(e)} Nothing was sent.`,
        );
      }
      refreshChain();
    } finally {
      setBusy(false);
    }
  };

  const open = unresolvedSettlement(sent);
  const blocked =
    !info || mismatch || open !== null || (!isMock && (!onChain || trustline !== true));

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
          {open && (
            <p className={styles.waitLine} data-testid="fystack-unresolved">
              Waiting for the network on the last payment; sending again is off until it resolves.
            </p>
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
                <span className={styles.meta}>Could not confirm; check the transaction</span>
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
