"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  ActionError,
  Address,
  Card,
  HoldBar,
  MockBadge,
  MockBanner,
  Receipt,
  StatusPill,
  errorText,
  type ChainSigner,
  type ReceiptProps,
} from "@/components/ui";
import { requireBackend } from "@/components/use-action";
import { HOLD_TOKEN, MAX_HOLDS_PER_ACCOUNT, formatUsdc, type HoldRecord } from "@/lib/arrha";
import { useHoldBackend, useHolds, usePayerSnapshot, useTransfers } from "@/lib/arrha/react";
import { config } from "@/lib/arrha/config";
import { useWallet, type WalletSession } from "@/lib/passkey/use-wallet";
import { RequestTerms, SheetActions } from "./approval-sheet";
import { CLOSED, ClosedHolds } from "./closed-holds";
import { SendPanel } from "./send-panel";
import { useChainAction } from "./use-chain-action";
import { Freshness } from "./freshness";
import { WalletHistory } from "./wallet-history";
import { cannotCreateText, when } from "./wallet-copy";

/**
 * Opens the request a shared link points to (`?hold=` on the mock, `?req=` on testnet), so it
 * can be shown first, before sign-in too (audit W-01).
 */
function useSharedRequest(): { hold: HoldRecord | null; error: string | null } {
  const backend = useHoldBackend();
  const params = useSearchParams();
  const query = params.toString();
  const [state, setState] = useState<{ hold: HoldRecord | null; error: string | null }>({
    hold: null,
    error: null,
  });
  useEffect(() => {
    if (!backend || query === "") return;
    let live = true;
    backend.openSharedRequest(new URLSearchParams(query)).then(
      (h) => {
        if (live) {
          setState(
            h
              ? { hold: h, error: null }
              : {
                  hold: null,
                  error:
                    "This hold request link is not valid. Ask the merchant for a new link or QR code.",
                },
          );
        }
      },
      (e: unknown) => {
        if (live) setState({ hold: null, error: errorText(e) });
      },
    );
    return () => {
      live = false;
    };
  }, [backend, query]);
  return state;
}

export function GuestWallet() {
  const wallet = useWallet();
  const backend = useHoldBackend();
  const shared = useSharedRequest();

  return (
    <div className="stack narrow wallet">
      <div className="page-head">
        <div>
          <p className="page-kicker">Guest</p>
          <h1>Your wallet</h1>
        </div>
      </div>
      {backend?.isMock && <MockBanner />}
      <ActionError message={shared.error} />
      {!wallet.ready ? null : wallet.session ? (
        <SignedIn session={wallet.session} wallet={wallet} focusId={shared.hold?.id ?? null} />
      ) : (
        <SignedOut wallet={wallet} hold={shared.hold} />
      )}
    </div>
  );
}

type Wallet = ReturnType<typeof useWallet>;

const STATUS_WORDS: Record<HoldRecord["status"], string> = {
  requested: "it is waiting for you",
  declined: "you declined it",
  cancelled: "the merchant withdrew it",
  active: "you approved it and the hold is active",
  captured: "the merchant captured it",
  released: "the merchant released it",
  expired: "it expired",
};

/** A link to a request that is no longer open says so, instead of an empty page. */
function ClosedRequest({ hold }: { hold: HoldRecord }) {
  return (
    <Card title="This request is closed">
      <p className="muted">
        {hold.merchantName}&apos;s request for {formatUsdc(hold.authorized)} USDC ({hold.reference})
        is no longer open: {STATUS_WORDS[hold.status]}.
      </p>
    </Card>
  );
}

function SignedOut({ wallet, hold }: { wallet: Wallet; hold: HoldRecord | null }) {
  const backend = useHoldBackend();
  const open = hold?.status === "requested";
  return (
    <>
      {hold && open && (
        <RequestTerms hold={hold} onChain={backend?.isMock === false}>
          <p className="sheet-next">Open your wallet below to approve or decline it.</p>
        </RequestTerms>
      )}
      {hold && !open && <ClosedRequest hold={hold} />}
      <Connect wallet={wallet} afterRequest={open} />
    </>
  );
}

