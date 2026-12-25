"use client";

import { useSearchParams } from "next/navigation";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from "react";
import {
  ActionError,
  Address,
  Card,
  MockBadge,
  MockBanner,
  Receipt,
  chainBusy,
  errorText,
  formatEnds,
  type ChainSigner,
  type ReceiptProps,
} from "@/components/ui";
import { requireBackend } from "@/components/use-action";
import {
  HOLD_TOKEN,
  MAX_HOLDS_PER_ACCOUNT,
  closedAt,
  formatMoney,
  formatUsdc,
  type HoldRecord,
} from "@/lib/arrha";
import { useHoldBackend, useWalletLive } from "@/lib/arrha/react";
import { settledBy } from "@/lib/arrha/sent";
import { config } from "@/lib/arrha/config";
import { useUnlockWords } from "@/lib/device/use-unlock-words";
import { useT } from "@/lib/i18n/client";
import { msg } from "@/lib/i18n/translate";
import { STALE_WALLET_CODE, STALE_WALLET_COPY } from "@/lib/passkey/stale-wallet";
import { useWallet, type WalletSession } from "@/lib/passkey/use-wallet";
import { ApprovalSheet, RequestActions, RequestCard } from "./approval-sheet";
import { ActiveHold, HoldResult, WalletBalance } from "./hold-story";
import { CLOSED, ClosedHolds } from "./closed-holds";
import { SendPanel } from "./send-panel";
import { StoryGuestBar, StoryGuestFoot, useStoryHold } from "./story-guest";
import {
  addClosedSeen,
  addDismissed,
  approvingAfter,
  closedSeenKey,
  dismissedKey,
  parseClosedSeen,
  parseDismissed,
  pickCurrent,
  requestLeaves,
  requestOver,
  type Approving,
} from "./current-state";
import { settledState, useChainAction } from "./use-chain-action";
import { useClockPast } from "./use-clock-past";
import { Freshness } from "./freshness";
import { WalletGhost } from "./wallet-ghost";
import { WalletHistory } from "./wallet-history";
import {
  cannotCreateText,
  declineFailure,
  closedRequestText,
  shortfallText,
  hasNamesake,
  hasShortfall,
  shortfallWay,
  freeAgainAt,
  TOP_UP_TO,
  canTopUp,
  faucetRowText,
  TOP_UP_BELOW,
  TOP_UP_EVERY_MS,
  noticeStillNews,
  slotsNote,
  when,
} from "./wallet-copy";
import styles from "./wallet.module.css";

/**
 * Opens the request a shared link points to (`?hold=` on the mock, `?req=` on testnet), so it
 * can be shown first, before sign-in too (audit W-01).
 */
function useSharedRequest(): {
  hold: HoldRecord | null;
  error: string | null;
  /** The page has a link whose request is not opened yet. */
  opening: boolean;
} {
  const backend = useHoldBackend();
  const params = useSearchParams();
  const query = params.toString();
  // Only a query that names a request: the hold (mock) or the request (testnet) parameter. The
  // language or a phone's hand-off is no request link (iPhone test, 24 Dec).
  const asked = params.has("req") || params.has("hold");
  const [state, setState] = useState<{
    hold: HoldRecord | null;
    error: string | null;
    query: string | null;
  }>({ hold: null, error: null, query: null });
  useEffect(() => {
    if (!backend || !asked) return;
    let live = true;
    backend.openSharedRequest(new URLSearchParams(query)).then(
      (h) => {
        if (live) {
          setState(
            h
              ? { hold: h, error: null, query }
              : {
                  hold: null,
                  error: msg(
                    "This hold request link is not valid. Ask the merchant for a new link or QR code.",
                  ),
                  query,
                },
          );
        }
      },
      (e: unknown) => {
        if (live) setState({ hold: null, error: errorText(e), query });
      },
    );
    return () => {
      live = false;
    };
  }, [backend, asked, query]);
  return {
    hold: state.hold,
    error: asked ? state.error : null,
    opening: asked && state.query !== query,
  };
}

