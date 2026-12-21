"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import { PhoneQrDetails } from "@/components/beta/phone-qr";
import { FlowSteps, type FlowStep } from "@/components/flow-steps/flow-steps";
import { ActionError, Address, MockBanner, useAnnounce } from "@/components/ui";
import { formatUsdc, type HoldRecord } from "@/lib/arrha";
import { config } from "@/lib/arrha/config";
import { useHoldList } from "@/lib/arrha/react";
import { FYSTACK_ON } from "@/lib/fystack/settlements";
import { isOpen, mergeDeskHolds } from "@/lib/merchant/desk";
import { type MerchantState, useMerchant } from "@/lib/merchant/use-merchant";
import { useHoldBackend } from "@/lib/arrha/react";
import styles from "./desk.module.css";
import { FystackSettlement } from "./fystack-settlement";
import { ClosedRow, type DeskReceipt, OpenRow } from "./hold-rows";
import { NewRequest } from "./new-request";
import { ShareCard } from "./share-card";

/** Testnet only: preload hints for the chain code (see chain-preload.tsx). */
const ChainPreload = dynamic(() => import("./chain-preload"));

/** Closed holds shown before "Show all". */
const CLOSED_PREVIEW = 5;

/** The current time, ticking every `ms`, for "time left" labels. */
function useNow(ms: number): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), ms);
    return () => window.clearInterval(t);
  }, [ms]);
  return now;
}

/** Where the hold the desk is working on stands, as one of the four beta steps. */
function stepOf(h: HoldRecord | null): FlowStep {
  if (!h) return 0;
  if (h.status === "requested") return 1;
  if (h.status === "active") return 2;
  if (h.status === "captured" || h.status === "released" || h.status === "expired") return 3;
  return 0;
}

/**
 * The merchant front desk: a first-run setup on testnet, then two columns. Left: the new request,
 * or the share card while one is being shown. Right: live open holds, then closed ones.
 */
