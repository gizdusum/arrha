"use client";

import { SealPress } from "@/components/brand/seal-press";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode, type Ref } from "react";
import {
  ActionError,
  Address,
  Card,
  MockBadge,
  MockBanner,
  Receipt,
  chainBusy,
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
import { ApprovalSheet, RequestActions, RequestCard } from "./approval-sheet";
import { ActiveHold, HoldResult, WalletBalance } from "./hold-story";
import { CLOSED, ClosedHolds } from "./closed-holds";
import { SendPanel } from "./send-panel";
import { StoryGuestBar, StoryGuestFoot, useStoryHold } from "./story-guest";
import { FAUCET_ALREADY_HAD } from "@/lib/passkey/faucet";
import { useChainAction } from "./use-chain-action";
import { Freshness } from "./freshness";
import { WalletHistory } from "./wallet-history";
import {
  cannotCreateText,
  closedRequestText,
  shortfallText,
  hasShortfall,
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

export function GuestWallet({
  demoRecipient = null,
}: {
  /** Arrha's own test account for "Send to a demo hotel" (demo-recipient.server.ts). */
  demoRecipient?: string | null;
}) {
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
          demoRecipient={demoRecipient}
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
  const storyId = useStoryHold();
  const story = storyId !== null && hold?.id === storyId ? hold : null;
  return (
    <>
      {story && <StoryGuestBar status={story.status} />}
      {hold && open && (
        <RequestCard hold={hold} onChain={backend?.isMock === false}>
          <p className="gw-next">
            Open your wallet below to approve or decline it. No app to install, nothing to write
            down.
          </p>
        </RequestCard>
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
          This offline demo uses a demo wallet with $250 of pretend money. Nothing is on chain.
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

/** A closed hold is shown as a result card for this long after it closed. */
const RESULT_WINDOW_MS = 12 * 60 * 60 * 1000;
const closedAt = (h: HoldRecord) => h.events.at(-1)?.at ?? h.updatedAt;

function SignedIn({
  session,
  wallet,
  linked,
  arrived,
  demoRecipient,
}: {
  session: WalletSession;
  wallet: Wallet;
  /** The request the page's link points to, if any. */
  linked: HoldRecord | null;
  /** The guest just signed in on this page (not a reload with a saved session). */
  arrived: boolean;
  demoRecipient: string | null;
}) {
  const backend = useHoldBackend();
  const mock = backend?.isMock ?? false;
  const unlock = useUnlockWords();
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
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(() => new Set());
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
  // The fold stays once shown, so a removal's receipt inside it is still seen.
  const [closedSeen, setClosedSeen] = useState(false);
  if (closed.length > 0 && !closedSeen) setClosedSeen(true);
  // The plain result of a hold that closed lately (charged, released or ended), until dismissed.
  const [now] = useState(() => Date.now());
  const results = closed
    .filter((h) => !dismissed.has(h.id) && now - new Date(closedAt(h)).getTime() < RESULT_WINDOW_MS)
    .sort((a, b) => closedAt(b).localeCompare(closedAt(a)))
    .slice(0, 2);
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
  // The guided demo follows one real hold; its status says whose turn it is.
  const storyId = useStoryHold();
  const storyHold =
    storyId === null
      ? null
      : (mine.find((h) => h.id === storyId) ?? requests.find((h) => h.id === storyId) ?? null);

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

  // A2-21: the receipt replaces the request on screen and takes focus, so the success is seen.
  useEffect(() => {
    if (!outcome) return;
    const el = receiptRef.current;
    el?.focus({ preventScroll: true });
    el?.scrollIntoView({ block: "start" });
  }, [outcome]);

  return (
    <>
      {storyHold && <StoryGuestBar status={storyHold.status} />}
      {outcome && (
        <div
          ref={receiptRef}
          tabIndex={-1}
          className={`gw-outcome ${styles.focusTarget}`}
          data-testid="wallet-receipt"
        >
          {outcome.kind === "approve" && (
            // The seal presses once the approval is confirmed on chain (never before).
            <SealPress
              label={
                chainSigner === "passkey"
                  ? unlock.platform === "android"
                    ? "Approved with your fingerprint"
                    : `Approved with ${unlock.short}`
                  : "Hold approved"
              }
            />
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
            funded={balances !== null && balances.total > 0n}
            onDone={(r) => {
              setAnswered((prev) => new Set(prev).add(current.id));
              setOutcome(r);
            }}
            titleRef={titleRef}
          />
        </div>
      )}
      {!current && !outcome && linkClosed && <ClosedRequest hold={linkClosed} />}

      {others.length > 0 && (
        <section className="gw-card" aria-labelledby="others-title">
          <h2 id="others-title" className="gw-card-title">
            Also waiting for you ({others.length})
          </h2>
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
        </section>
      )}

      {results.map((h) => (
        <HoldResult
          key={h.id}
          hold={h}
          mock={mock}
          onDismiss={() => setDismissed((prev) => new Set(prev).add(h.id))}
        />
      ))}

      <WalletBalance
        balances={balances}
        active={active}
        loading={
          <span className={styles.totalSkeleton}>
            <span className="sr-only">Loading</span>
          </span>
        }
      />
      {snapshot.error !== null && <Freshness updatedAt={snapshot.updatedAt} failed part="error" />}
      {wallet.notice && <p className="success">{wallet.notice}</p>}
      <ActionError message={wallet.error} />

      <section className="gw-holds" aria-labelledby="active-title">
        <h2 id="active-title" className="gw-section-title">
          Active holds ({active.length})
        </h2>
        {slots && (
          <p className="hint" data-testid="hold-slots">
            {slots}
          </p>
        )}
        {active.length === 0 ? (
          <p className="gw-empty">
            Nothing is held right now. A merchant shares a link or QR code when they need a hold.
          </p>
        ) : (
          active.map((h) => <ActiveHold key={h.id} hold={h} />)
        )}
      </section>

      <section className="gw-more" aria-labelledby="more-title" data-testid="wallet-more">
        <h2 id="more-title" className="gw-section-title">
          More
        </h2>
        <ul className="gw-more-list">
          {session.mode === "passkey" && balances !== null && balances.total > 0n && (
            <li className="gw-more-row" data-testid="faucet-had">
              <div>
                <b>Test USDC</b>
                <small>{FAUCET_ALREADY_HAD} The faucet serves each wallet once.</small>
              </div>
            </li>
          )}
          {session.mode === "passkey" && balances?.total === 0n && (
            <li className="gw-more-row">
              <div>
                <b>Get test USDC</b>
                <small>Free test money from the testnet faucet, once per wallet.</small>
              </div>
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
            </li>
          )}
          <li className="gw-more-send">
            <SendPanel
              signer={wallet.signer}
              chainSigner={chainSigner}
              free={balances?.available ?? null}
              active={active}
              demoRecipient={demoRecipient}
            />
          </li>
          <li>
            <details className="gw-fold" data-testid="history-fold">
              <summary>
                <b>History</b>
                <small>Every hold, charge, release and send.</small>
              </summary>
              <WalletHistory holds={mine} transfers={transfers} mock={mock} />
            </details>
          </li>
          {closedSeen && (
            <li>
              <details className="gw-fold" data-testid="closed-fold">
                <summary>
                  <b>Closed holds ({closed.length})</b>
                  <small>Holds that were charged or ended. Remove them to make room.</small>
                </summary>
                <ClosedHolds closed={closed} signer={wallet.signer} chainSigner={chainSigner} />
              </details>
            </li>
          )}
          <li>
            {/* The wallet's address and exact balance, out of the main flow. */}
            <details className="gw-fold" data-testid="account-details">
              <summary>
                <b>Wallet details</b>
                <small>Address, exact balance and how fresh it is.</small>
              </summary>
              <div className="account-detail">
                <p className="gw-kind">
                  {session.mode === "passkey" ? (
                    <>Passkey wallet on Stellar testnet</>
                  ) : (
                    <>
                      <MockBadge title="Demo wallet: made-up address, cannot sign" /> Demo wallet
                    </>
                  )}
                </p>
                <Address value={session.address} />
                {balances && (
                  <p className="muted small">
                    Exact balance: {formatUsdc(balances.total)}{" "}
                    {session.mode === "passkey" ? "test USDC on Stellar testnet" : "USDC (demo)"}
                  </p>
                )}
                <Freshness updatedAt={snapshot.updatedAt} failed={false} part="time" />
              </div>
            </details>
          </li>
          <li className="gw-more-row">
            <div>
              <b>Sign out</b>
              <small>Your passkey stays on this device. Open the wallet again any time.</small>
            </div>
            <button className="btn btn-ghost" onClick={wallet.disconnect}>
              Sign out
            </button>
          </li>
        </ul>
      </section>
      {storyHold && <StoryGuestFoot status={storyHold.status} />}
    </>
  );
}

/** One request: the card, its sticky actions, and the approval sheet (audit W-02, phase 2). */
function Approval({
  hold,
  wallet,
  chainSigner,
  free,
  funded,
  onDone,
  titleRef,
}: {
  hold: HoldRecord;
  wallet: Wallet;
  chainSigner: ChainSigner;
  free: bigint | null;
  /** The wallet holds test USDC: the faucet served it already. */
  funded: boolean;
  onDone: (r: ReceiptProps) => void;
  titleRef: Ref<HTMLHeadingElement>;
}) {
  const backend = useHoldBackend();
  const mock = backend?.isMock ?? false;
  const { state, run } = useChainAction();
  const [sheetOpen, setSheetOpen] = useState(false);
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
        setSheetOpen(false);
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
    funded,
  });
  const shortfall =
    free !== null && hasShortfall(state.step, free, hold.authorized)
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
  const closeSheet = useCallback(() => setSheetOpen(false), []);

  return (
    <>
      <RequestCard hold={hold} onChain={!mock} titleRef={titleRef}>
        <RequestActions
          merchantName={hold.merchantName}
          declining={declining}
          busy={chainBusy(state.step) || declining}
          onReview={() => setSheetOpen(true)}
          onDecline={decline}
        />
        <ActionError message={declineError} />
      </RequestCard>
      <ApprovalSheet
        hold={hold}
        onChain={!mock}
        open={sheetOpen}
        onClose={closeSheet}
        chain={state}
        signer={chainSigner}
        mock={mock}
        onApprove={approve}
        shortfall={shortfall}
        topUp={topUp}
      />
    </>
  );
}