/** The page head and, while the session is not known yet, a card of the right size (A2-30). */
export function WalletShell({ children }: { children?: ReactNode }) {
  const t = useT();
  return (
    <div className="stack narrow wallet">
      <div className="page-head">
        <div>
          <h1 id="wallet-title" tabIndex={-1} className={styles.focusTarget}>
            {t("Your wallet")}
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
  const t = useT();
  const wallet = useWallet();
  const shared = useSharedRequest();
  // Signed out at some point on this page: the next session is a sign-in, not a reload.
  const [sawSignedOut, setSawSignedOut] = useState(false);
  if (wallet.ready && !wallet.session && !sawSignedOut) setSawSignedOut(true);

  return (
    <WalletShell>
      <ActionError message={shared.error && t.message(shared.error)} />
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
          opening={shared.opening}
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
 * The saved wallet is from a factory a redeploy (21 or 24 Dec) retired, or from before a testnet
 * reset: the relay refuses it
 * (`NOT_ARRHA_WALLET`), so the account would only fail. One calm card instead, with the code
 * kept under Details.
 */
function StaleWallet({ wallet, address }: { wallet: Wallet; address: string }) {
  const t = useT();
  const copy = STALE_WALLET_COPY;
  return (
    <Card title={t(copy.title)}>
      <div data-testid="stale-wallet" className="stack">
        <p>{t(copy.body)}</p>
        <div className="button-col">
          <button
            className="btn btn-primary"
            onClick={wallet.replaceStale}
            disabled={wallet.busy !== null}
          >
            {t(wallet.busy === "create" ? copy.creating : copy.create)}
          </button>
          <button className="btn" onClick={wallet.disconnect} disabled={wallet.busy !== null}>
            {t(copy.signOut)}
          </button>
        </div>
        <ActionError message={wallet.error && t.message(wallet.error)} />
        <details className="proof" data-testid="stale-details">
          <summary>{t("Details")}</summary>
          <p className="fineprint">
            {t(
              "The test network service refuses this wallet ({code}): the wallet factory it came from was retired, or the test network was reset since.",
              { code: STALE_WALLET_CODE },
            )}
          </p>
          <Address value={address} />
        </details>
      </div>
    </Card>
  );
}

/**
 * A link to a request that is no longer open says so, instead of an empty page. One that ran out
 * says when, and that only the merchant can make a new one.
 */
function ClosedRequest({ hold }: { hold: HoldRecord }) {
  const t = useT();
  const status = hold.status === "requested" ? "expired" : hold.status;
  return (
    <Card title={t("This request is closed")}>
      <div role="status" className="stack">
        <p className="muted" data-testid="closed-request">
          {closedRequestText({ ...hold, status }, t)}
        </p>
        {status === "expired" && (
          <p data-testid="closed-request-next">
            {formatEnds(hold.expiresAt, { t })}. {t("Ask the merchant for a new link or QR code.")}
          </p>
        )}
      </div>
    </Card>
  );
}

function SignedOut({ wallet, hold }: { wallet: Wallet; hold: HoldRecord | null }) {
  const t = useT();
  const backend = useHoldBackend();
  const now = useClockPast(hold ? [hold.expiresAt] : []);
  const over = hold !== null && requestOver(hold, now);
  const open = hold?.status === "requested" && !over;
  const storyId = useStoryHold();
  const story = storyId !== null && hold?.id === storyId ? hold : null;
  return (
    <>
      {story && <StoryGuestBar status={over ? "cancelled" : story.status} />}
      {hold && open && (
        <RequestCard hold={hold} onChain={backend?.isMock === false}>
          <p className="gw-next">
            {t(
              "Open your wallet below to approve or decline it. No app to install, nothing to write down.",
            )}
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
  const t = useT();
  const title = t(afterRequest ? "Open your wallet to answer" : "Open your wallet");
  // iPhone: Face ID and iCloud Keychain. Android: fingerprint or screen lock and Google Password
  // Manager. Anything else (and the server render): words that name both.
  const unlock = useUnlockWords();
  if (config.backend === "mock") {
    return (
      <Card title={title}>
        <p className="muted">
          {t(
            "This offline demo uses a demo wallet with $250 of pretend money. Nothing is on chain.",
          )}
        </p>
        <div className="button-col">
          <button className="btn btn-primary" onClick={wallet.startDemo} disabled={!!wallet.busy}>
            {t("Try with a demo wallet")}{" "}
            <MockBadge title={t("Demo wallet: made-up address, cannot sign")} />
          </button>
          <p className="fineprint">
            {t(
              "Passkey wallets run on the testnet build: Face ID on iPhone, fingerprint or screen lock on Android. No password, no recovery words.",
            )}
          </p>
        </div>
        <ActionError message={wallet.error && t.message(wallet.error)} />
      </Card>
    );
  }
  const canCreate =
    config.relayerUrl !== null && config.policyId !== null && config.usdcToken !== null;
  // While a wallet is made or found: the wallet about to appear, as a ghost, with Arri in front.
  if (wallet.busy === "create" || wallet.busy === "connect") {
    return <WalletGhost kind={wallet.busy} since={wallet.passkeyAt} />;
  }
  return (
    <Card title={title}>
      <p className="muted">
        {t(
          "A test wallet that opens with your phone’s own lock: Face ID on iPhone, fingerprint or screen lock on Android. No app to install. Test money only.",
        )}
      </p>
      {/* Above the buttons: below them it is off the screen of a phone. */}
      <ActionError message={wallet.error && t.message(wallet.error)} />
      <div className="button-col">
        <button
          className="btn btn-primary"
          onClick={wallet.create}
          disabled={!!wallet.busy || !canCreate}
          aria-describedby={canCreate ? "passkey-where" : "no-relayer"}
        >
          {t("Create wallet with {unlock}", {
            unlock: unlock.platform === "other" ? t("Face ID / fingerprint") : t(unlock.long),
          })}
        </button>
        <p className="fineprint" id="passkey-where" data-testid="passkey-where">
          {t(unlock.savedIn)} {t("No password, no recovery words.")}
        </p>
        {!canCreate && (
          <p className="hint" id="no-relayer">
            {cannotCreateText(config.backend, t)}
          </p>
        )}
        <button
          className="btn"
          onClick={wallet.connect}
          disabled={!!wallet.busy}
          aria-describedby="open-anywhere"
        >
          {t("I already have a wallet")}
        </button>
        <p className="fineprint" id="open-anywhere">
          {t(
            "Opens on any device where your passkey is saved, through iCloud Keychain or Google Password Manager. Arrha checks that the wallet is yours before opening it.",
          )}
        </p>
      </div>
    </Card>
  );
}

/** The approval's receipt, from the hold as the chain shows it. */
function approvedReceipt(h: HoldRecord, mock: boolean): ReceiptProps {
  return {
    kind: "approve",
    perspective: "guest",
    amount: h.authorized,
    counterparty: h.merchantName,
    txHash: mock ? null : approvalTx(h),
    at: new Date().toISOString(),
  };
}

/** The approval's transaction hash, if this browser saw it; never made up. */
function approvalTx(h: HoldRecord): string | null {
  return h.events.find((e) => e.kind === "approved" && e.txHash)?.txHash ?? null;
}

function readDismissed(address: string): string[] {
  try {
    return parseDismissed(window.localStorage.getItem(dismissedKey(address)));
  } catch {
    return [];
  }
}
function saveDismissed(address: string, ids: readonly string[]) {
  try {
    window.localStorage.setItem(dismissedKey(address), JSON.stringify(ids));
  } catch {
    // Private mode: dismissed for this page only.
  }
}
const chargedYet = (holds: readonly HoldRecord[], id: string) =>
  holds.some((h) => h.id === id && h.captured > 0n);

function readClosedSeen(address: string): Readonly<Record<string, number>> {
  try {
    return parseClosedSeen(window.localStorage.getItem(closedSeenKey(address)));
  } catch {
    return {};
  }
}
function saveClosedSeen(address: string, seen: Readonly<Record<string, number>>) {
  try {
    window.localStorage.setItem(closedSeenKey(address), JSON.stringify(seen));
  } catch {
    // Private mode: the result card may show once more after a reload.
  }
}

function SignedIn({
  session,
  wallet,
  linked,
  opening,
  arrived,
  demoRecipient,
}: {
  session: WalletSession;
  wallet: Wallet;
  /** The request the page's link points to, if any. */
  linked: HoldRecord | null;
  /** The link's request is still being opened: no past result may stand in for it. */
  opening: boolean;
  /** The guest just signed in on this page (not a reload with a saved session). */
  arrived: boolean;
  demoRecipient: string | null;
}) {
  const t = useT();
  const backend = useHoldBackend();
  const mock = backend?.isMock ?? false;
  const chainSigner: ChainSigner = session.mode === "passkey" && !mock ? "passkey" : "mock";
  // One poll for holds, balances, open requests and sends (C-06, A2-45).
  const { snapshot, transfers, sending, lastSend, failedSend } = useWalletLive(
    session.address,
    HOLD_TOKEN,
  );
  const balances = snapshot.value?.balances ?? null;
  const mine = snapshot.value?.holds ?? [];
  // MOCK convenience: the mock shows every open request in this browser. A
  // real backend shows only the request the guest's link points to.
  const requests = snapshot.value?.requests ?? [];
  const [picked, setPicked] = useState<string | null>(null);
  // The approval's receipt, with the hold it belongs to.
  const [approval, setApproval] = useState<{ hold: string; receipt: ReceiptProps } | null>(null);
  // Saved per wallet, so a dismissed result stays dismissed after a reload (Android QA, 22 Dec).
  const [dismissed, setDismissedList] = useState<readonly string[]>(() =>
    readDismissed(session.address),
  );
  const dismiss = useCallback((ids: readonly string[]) => {
    setDismissedList((prev) =>
      ids.every((id) => prev.includes(id)) ? prev : addDismissed(prev, ids),
    );
  }, []);
  useEffect(() => {
    saveDismissed(session.address, dismissed);
  }, [session.address, dismissed]);
  // When this browser first saw each hold closed: a result is news for a while from then.
  const [seenAt, setSeenAt] = useState(() => readClosedSeen(session.address));
  useEffect(() => {
    saveClosedSeen(session.address, seenAt);
  }, [session.address, seenAt]);
  const sheetRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const receiptRef = useRef<HTMLDivElement>(null);
  const focusId = linked?.id ?? null;

  // Requests answered on this page leave at once, before the next snapshot drops them: a
  // second Decline or Approve on an answered request could only fail or prompt again.
  const [answered, setAnswered] = useState<ReadonlySet<string>>(() => new Set());
  const clock = useClockPast([...requests, ...(linked ? [linked] : [])].map((h) => h.expiresAt));
  // The request being approved. If its answer is lost (a timeout, a failed read after the hold
  // landed) the request still leaves the screen as soon as the chain shows the hold, taking any
  // error with it; the hold on chain is then the answer, so the receipt is shown from it
  // (Android QA round 2, 22 Dec: approved on chain, no "Held $200").
  const [approving, setApproving] = useState<Approving | null>(null);
  // Lost, and the chain read long enough after does not show it: it never happened.
  if (
    approving &&
    approving.lostAt !== null &&
    approvingAfter(approving.id, approving.lostAt, snapshot.updatedAt) === null
  )
    setApproving(null);
  // The page was reloaded meanwhile: the request says so, and the wait goes on. Not for one
  // answered here: its last read still says "pending", and waiting for it again brought the
  // dismissed receipt back (iPhone, 25 Dec).
  const underway = requests.find((h) => h.pending?.kind === "approve" && !answered.has(h.id));
  if (underway?.pending && !approving) {
    const again = approvingAfter(underway.id, underway.pending.at, snapshot.updatedAt);
    if (again) setApproving(again);
  }
  // A request that ran out leaves too, but never from under a passkey prompt already open.
  const over = (h: HoldRecord) => requestLeaves(h, clock, approving);
  const open = requests.filter((h) => !answered.has(h.id) && !over(h));
  const current =
    open.find((h) => h.id === picked) ?? open.find((h) => h.id === focusId) ?? open[0] ?? null;
  const others = open.filter((h) => h.id !== current?.id);
  const active = mine.filter((h) => h.status === "active");
  const closed = mine.filter((h) => h.ruleId !== null && CLOSED.has(h.status));
  // The fold stays once shown, so a removal's receipt inside it is still seen.
  const [closedSeen, setClosedSeen] = useState(false);
  if (closed.length > 0 && !closedSeen) setClosedSeen(true);
  const nowSeen = addClosedSeen(
    seenAt,
    closed.map((h) => h.id),
    snapshot.updatedAt ?? 0,
  );
  if (nowSeen !== seenAt) setSeenAt(nowSeen);
  const [now] = useState(() => Date.now());
  // The faucet's note, with the balance when it was said: it goes once the money is in.
  const [said, setSaid] = useState<{ text: string; total: bigint | null } | null>(null);
  if ((said?.text ?? null) !== wallet.notice)
    setSaid(wallet.notice ? { text: wallet.notice, total: balances?.total ?? null } : null);
  const notice =
    said && noticeStillNews(wallet.dripped, said.total, balances?.total ?? null) ? said.text : null;
  // A2-25: a closed request this wallet answered is already under its holds and history; the
  // card is only for a link this wallet has no part in.
  const linkClosed =
    snapshot.loaded &&
    linked !== null &&
    (over(linked)
      ? !answered.has(linked.id)
      : linked.status !== "requested" && !requests.some((h) => h.id === linked.id)) &&
    !mine.some((h) => h.id === linked.id)
      ? linked
      : null;
  // One current state: once the approved hold is charged, released or ended, its result card
  // says what happened, so the approval's receipt goes away (owner's iPhone, 22 Dec).
  const landed =
    approving && approval?.hold !== approving.id
      ? mine.find((h) => h.id === approving.id && h.status === "active")
      : undefined;
  if (landed) {
    setApproving(null);
    setApproval({ hold: landed.id, receipt: approvedReceipt(landed, mock) });
  }
  // A receipt shown before its hash was known gains the link once a read has it (live, 22 Dec).
  const hashed =
    approval?.receipt.kind === "approve" && !approval.receipt.txHash && !mock
      ? mine.find((h) => h.id === approval.hold && approvalTx(h) !== null)
      : undefined;
  if (approval && hashed) {
    setApproval({ ...approval, receipt: { ...approval.receipt, txHash: approvalTx(hashed) } });
  }
  // The same once part of it is charged: "Nothing was sent" is over then (Android test, 24 Dec).
  const receipt =
    approval && !closed.some((h) => h.id === approval.hold) && !chargedYet(mine, approval.hold)
      ? approval.receipt
      : null;
  // Exactly one current state (Android QA, 22 Dec): the receipt, the request, a closed link's
  // card, or the latest result; never two of them stacked.
  const shown = pickCurrent({
    receipt: receipt !== null,
    request: current !== null,
    closedLink: linkClosed !== null,
    // A link that is opening, or opened but not yet in the wallet's read (live, 22 Dec).
    opening:
      opening ||
      (linked?.status === "requested" &&
        Date.parse(linked.expiresAt) > now &&
        !answered.has(linked.id) &&
        !requests.some((h) => h.id === linked.id) &&
        !mine.some((h) => h.id === linked.id)),
    results: closed.map((h) => ({
      id: h.id,
      closedAt: closedAt(h),
      seenAt: seenAt[h.id] ?? null,
    })),
    dismissed: new Set(dismissed),
    now,
  });
  const outcome = shown.kind === "receipt" ? receipt : null;
  const request = shown.request ? current : null;
  const result = shown.result === null ? null : (closed.find((h) => h.id === shown.result) ?? null);
  // A new request replaces every past result: they live in History and Closed holds from now on.
  const replaced = current ? closed.filter((h) => !dismissed.includes(h.id)).map((h) => h.id) : [];
  if (replaced.length > 0) dismiss(replaced);
  const slots = slotsNote(active.length + closed.length, MAX_HOLDS_PER_ACCOUNT, t);
  // The guided demo follows one real hold; its status says whose turn it is.
  const storyId = useStoryHold();
  // A link to another hold is not the story's: a half-finished demo must not label it. And a
  // refused story stays on its own link only, not over the wallet's daily use.
  const storyFound =
    storyId === null || (linked !== null && linked.id !== storyId)
      ? null
      : (mine.find((h) => h.id === storyId) ?? requests.find((h) => h.id === storyId) ?? null);
  const storyHold = storyFound?.status === "declined" && linked === null ? null : storyFound;
  // Run out before an answer: nothing was held, so back to the desk, as after a withdrawal.
  const storyStatus = storyHold && over(storyHold) ? "cancelled" : storyHold?.status;

  // A2-20: after sign-in the page starts at the top with focus on the request (or the page
  // title), not at the scroll offset of the button that was tapped.
  // Before the paint: after it, the page's buttons were drawn once at the old scroll offset, and a
  // tap in that moment missed them.
  const arrivalDone = useRef(!arrived);
  useLayoutEffect(() => {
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
      {storyStatus && <StoryGuestBar status={storyStatus} />}
      {outcome && (
        <div
          ref={receiptRef}
          tabIndex={-1}
          className={`gw-outcome ${styles.focusTarget}`}
          data-testid="wallet-receipt"
        >
          <Receipt {...outcome} onDismiss={() => setApproval(null)} mock={mock} announce={false} />
        </div>
      )}
      {request && (
        <div ref={sheetRef} tabIndex={-1} className="sheet-anchor">
          <Approval
            key={request.id}
            hold={request}
            wallet={wallet}
            chainSigner={chainSigner}
            free={balances?.available ?? null}
            funded={balances !== null && balances.total > 0n}
            total={balances?.total ?? null}
            active={active}
            readAt={snapshot.updatedAt}
            onStart={() => setApproving({ id: request.id, lostAt: null })}
            onFail={(lostAt) =>
              setApproving(approvingAfter(request.id, lostAt, snapshot.updatedAt))
            }
            onDone={(r) => {
              setApproving(null);
              setAnswered((prev) => new Set(prev).add(request.id));
              setApproval({ hold: request.id, receipt: r });
            }}
            titleRef={titleRef}
          />
        </div>
      )}
      {shown.kind === "closed-link" && linkClosed && <ClosedRequest hold={linkClosed} />}

      {others.length > 0 && (
        <section className="gw-card" aria-labelledby="others-title">
          <h2 id="others-title" className="gw-card-title">
            {t("Also waiting for you ({count})", { count: others.length })}
          </h2>
          <ul className="hold-list">
            {others.map((h) => (
              <li key={h.id} className="hold hold-compact">
                <div>
                  <p className="hold-ref">{h.merchantName}</p>
                  <p className="muted small">
                    {t("{amount} until {until}", {
                      amount: formatMoney(h.authorized),
                      until: when(h.expiresAt, { t }),
                    })}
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
                  {t("Review")}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {result && (
        <HoldResult
          key={result.id}
          hold={result}
          mock={mock}
          onDismiss={() => {
            dismiss([result.id]);
          }}
        />
      )}

      <WalletBalance
        balances={balances}
        active={active}
        loading={
          <span className={styles.totalSkeleton}>
            <span className="sr-only">{t("Loading")}</span>
          </span>
        }
      />
      {snapshot.error !== null && <Freshness updatedAt={snapshot.updatedAt} failed part="error" />}
      {notice && (
        <p className="success" data-testid="wallet-notice">
          {t.message(notice)}
        </p>
      )}
      <ActionError message={wallet.error && t.message(wallet.error)} />

      <section className="gw-holds" aria-labelledby="active-title">
        <h2 id="active-title" className="gw-section-title">
          {t("Active holds ({count})", { count: active.length })}
        </h2>
        {slots && (
          <p className="hint" data-testid="hold-slots">
            {slots}
          </p>
        )}
        {active.length === 0 ? (
          <p className="gw-empty">
            {t(
              "Nothing is held right now. A merchant shares a link or QR code when they need a hold.",
            )}
          </p>
        ) : (
          active.map((h) => <ActiveHold key={h.id} hold={h} namesake={hasNamesake(h, active)} />)
        )}
      </section>

      <section className="gw-more" aria-labelledby="more-title" data-testid="wallet-more">
        <h2 id="more-title" className="gw-section-title">
          {t("More")}
        </h2>
        <ul className="gw-more-list">
          {session.mode === "passkey" && balances !== null && balances.total > 0n && (
            <FaucetRow wallet={wallet} address={session.address} total={balances.total} />
          )}
          {session.mode === "passkey" && balances?.total === 0n && (
            <li className="gw-more-row">
              <div>
                <b>{t("Get test USDC")}</b>
                <small>{t("Free test money from the testnet faucet, once per wallet.")}</small>
              </div>
              <button
                className="btn"
                onClick={() => wallet.drip()}
                disabled={wallet.busy !== null || wallet.dripped}
              >
                {t(
                  wallet.busy === "drip"
                    ? "Asking the faucet…"
                    : wallet.dripped
                      ? "Test USDC sent"
                      : "Get test USDC",
                )}
              </button>
            </li>
          )}
          <li className="gw-more-send">
            <SendPanel
              signer={wallet.signer}
              chainSigner={chainSigner}
              free={balances?.available ?? null}
              active={active}
              transfers={transfers}
              sending={sending}
              lastSend={lastSend}
              failedSend={failedSend}
              onFailedSendSeen={() => backend?.forgetSend(session.address)}
              demoRecipient={demoRecipient}
            />
          </li>
          <li>
            <details className="gw-fold" data-testid="history-fold">
              <summary>
                <b>{t("History")}</b>
                <small>{t("Every hold, charge, release and send.")}</small>
              </summary>
              <WalletHistory holds={mine} transfers={transfers} mock={mock} />
            </details>
          </li>
          {closedSeen && (
            <li>
              <details className="gw-fold" data-testid="closed-fold">
                <summary>
                  <b>{t("Closed holds ({count})", { count: closed.length })}</b>
                  <small>{t("Holds that were charged or ended. Remove them to make room.")}</small>
                </summary>
                <ClosedHolds closed={closed} signer={wallet.signer} chainSigner={chainSigner} />
              </details>
            </li>
          )}
          <li>
            {/* The wallet's address and exact balance, out of the main flow. */}
            <details className="gw-fold" data-testid="account-details">
              <summary>
                <b>{t("Wallet details")}</b>
                <small>{t("Address, exact balance and how fresh it is.")}</small>
              </summary>
              <div className="account-detail">
                <p className="gw-kind">
                  {session.mode === "passkey" ? (
                    t("Passkey wallet on Stellar testnet")
                  ) : (
                    <>
                      <MockBadge title={t("Demo wallet: made-up address, cannot sign")} />{" "}
                      {t("Demo wallet")}
                    </>
                  )}
                </p>
                <Address value={session.address} />
                {balances && (
                  <p className="muted small">
                    {t(
                      session.mode === "passkey"
                        ? "Exact balance: {amount} test USDC on Stellar testnet"
                        : "Exact balance: {amount} USDC (demo)",
                      { amount: t.number(formatUsdc(balances.total)) },
                    )}
                  </p>
                )}
                <Freshness updatedAt={snapshot.updatedAt} failed={false} part="time" />
              </div>
            </details>
          </li>
          <li className="gw-more-row">
            <div>
              <b>{t("Sign out")}</b>
              <small>
                {t("Your passkey stays on this device. Open the wallet again any time.")}
              </small>
            </div>
            <button className="btn btn-ghost" onClick={wallet.disconnect}>
              {t("Sign out")}
            </button>
          </li>
        </ul>
      </section>
      {storyStatus && <StoryGuestFoot status={storyStatus} />}
    </>
  );
}

/** When this browser last asked the relay to top this wallet up (the relay keeps the real rule). */
const topUpKey = (address: string) => `arrha.wallet.topup.${address}`;
function lastTopUp(address: string): number | null {
  try {
    const v = Number(window.localStorage.getItem(topUpKey(address)));
    return Number.isFinite(v) && v > 0 ? v : null;
  } catch {
    return null;
  }
}
function markTopUp(address: string) {
  try {
    window.localStorage.setItem(topUpKey(address), String(Date.now()));
  } catch {
    // Private mode: the relay still refuses a second top-up within 6 h.
  }
}

/**
 * More > Test USDC for a funded passkey wallet: the top-up rule, when the next top-up is, or a
 * top-up now (Android QA round 2, 22 Dec: it still said "The faucet serves each wallet once").
 */
function FaucetRow({ wallet, address, total }: { wallet: Wallet; address: string; total: bigint }) {
  const t = useT();
  const [now] = useState(() => Date.now());
  const [asked, setAsked] = useState(false);
  const last = lastTopUp(address);
  const next = last !== null && !canTopUp(total, last, now) ? last + TOP_UP_EVERY_MS : null;
  const row = faucetRowText(
    total,
    next !== null && total < TOP_UP_BELOW ? when(new Date(next).toISOString(), { t }) : null,
    t,
  );
  const sent = asked && wallet.dripped;
  return (
    <li className="gw-more-row" data-testid="faucet-had">
      <div>
        <b>{t("Test USDC")}</b>
        <small>{sent ? t("Test dollars are on their way.") : row.line}</small>
      </div>
      {row.offer && !sent && (
        <button
          className="btn"
          onClick={() => {
            setAsked(true);
            wallet.drip(() => markTopUp(address));
          }}
          disabled={wallet.busy !== null}
        >
          {t(wallet.busy === "drip" ? "Asking the faucet…" : "Top up")}
        </button>
      )}
    </li>
  );
}

/** One request: the card, its sticky actions, and the approval sheet (audit W-02, phase 2). */
function Approval({
  hold,
  wallet,
  chainSigner,
  free,
  funded,
  total,
  active,
  readAt,
  onDone,
  onStart,
  onFail,
  titleRef,
}: {
  hold: HoldRecord;
  wallet: Wallet;
  chainSigner: ChainSigner;
  free: bigint | null;
  /** The wallet holds test USDC: the faucet served it already. */
  funded: boolean;
  /** Everything in the wallet, free and on hold: below $200 the relay may top it up. */
  total: bigint | null;
  /** The wallet's other holds: they may occupy the money this request needs. */
  active: HoldRecord[];
  /** When the chain was last read (ms): it settles an approval whose answer was lost. */
  readAt: number | null;
  onDone: (r: ReceiptProps) => void;
  /** The guest asked to approve this request (before the passkey). */
  onStart: () => void;
  /** It ended without an approval; the time when nobody knows yet whether it was sent. */
  onFail: (lostAt: number | null) => void;
  titleRef: Ref<HTMLHeadingElement>;
}) {
  const t = useT();
  const backend = useHoldBackend();
  const mock = backend?.isMock ?? false;
  const { state, run } = useChainAction();
  const [sheetOpen, setSheetOpen] = useState(false);
  const [declining, setDeclining] = useState(false);
  // Kept as it was thrown and worded where it is shown: it follows the reader's language.
  const [declineError, setDeclineError] = useState<{ thrown: unknown } | null>(null);
  const [askedFaucet, setAskedFaucet] = useState(false);
  const approvedTx = (rec: HoldRecord) => (mock ? null : approvalTx(rec));

  const approve = () => {
    setDeclineError(null);
    onStart();
    void run(
      async (track) => {
        const b = requireBackend(backend);
        const s = await wallet.signer();
        if (!s) throw new Error(msg("Open your wallet first"));
        return b.approveHold(hold.id, track(s));
      },
      {
        arri: { kind: "approve", signer: chainSigner },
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
      } else onFail(out.pending ? Date.now() : null);
    });
  };

  // Its answer was lost: nothing may ask again until the chain has shown it or ruled it out.
  const lost = state.failure?.pending === true;
  // After a reload, or from another tab, the request itself says that one is on its way.
  const settled = lost && settledBy(state.failedOn ?? 0, readAt);
  const checking = (lost && !settled) || hold.pending !== undefined;
  const chain = settled ? settledState(state, t) : state;

  const decline = () => {
    setDeclining(true);
    setDeclineError(null);
    (async () => {
      const b = requireBackend(backend);
      const s = await wallet.signer();
      if (!s) throw new Error(msg("Open your wallet first"));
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
        if (!wallet.reportStale(e)) setDeclineError({ thrown: e });
      },
    );
  };

  // A2-23: the faucet is offered only while it can still help. It serves a wallet once, so
  // after it sent or refused (also after a reload, when the relay refuses a second drip) the
  // honest next step is to decline or ask for less, not a button that can only fail.
  const faucetFailed = askedFaucet && wallet.busy === null && !wallet.dripped;
  const address = wallet.session?.address ?? "";
  const [now] = useState(() => Date.now());
  const onHold = total !== null && free !== null && total > free ? total - free : 0n;
  const way = shortfallWay({
    ...(onHold > 0n && total !== null
      ? {
          onHold: {
            covers: total >= hold.authorized,
            topUpCovers: TOP_UP_TO - onHold >= hold.authorized,
          },
        }
      : {}),
    onChain: !mock,
    passkey: wallet.session?.mode === "passkey",
    dripped: wallet.dripped,
    faucetFailed,
    funded,
    canTopUp: canTopUp(total, lastTopUp(address), now),
    arriving: askedFaucet && wallet.dripped,
    asking: askedFaucet && wallet.busy === "drip",
  });
  const freeAt = free === null ? null : freeAgainAt(active, free, hold.authorized);
  const inTime = freeAt !== null && Date.parse(freeAt) < Date.parse(hold.expiresAt);
  const shortfall =
    free !== null && hasShortfall(state.step, free, hold.authorized)
      ? shortfallText(free, hold.authorized, hold.merchantName, way, t, {
          amount: onHold,
          until: inTime ? when(freeAt, { t }) : null,
          newWallet: !mock,
        })
      : null;
  const topUp =
    shortfall !== null && way === "arriving"
      ? { label: t("Test dollars on their way…"), busy: false, done: true, run: () => undefined }
      : shortfall !== null && (way === "faucet" || way === "topup")
        ? {
            label: t(
              wallet.busy === "drip"
                ? "Asking the faucet…"
                : way === "topup"
                  ? "Top up test dollars"
                  : "Get test USDC",
            ),
            busy: wallet.busy !== null,
            done: false,
            run: () => {
              setAskedFaucet(true);
              wallet.drip(way === "topup" ? () => markTopUp(address) : undefined);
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
          checking={checking}
          onReview={() => setSheetOpen(true)}
          onDecline={decline}
        />
        <ActionError message={declineError && declineFailure(declineError.thrown, t)} />
      </RequestCard>
      <ApprovalSheet
        hold={hold}
        onChain={!mock}
        open={sheetOpen}
        onClose={closeSheet}
        chain={chain}
        checking={checking}
        signer={chainSigner}
        mock={mock}
        onApprove={approve}
        shortfall={shortfall}
        topUp={topUp}
      />
    </>
  );
}
