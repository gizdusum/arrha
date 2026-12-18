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
import { useCallback, useEffect, useState } from "react";
import { ActionError, Address, MockBadge, TxLink } from "@/components/ui";
import { formatUsdc, parseUsdc } from "@/lib/arrha";
import { errorText } from "@/lib/arrha/action";
import {
  type SentSettlement,
  addSettlement,
  fetchFystackWallet,
  fetchSettlementStatus,
  loadSettlements,
  markReceived,
  mockTxHash,
  saveSettlements,
  toFollowUp,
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
      let txHash: string;
      if (isMock) {
        await new Promise((r) => setTimeout(r, 400));
        txHash = mockTxHash();
      } else {
        const m = await loadTestnetMerchant();
        txHash = await m.sendUsdc(info.address, a, info.memo);
      }
      update((l) =>
        addSettlement(l, {
          txHash,
          amount: a.toString(),
          to: info.address,
          sentAt: new Date().toISOString(),
          mock: isMock,
          received: null,
        }),
      );
      setAmount("");
      refreshChain();
    } catch (e) {
      setFailure(`${errorText(e)} Nothing was sent.`);
    } finally {
      setBusy(false);
    }
  };

  const blocked = !info || mismatch || (!isMock && (!onChain || trustline !== true));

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
                <TxLink hash={s.txHash} />
              )}
              {s.received ? (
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
