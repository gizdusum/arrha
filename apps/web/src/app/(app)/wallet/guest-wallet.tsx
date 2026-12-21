"use client";

import { SealPress } from "@/components/brand/seal-press";
import { Arri } from "@/components/arri/arri";
import { FlowSteps } from "@/components/flow-steps/flow-steps";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode, type Ref } from "react";
import {
  ActionError,
  Address,
  Card,
  HoldBar,
  MockBadge,
  MockBanner,
  Receipt,
  StatusPill,
  TestUsdcNote,
  errorText,
  type ChainSigner,
  type ReceiptProps,
} from "@/components/ui";
import { requireBackend } from "@/components/use-action";
import {
  HOLD_TOKEN,
  MAX_HOLDS_PER_ACCOUNT,
  formatMoney,
  formatUsdc,
  type HoldRecord,
} from "@/lib/arrha";
import { useHoldBackend, useWalletLive } from "@/lib/arrha/react";
import { config } from "@/lib/arrha/config";
import { useUnlockWords } from "@/lib/device/use-unlock-words";
import { STALE_WALLET_CODE, STALE_WALLET_COPY } from "@/lib/passkey/stale-wallet";
import { useWallet, type WalletSession } from "@/lib/passkey/use-wallet";
import { RequestTerms, SheetActions } from "./approval-sheet";
import { CLOSED, ClosedHolds } from "./closed-holds";
import { SendPanel } from "./send-panel";
import { useChainAction } from "./use-chain-action";
import { Freshness } from "./freshness";
import { WalletHistory } from "./wallet-history";
import {
  cannotCreateText,
  closedRequestText,
  shortfallText,
  shortfallWay,
  slotsNote,
  when,
} from "./wallet-copy";
import styles from "./wallet.module.css";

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

/** The page head and, while the session is not known yet, a card of the right size (A2-30). */
export function WalletShell({ children }: { children?: ReactNode }) {
  return (
    <div className="stack narrow wallet">
      <div className="page-head">
        <div>
          <p className="page-kicker">Guest</p>
          <h1 id="wallet-title" tabIndex={-1} className={styles.focusTarget}>
            Your wallet
          </h1>
        </div>
      </div>
      {/* The build decides this, so it is in the server HTML and nothing shifts (A2-30). */}
      {config.backend === "mock" && <MockBanner />}
      {children ?? <section className={`card ${styles.connectSkeleton}`} aria-busy="true" />}
    </div>
  );
}

export function GuestWallet() {
  const wallet = useWallet();
  const shared = useSharedRequest();
  // Signed out at some point on this page: the next session is a sign-in, not a reload.
  const [sawSignedOut, setSawSignedOut] = useState(false);
  if (wallet.ready && !wallet.session && !sawSignedOut) setSawSignedOut(true);

  return (
    <WalletShell>
      <ActionError message={shared.error} />
      {!wallet.ready ? (
        <section className={`card ${styles.connectSkeleton}`} aria-busy="true" />
      ) : wallet.session && wallet.stale ? (
        <StaleWallet wallet={wallet} address={wallet.session.address} />
      ) : wallet.session ? (
        <SignedIn
          key={wallet.session.address}
          session={wallet.session}
          wallet={wallet}
          linked={shared.hold}
          arrived={sawSignedOut}
        />
      ) : (
        <SignedOut wallet={wallet} hold={shared.hold} />
      )}
    </WalletShell>
  );
}

type Wallet = ReturnType<typeof useWallet>;

/**
 * The saved wallet is from the factory the 21 Dec redeploy retired: the relay refuses it
 * (`NOT_ARRHA_WALLET`), so the account would only fail. One calm card instead, with the code
 * kept under Details.
 */