function Connect({ wallet, afterRequest }: { wallet: Wallet; afterRequest: boolean }) {
  const canCreate =
    config.relayerUrl !== null && config.policyId !== null && config.usdcToken !== null;
  return (
    <Card title={afterRequest ? "Your wallet" : "Open your wallet"}>
      <p className="muted">
        A smart account on Stellar testnet, unlocked with a passkey: Face ID, Touch ID or your
        device PIN. No seed phrase.
      </p>
      <div className="button-col">
        <button
          className="btn btn-primary"
          onClick={wallet.create}
          disabled={!!wallet.busy || !canCreate}
          aria-describedby={canCreate ? undefined : "no-relayer"}
        >
          {wallet.busy === "create" ? "Creating wallet…" : "Create wallet with passkey"}
        </button>
        {!canCreate && (
          <p className="hint" id="no-relayer">
            {cannotCreateText(config.backend)}
          </p>
        )}
        <button
          className="btn"
          onClick={wallet.connect}
          disabled={!!wallet.busy}
          aria-describedby="open-anywhere"
        >
          {wallet.busy === "connect" ? "Looking for your wallet…" : "I already have a wallet"}
        </button>
        <p className="fineprint" id="open-anywhere">
          Opens on any device that has your passkey, for example one synced through iCloud Keychain
          or Google Password Manager. Arrha checks on chain that the wallet is yours before opening
          it.
        </p>
        {config.backend === "mock" && (
          <button className="btn btn-ghost" onClick={wallet.startDemo} disabled={!!wallet.busy}>
            Try with a demo wallet <MockBadge title="Demo wallet: made-up address, cannot sign" />
          </button>
        )}
      </div>
      <ActionError message={wallet.error} />
    </Card>
  );
}