export function MerchantConsole() {
  const backend = useHoldBackend();
  const merchant = useMerchant();
  const announce = useAnnounce();
  const isMock = backend?.isMock === true;
  const ready = merchant.kind === "mock" || merchant.ready === true;
  const address = merchant.address && ready ? merchant.address : null;

  const chain = useHoldList(address ? { merchant: address } : null);
  // Requests kept in this browser, listed at once while the chain scan catches up (M-01).
  const local = useHoldList(address ? {} : null);
  const holds = address ? mergeDeskHolds(chain.value, local.value, address) : [];
  const open = holds.filter(isOpen);
  const closed = holds.filter((h) => !isOpen(h));

  const [shared, setShared] = useState<HoldRecord | null>(null);
  // The share card follows the live record, so it can say when the guest approved.
  const sharedLive = shared ? (holds.find((h) => h.id === shared.id) ?? shared) : null;
  const [receipts, setReceipts] = useState<Record<string, DeskReceipt>>({});
  const [focusReceipt, setFocusReceipt] = useState<string | null>(null);
  const [showAllClosed, setShowAllClosed] = useState(false);
  const now = useNow(30_000);

  const addReceipt = useCallback((id: string, r: DeskReceipt) => {
    setReceipts((all) => ({ ...all, [id]: r }));
    setFocusReceipt(id);
  }, []);
  const dismissReceipt = useCallback((id: string) => {
    setReceipts((all) => Object.fromEntries(Object.entries(all).filter(([k]) => k !== id)));
  }, []);

  // Announce guest approvals once, as they arrive (G-06).
  const seen = useRef<Map<string, string>>(new Map());
  const statusKey = holds.map((h) => `${h.id}:${h.status}`).join("|");
  useEffect(() => {
    const prev = seen.current;
    const next = new Map<string, string>();
    for (const h of holds) {
      next.set(h.id, h.status);
      if (prev.get(h.id) === "requested" && h.status === "active") {
        announce(
          `${h.reference || "A request"}: the guest approved ${formatUsdc(h.authorized)} USDC.`,
        );
      }
    }
    seen.current = next;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusKey]);

  const listError = chain.error ?? local.error;
  const listLoading = address !== null && !chain.loaded && holds.length === 0;
  // The hold on screen: the one being shown to a guest, else the newest open one.
  const focusHold = sharedLive ?? open[0] ?? null;
  const closedShown = showAllClosed ? closed : closed.slice(0, CLOSED_PREVIEW);

  const leftColumn = (
    <div className={styles.left}>
      {sharedLive && (
        <ShareCard key={sharedLive.id} hold={sharedLive} onDone={() => setShared(null)} />
      )}
      {/* Kept mounted while the share card shows, so its fields survive "Done". */}
      {address && merchant.signer && (
        <NewRequest merchant={address} onCreated={setShared} hidden={sharedLive !== null} />
      )}
      {/* Off unless NEXT_PUBLIC_ARRHA_FYSTACK=on (Build Your Bridge, docs/fystack.md). */}
      {FYSTACK_ON && address && <FystackSettlement merchant={merchant} isMock={isMock} />}
    </div>
  );
  const rightColumn = (
    <div className={styles.right}>
      <section className={styles.panel} aria-labelledby="open-title">
        <header className={styles.panelHead}>
          <h2 id="open-title" tabIndex={-1} className={styles.focusTarget}>
            Open holds <span className={styles.count}>{open.length}</span>
          </h2>
          {chain.loaded && !listError && (
            <span className={styles.live}>Live · checks every 15 s</span>
          )}
        </header>
        {listError && (
          <p className={styles.stale}>
            Could not refresh from Stellar testnet: {listError} The list may be out of date; it
            retries every 15 s.
          </p>
        )}
        {listLoading ? (
          <p className={styles.loading}>Reading this desk&rsquo;s holds from Stellar testnet…</p>
        ) : open.length === 0 ? (
          holds.length === 0 ? (
            <HowItWorks />
          ) : (
            <p className={styles.empty}>
              No open holds. New requests appear here as soon as you create them.
            </p>
          )
        ) : (
          <ul className={styles.list}>
            {open.map((h) => (
              <OpenRow
                key={h.id}
                hold={h}
                now={now}
                isMock={isMock}
                signer={merchant.signer}
                onShare={() => setShared(h)}
                receipt={receipts[h.id] ?? null}
                focusReceipt={focusReceipt === h.id}
                onReceipt={(r) => addReceipt(h.id, r)}
                onDismiss={() => dismissReceipt(h.id)}
              />
            ))}
          </ul>
        )}
      </section>

      {closed.length > 0 && (
        <section className={styles.panel} aria-labelledby="closed-title">
          <header className={styles.panelHead}>
            <h2 id="closed-title">
              Closed <span className={styles.count}>{closed.length}</span>
            </h2>
          </header>
          <ul className={styles.list}>
            {closedShown.map((h) => (
              <ClosedRow
                key={h.id}
                hold={h}
                isMock={isMock}
                receipt={receipts[h.id] ?? null}
                focusReceipt={focusReceipt === h.id}
                onDismiss={() => dismissReceipt(h.id)}
              />
            ))}
          </ul>
          {closed.length > CLOSED_PREVIEW && (
            <button
              type="button"
              className={`btn btn-ghost ${styles.more}`}
              onClick={() => setShowAllClosed((v) => !v)}
              aria-expanded={showAllClosed}
            >
              {showAllClosed ? "Show fewer" : `Show all ${closed.length}`}
            </button>
          )}
        </section>
      )}
    </div>
  );

  return (
    <div className={styles.desk}>
      {config.backend === "smart-account" && <ChainPreload />}
      <header className={styles.head}>
        <div>
          <h1>Front desk</h1>
          <p className={styles.lede}>
            Ask for a hold, the guest approves with Face ID, then charge the real amount.
          </p>
        </div>
        <DeskAccount merchant={merchant} />
      </header>

      {/* From the build's config, so the server renders it too and nothing shifts on load (A2-34). */}
      {config.backend === "mock" && <MockBanner />}

      {merchant.kind === "testnet" && merchant.ready !== true ? (
        <FirstRun merchant={merchant} />
      ) : (
        <>
          {/* On a phone the request form comes first, so a skip link leads to the holds (A2-38).
              The DOM order never changes: moving a column could take focus out of a field the
              merchant is typing in. Always rendered on narrow screens, so nothing shifts when a
              hold appears; only its count changes. */}
          <a href="#open-title" className={styles.skipToHolds} data-testid="skip-to-holds">
            Go to open holds{open.length > 0 ? ` (${String(open.length)})` : ""}
          </a>
          <FlowSteps
            current={stepOf(focusHold)}
            label={focusHold?.reference ? `${focusHold.reference}: progress` : "Progress"}
            className={styles.steps}
          />
          <div className={styles.columns}>
            {leftColumn}
            {rightColumn}
          </div>
          {/* The visitor's own phone hand-off, folded so it never competes with the guest's QR. */}
          <PhoneQrDetails />
        </>
      )}
    </div>
  );
}