function StaleWallet({ wallet, address }: { wallet: Wallet; address: string }) {
  const copy = STALE_WALLET_COPY;
  return (
    <Card title={copy.title}>
      <div data-testid="stale-wallet" className="stack">
        <p>{copy.body}</p>
        <div className="button-col">
          <button
            className="btn btn-primary"
            onClick={wallet.replaceStale}
            disabled={wallet.busy !== null}
          >
            {wallet.busy === "create" ? copy.creating : copy.create}
          </button>
          <button className="btn" onClick={wallet.disconnect} disabled={wallet.busy !== null}>
            {copy.signOut}
          </button>
        </div>
        <ActionError message={wallet.error} />
        <details className="proof" data-testid="stale-details">
          <summary>Details</summary>
          <p className="fineprint">
            The test network service refuses this wallet ({STALE_WALLET_CODE}): the wallet factory
            it came from was retired.
          </p>
          <Address value={address} />
        </details>
      </div>
    </Card>
  );
}

/** A link to a request that is no longer open says so, instead of an empty page. */
function ClosedRequest({ hold }: { hold: HoldRecord }) {
  return (
    <Card title="This request is closed">
      <p className="muted" data-testid="closed-request">
        {closedRequestText(hold)}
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

/**
 * Sign-in. The offline demo leads with the demo wallet, the one path that works there, and
 * offers no passkey button that can only fail (A2-18, A2-19).
 */
function Connect({ wallet, afterRequest }: { wallet: Wallet; afterRequest: boolean }) {
  const title = afterRequest ? "Open your wallet to answer" : "Open your wallet";
  // iPhone: Face ID and iCloud Keychain. Android: fingerprint or screen lock and Google Password
  // Manager. Anything else (and the server render): words that name both.
  const unlock = useUnlockWords();
  if (config.backend === "mock") {
    return (
      <Card title={title}>
        <p className="muted">
          This offline demo uses a demo wallet with $500 of pretend money. Nothing is on chain.
        </p>
        <div className="button-col">
          <button className="btn btn-primary" onClick={wallet.startDemo} disabled={!!wallet.busy}>
            Try with a demo wallet <MockBadge title="Demo wallet: made-up address, cannot sign" />
          </button>
          <p className="fineprint">
            Passkey wallets run on the testnet build: Face ID on iPhone, fingerprint or screen lock
            on Android. No password, no recovery words.
          </p>
        </div>
        <ActionError message={wallet.error} />
      </Card>
    );
  }
  const canCreate =
    config.relayerUrl !== null && config.policyId !== null && config.usdcToken !== null;
  return (
    <Card title={title}>
      <p className="muted">
        A test wallet that opens with your phone&rsquo;s own lock: Face ID on iPhone, fingerprint or
        screen lock on Android. No app to install. Test money only.
      </p>
      <div className="button-col">
        <button
          className="btn btn-primary"
          onClick={wallet.create}
          disabled={!!wallet.busy || !canCreate}
          aria-describedby={canCreate ? "passkey-where" : "no-relayer"}
        >
          {wallet.busy === "create"
            ? "Creating wallet…"
            : `Create wallet with ${unlock.platform === "other" ? "Face ID / fingerprint" : unlock.long}`}
        </button>
        <p className="fineprint" id="passkey-where" data-testid="passkey-where">
          {unlock.savedIn} No password, no recovery words.
        </p>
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
          Opens on any device where your passkey is saved, through iCloud Keychain or Google
          Password Manager. Arrha checks that the wallet is yours before opening it.
        </p>
      </div>
      <ActionError message={wallet.error} />
    </Card>
  );
}

function SignedIn({
  session,
  wallet,
  linked,
  arrived,
}: {
  session: WalletSession;
  wallet: Wallet;
  /** The request the page's link points to, if any. */
  linked: HoldRecord | null;
  /** The guest just signed in on this page (not a reload with a saved session). */
  arrived: boolean;
}) {
  const backend = useHoldBackend();
  const mock = backend?.isMock ?? false;
  const chainSigner: ChainSigner = session.mode === "passkey" && !mock ? "passkey" : "mock";
  // One poll for holds, balances, open requests and sends (C-06, A2-45).
  const { snapshot, transfers } = useWalletLive(session.address, HOLD_TOKEN);
  const balances = snapshot.value?.balances ?? null;
  const mine = snapshot.value?.holds ?? [];
  // MOCK convenience: the mock shows every open request in this browser. A
  // real backend shows only the request the guest's link points to.
  const requests = snapshot.value?.requests ?? [];
  const [picked, setPicked] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<ReceiptProps | null>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const receiptRef = useRef<HTMLDivElement>(null);
  const focusId = linked?.id ?? null;

  // Requests answered on this page leave at once, before the next snapshot drops them: a
  // second Decline or Approve on an answered request could only fail or prompt again.
  const [answered, setAnswered] = useState<ReadonlySet<string>>(() => new Set());
  const open = requests.filter((h) => !answered.has(h.id));
  const current =
    open.find((h) => h.id === picked) ?? open.find((h) => h.id === focusId) ?? open[0] ?? null;
  const others = open.filter((h) => h.id !== current?.id);
  const active = mine.filter((h) => h.status === "active");
  const closed = mine.filter((h) => h.ruleId !== null && CLOSED.has(h.status));
  // A2-25: a closed request this wallet answered is already under its holds and history; the
  // card is only for a link this wallet has no part in.
  const linkClosed =
    snapshot.loaded &&
    linked !== null &&
    linked.status !== "requested" &&
    !requests.some((h) => h.id === linked.id) &&
    !mine.some((h) => h.id === linked.id)
      ? linked
      : null;
  const slots = slotsNote(active.length + closed.length, MAX_HOLDS_PER_ACCOUNT);

  // A2-20: after sign-in the page starts at the top with focus on the request (or the page
  // title), not at the scroll offset of the button that was tapped.
  const arrivalDone = useRef(!arrived);
  useEffect(() => {
    if (arrivalDone.current || !snapshot.loaded) return;
    arrivalDone.current = true;
    window.scrollTo({ top: 0 });
    const target = titleRef.current ?? document.getElementById("wallet-title");
    target?.focus({ preventScroll: true });
  }, [snapshot.loaded]);

  // A2-21: the receipt replaces the sheet on screen and takes focus, so the success is seen.
  useEffect(() => {
    if (!outcome) return;
    const el = receiptRef.current;
    el?.focus({ preventScroll: true });
    el?.scrollIntoView({ block: "start" });
  }, [outcome]);

  return (
    <>
      {outcome && (
        <div
          ref={receiptRef}
          tabIndex={-1}
          className={styles.focusTarget}
          data-testid="wallet-receipt"
        >
          {outcome.kind === "approve" && (
            // The seal presses once the approval is confirmed on chain (never before); Arri
            // nods beside it, small and above the receipt's amounts.
            <>
              <FlowSteps current={2} className="wallet-steps" />
              <div className="sealed-row">
                <Arri state="sealing" size={40} />
                <SealPress label="Hold approved and sealed" />
              </div>
              <p className="wallet-next">
                Done on your side. The desk now charges only what you used, and the rest is free
                again.
              </p>
            </>
          )}
          <Receipt {...outcome} onDismiss={() => setOutcome(null)} mock={mock} announce={false} />
        </div>
      )}
      {current && (
        <div ref={sheetRef} tabIndex={-1} className="sheet-anchor">
          <Approval
            key={current.id}
            hold={current}
            wallet={wallet}
            chainSigner={chainSigner}
            free={balances?.available ?? null}
            held={balances?.held ?? null}
            onDone={(r) => {
              setAnswered((prev) => new Set(prev).add(current.id));
              setOutcome(r);
            }}
            titleRef={titleRef}
          />
        </div>
      )}
      {!current && !outcome && linkClosed && <ClosedRequest hold={linkClosed} />}

      <Card
        title="Account"
        aside={
          <button className="btn btn-ghost" onClick={wallet.disconnect}>
            Sign out
          </button>
        }
      >
        <div className="account">
          {session.mode === "passkey" ? (
            <span className="badge badge-net">Passkey · testnet</span>
          ) : (
            <span className="account-demo">
              <MockBadge title="Demo wallet: made-up address, cannot sign" /> Demo wallet
            </span>
          )}
        </div>
        <div className="wallet-balance" data-testid="balances" aria-busy={balances === null}>
          <p className="wallet-total">
            <span className="wallet-total-label">Total</span>
            <span className="wallet-total-value" data-testid="balance-total">
              {balances ? (
                formatMoney(balances.total)
              ) : (
                <span className={styles.totalSkeleton}>
                  <span className="sr-only">Loading</span>
                </span>
              )}
            </span>
            <TestUsdcNote className="wallet-unit" />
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
        {/* The wallet's address and exact balance, out of the main flow (beta UX phase 1). */}
        <details className="proof" data-testid="account-details">
          <summary>Details</summary>
          <div className="account-detail">
            <Address value={session.address} />
            {balances && (
              <p className="muted small">
                Exact balance: {formatUsdc(balances.total)}{" "}
                {session.mode === "passkey" ? "test USDC on Stellar testnet" : "USDC (demo)"}
              </p>
            )}
          </div>
        </details>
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
                    {formatMoney(h.authorized)} until {when(h.expiresAt)}
                  </p>
                </div>
                <button
                  className="btn"
                  onClick={() => {
                    setPicked(h.id);
                    window.setTimeout(() => {
                      sheetRef.current?.scrollIntoView({ block: "start" });
                      titleRef.current?.focus({ preventScroll: true });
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
        </header>
        {slots && (
          <p className="hint" data-testid="hold-slots">
            {slots}
          </p>
        )}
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
                    <p className="amount">{formatMoney(h.authorized - h.captured)}</p>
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
  titleRef,
}: {
  hold: HoldRecord;
  wallet: Wallet;
  chainSigner: ChainSigner;
  free: bigint | null;
  held: bigint | null;
  onDone: (r: ReceiptProps) => void;
  titleRef: Ref<HTMLHeadingElement>;
}) {
  const backend = useHoldBackend();
  const mock = backend?.isMock ?? false;
  const { state, run } = useChainAction();
  const [declining, setDeclining] = useState(false);
  const [declineError, setDeclineError] = useState<string | null>(null);
  const [askedFaucet, setAskedFaucet] = useState(false);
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
      {
        hash: approvedTx,
        failure: { free, amount: hold.authorized },
        intercept: wallet.reportStale,
      },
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
        if (!wallet.reportStale(e)) setDeclineError(`${errorText(e)} Nothing was held.`);
      },
    );
  };

  // A2-23: the faucet is offered only while it can still help. It serves a wallet once, so
  // after it sent or refused (also after a reload, when the relay refuses a second drip) the
  // honest next step is to decline or ask for less, not a button that can only fail.
  const faucetFailed = askedFaucet && wallet.busy === null && !wallet.dripped;
  const way = shortfallWay({
    onChain: !mock,
    passkey: wallet.session?.mode === "passkey",
    dripped: wallet.dripped,
    faucetFailed,
  });
  const shortfall =
    free !== null && free < hold.authorized
      ? shortfallText(free, hold.authorized, hold.merchantName, way)
      : null;
  const topUp =
    shortfall !== null && way === "faucet"
      ? {
          label: wallet.busy === "drip" ? "Asking the faucet…" : "Get test USDC",
          busy: wallet.busy !== null,
          done: false,
          run: () => {
            setAskedFaucet(true);
            wallet.drip();
          },
        }
      : null;
  const after =
    free !== null && held !== null && free >= hold.authorized
      ? { free: free - hold.authorized, held: held + hold.authorized }
      : null;

  return (
    <RequestTerms hold={hold} onChain={!mock} after={after} titleRef={titleRef}>
      <SheetActions
        chain={state}
        signer={chainSigner}
        mock={mock}
        declining={declining}
        merchantName={hold.merchantName}
        onApprove={approve}
        onDecline={decline}
        shortfall={shortfall}
        topUp={topUp}
      />
      <ActionError message={declineError} />
    </RequestTerms>
  );
}