function SignedIn({
  session,
  wallet,
  focusId,
}: {
  session: WalletSession;
  wallet: Wallet;
  focusId: string | null;
}) {
  const backend = useHoldBackend();
  const mock = backend?.isMock ?? false;
  const chainSigner: ChainSigner = session.mode === "passkey" && !mock ? "passkey" : "mock";
  // One read for holds and balances, so the bar and the lists always agree (C-06).
  const snapshot = usePayerSnapshot(session.address, HOLD_TOKEN);
  const balances = snapshot.value?.balances ?? null;
  const mine = snapshot.value?.holds ?? [];
  const transfers = useTransfers(session.address, HOLD_TOKEN);
  // MOCK convenience: the mock shows every open request in this browser. A
  // real backend shows only the request the guest's link points to.
  const requests = useHolds({ status: ["requested"] });
  const [picked, setPicked] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<ReceiptProps | null>(null);
  const sheetRef = useRef<HTMLDivElement>(null);

  const current =
    requests.find((h) => h.id === picked) ??
    requests.find((h) => h.id === focusId) ??
    requests[0] ??
    null;
  const others = requests.filter((h) => h.id !== current?.id);
  const active = mine.filter((h) => h.status === "active");
  const closed = mine.filter((h) => h.ruleId !== null && CLOSED.has(h.status));
  const focusedClosed =
    focusId !== null && !requests.some((h) => h.id === focusId)
      ? (mine.find((h) => h.id === focusId && h.status !== "active") ?? null)
      : null;

  return (
    <>
      {outcome && <Receipt {...outcome} onDismiss={() => setOutcome(null)} mock={mock} />}
      {current && (
        <div ref={sheetRef} tabIndex={-1} className="sheet-anchor">
          <Approval
            key={current.id}
            hold={current}
            wallet={wallet}
            chainSigner={chainSigner}
            free={balances?.available ?? null}
            held={balances?.held ?? null}
            onDone={setOutcome}
          />
        </div>
      )}
      {!current && !outcome && focusedClosed && <ClosedRequest hold={focusedClosed} />}

      <Card
        title="Account"
        aside={
          <button className="btn btn-ghost" onClick={wallet.disconnect}>
            Sign out
          </button>
        }
      >
        <div className="account">
          <Address value={session.address} />
          {session.mode === "passkey" ? (
            <span className="badge badge-net">Passkey · testnet</span>
          ) : (
            <span className="account-demo">
              <MockBadge title="Demo wallet: made-up address, cannot sign" /> Demo wallet
            </span>
          )}
        </div>
        <div className="wallet-balance" data-testid="balances">
          <p className="wallet-total">
            <span className="wallet-total-label">Total</span>
            <span className="wallet-total-value" data-testid="balance-total">
              {balances ? formatUsdc(balances.total) : "…"}
            </span>
            <span className="wallet-unit">USDC</span>
          </p>
          {balances ? (
            <HoldBar
              free={balances.available}
              held={balances.held}
              legend={balances.held > 0n ? ["free", "held"] : ["free"]}
            />
          ) : (
            <p className="muted small">Loading balances…</p>
          )}
        </div>
        <Freshness updatedAt={snapshot.updatedAt} failed={snapshot.error !== null} />
        {session.mode === "passkey" && (
          <div className="hold-actions">
            <button
              className="btn"
              onClick={wallet.drip}
              disabled={wallet.busy !== null || wallet.dripped}
            >
              {wallet.busy === "drip"
                ? "Asking the faucet…"
                : wallet.dripped
                  ? "Test USDC sent"
                  : "Get test USDC"}
            </button>
          </div>
        )}
        {wallet.notice && <p className="success">{wallet.notice}</p>}
        <ActionError message={wallet.error} />
      </Card>

      {others.length > 0 && (
        <Card title={`Also waiting for you (${String(others.length)})`}>
          <ul className="hold-list">
            {others.map((h) => (
              <li key={h.id} className="hold hold-compact">
                <div>
                  <p className="hold-ref">{h.merchantName}</p>
                  <p className="muted small">
                    {formatUsdc(h.authorized)} USDC until {when(h.expiresAt)}
                  </p>
                </div>
                <button
                  className="btn"
                  onClick={() => {
                    setPicked(h.id);
                    window.setTimeout(() => {
                      sheetRef.current?.focus();
                      sheetRef.current?.scrollIntoView({ block: "start" });
                    }, 0);
                  }}
                >
                  Review
                </button>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <section className="card" aria-labelledby="active-title">
        <header className="card-head">
          <h2 id="active-title">Active holds ({active.length})</h2>
          <span className="muted small" data-testid="hold-slots">
            {active.length + closed.length} of {MAX_HOLDS_PER_ACCOUNT} slots used
          </span>
        </header>
        {active.length === 0 ? (
          <p className="empty">
            Nothing is held right now. A merchant shares a link or QR code when they need a hold.
          </p>
        ) : (
          <ul className="hold-list">
            {active.map((h) => (
              <li key={h.id} className="hold">
                <div className="hold-main">
                  <div>
                    <p className="hold-ref">{h.merchantName}</p>
                    <p className="muted small">
                      {h.reference} · ends by {when(h.expiresAt)}
                    </p>
                  </div>
                  <div className="hold-figs">
                    <p className="amount">{formatUsdc(h.authorized - h.captured)} USDC</p>
                    <StatusPill status={h.status} />
                  </div>
                </div>
                {h.captured > 0n && (
                  <HoldBar
                    held={h.authorized - h.captured}
                    captured={h.captured}
                    legend={["held", "captured"]}
                  />
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <ClosedHolds closed={closed} signer={wallet.signer} chainSigner={chainSigner} />

      <SendPanel
        signer={wallet.signer}
        chainSigner={chainSigner}
        free={balances?.available ?? null}
        active={active}
      />

      <WalletHistory holds={mine} transfers={transfers} mock={mock} />
    </>
  );
}

/** The approval sheet for one request: the first thing on the page (audit W-02). */
function Approval({
  hold,
  wallet,
  chainSigner,
  free,
  held,
  onDone,
}: {
  hold: HoldRecord;
  wallet: Wallet;
  chainSigner: ChainSigner;
  free: bigint | null;
  held: bigint | null;
  onDone: (r: ReceiptProps) => void;
}) {
  const backend = useHoldBackend();
  const mock = backend?.isMock ?? false;
  const { state, run } = useChainAction();
  const [declining, setDeclining] = useState(false);
  const [declineError, setDeclineError] = useState<string | null>(null);
  const approvedTx = (rec: HoldRecord) =>
    mock ? null : (rec.events.find((e) => e.kind === "approved")?.txHash ?? null);

  const approve = () => {
    setDeclineError(null);
    void run(
      async (track) => {
        const b = requireBackend(backend);
        const s = await wallet.signer();
        if (!s) throw new Error("Open your wallet first");
        return b.approveHold(hold.id, track(s));
      },
      { hash: approvedTx, failure: { free, amount: hold.authorized } },
    ).then((out) => {
      if (out.ok) {
        onDone({
          kind: "approve",
          perspective: "guest",
          amount: hold.authorized,
          counterparty: hold.merchantName,
          txHash: approvedTx(out.value),
          at: new Date().toISOString(),
        });
      }
    });
  };

  const decline = () => {
    setDeclining(true);
    setDeclineError(null);
    (async () => {
      const b = requireBackend(backend);
      const s = await wallet.signer();
      if (!s) throw new Error("Open your wallet first");
      await b.declineHold(hold.id, s.address);
    })().then(
      () => {
        setDeclining(false);
        onDone({
          kind: "decline",
          perspective: "guest",
          counterparty: hold.merchantName,
          at: new Date().toISOString(),
        });
      },
      (e: unknown) => {
        setDeclining(false);
        setDeclineError(`${errorText(e)} Nothing was held.`);
      },
    );
  };

  const shortfall =
    free !== null && free < hold.authorized
      ? `You have ${formatUsdc(free)} USDC free; this hold needs ${formatUsdc(hold.authorized)}. Add USDC before you approve.`
      : null;
  const after =
    free !== null && held !== null && free >= hold.authorized
      ? { free: free - hold.authorized, held: held + hold.authorized }
      : null;

  return (
    <RequestTerms hold={hold} onChain={!mock} after={after}>
      <SheetActions
        chain={state}
        signer={chainSigner}
        mock={mock}
        declining={declining}
        onApprove={approve}
        onDecline={decline}
        shortfall={shortfall}
      />
      <ActionError message={declineError} />
    </RequestTerms>
  );
}