/** Where captures are paid. The top bar already says Testnet (M-07: no second badge). */
function DeskAccount({ merchant }: { merchant: MerchantState }) {
  if (merchant.kind !== "testnet" || merchant.ready !== true || !merchant.address) return null;
  return (
    <div className={styles.account}>
      <span className={styles.accountAddr} data-testid="desk-address">
        Captures are paid to <Address value={merchant.address} />
      </span>
      <span className={styles.accountAddr} data-testid="desk-key-note">
        Demo desk key: this tab only. Closing the tab starts a new demo desk.
      </span>
    </div>
  );
}

/** First run on testnet: one step that makes the desk able to receive USDC (M-07). */
function FirstRun({ merchant }: { merchant: Extract<MerchantState, { kind: "testnet" }> }) {
  const checking = merchant.ready === null && !merchant.error;
  return (
    <section className={styles.firstRun} aria-labelledby="setup-title">
      <h2 id="setup-title">Set up this front desk</h2>
      {checking ? (
        <p className={styles.formNote}>Checking this desk&rsquo;s testnet account…</p>
      ) : (
        <>
          <p className={styles.firstRunText}>
            The desk gets its own Stellar testnet account. Setting it up funds it with test XLM and
            lets it receive test USDC, so captures have somewhere to land. It takes about 10 seconds
            and uses no real money.
          </p>
          <p className={styles.formNote} data-testid="desk-key-note">
            Its demo key lasts only for this tab. Closing the tab starts a new demo desk.
          </p>
          {merchant.address && (
            <p className={styles.firstRunAddr}>
              Desk account <Address value={merchant.address} />
            </p>
          )}
          <button
            className="btn btn-primary"
            onClick={merchant.setup}
            disabled={merchant.settingUp || !merchant.address}
          >
            {merchant.settingUp ? "Setting up on testnet…" : "Set up the front desk"}
          </button>
          {merchant.settingUp && (
            <p className={styles.formNote}>
              Funding the account and adding USDC on Stellar testnet…
            </p>
          )}
          <ActionError
            message={
              merchant.error
                ? `${merchant.error} No real money is involved. Try again in a few seconds; the testnet faucet is sometimes slow.`
                : null
            }
          />
        </>
      )}
    </section>
  );
}

/** Shown in the holds column until the first hold exists (M-08). */
function HowItWorks() {
  return (
    <div className={styles.how}>
      <p className={styles.howLead}>No holds yet. Your first request will appear here.</p>
      <ol className={styles.howSteps}>
        <li>Enter the deposit and how long to hold it.</li>
        <li>The guest scans the QR and approves with Face ID. The money stays in their wallet.</li>
        <li>At checkout, charge what was used.</li>
        <li>The rest is free again for the guest when you close the hold, or when it ends.</li>
      </ol>
    </div>
  );
}
