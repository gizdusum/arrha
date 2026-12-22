"use client";

import Link from "next/link";
import QRCode from "qrcode";
import Image from "next/image";
import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { Arri } from "@/components/arri/arri";
import { beginArriWork } from "@/components/arri/arri-work";
import { ARRI_STAGE } from "@/components/arri/arri-work-ghost";
import { PhoneIcon, RoleBadge, StoryBar } from "@/components/story/story-bar";
import {
  ActionError,
  MockBanner,
  ProofLink,
  TestUsdcNote,
  errorText,
  formatEnds,
  formatTime,
  useAnnounce,
} from "@/components/ui";
import { requireBackend } from "@/components/use-action";
import { HOLD_TOKEN, HoldError, formatMoney, parseUsdc, type HoldRecord } from "@/lib/arrha";
import { config } from "@/lib/arrha/config";
import { useHoldBackend } from "@/lib/arrha/react";
import { useGuestLinkPass, withGuestPass } from "@/lib/beta/use-guest-link-pass";
import { useMerchant } from "@/lib/merchant/use-merchant";
import {
  EXPIRY_ENDING_MS,
  STEP_TEXT,
  STORY_AMOUNT,
  STORY_CHARGE,
  STORY_OVERCHARGE,
  deskView,
  newStory,
  type StoryEnding,
  type StoryState,
  type StoryView,
} from "@/lib/story/story";
import { saveStory, useStory } from "@/lib/story/story-store";
import { Reassure, Timeline } from "@/app/(app)/wallet/hold-story";
import { countdownText, holdTimeline } from "@/app/(app)/wallet/wallet-copy";

const noSubscribe = () => () => undefined;
const HOUR = 3_600_000;
const usd = (n: number) => parseUsdc(String(n));

/** The story's hold, read every 3 s while the page is visible, and at once on any change. */
function useStoryHoldLive(id: string | null): { hold: HoldRecord | null; error: string | null } {
  const backend = useHoldBackend();
  const [state, setState] = useState<{
    id: string | null;
    hold: HoldRecord | null;
    error: string | null;
  }>({ id: null, hold: null, error: null });
  useEffect(() => {
    if (!backend || !id) return;
    let live = true;
    const load = () => {
      if (document.hidden) return;
      backend.getHold(id).then(
        (h) => {
          if (live) setState({ id, hold: h, error: null });
        },
        (e: unknown) => {
          if (live) setState((s) => ({ ...s, id, error: errorText(e) }));
        },
      );
    };
    load();
    const t = window.setInterval(load, 3_000);
    const off = backend.subscribe(load);
    document.addEventListener("visibilitychange", load);
    return () => {
      live = false;
      window.clearInterval(t);
      off();
      document.removeEventListener("visibilitychange", load);
    };
  }, [backend, id]);
  return state.id === id ? { hold: state.hold, error: state.error } : { hold: null, error: null };
}

/** The clock, every 15 s, for the time left on a hold. */
function useClock(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(t);
  }, []);
  return now;
}

function useWide(): boolean {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia("(min-width: 1024px)");
      m.addEventListener("change", cb);
      return () => m.removeEventListener("change", cb);
    },
    () => window.matchMedia("(min-width: 1024px)").matches,
    () => false,
  );
}

function Status({
  tone,
  title,
  sub,
  testId,
}: {
  tone: "ok" | "wait" | "no" | "exp";
  title: string;
  sub?: string | undefined;
  testId?: string;
}) {
  return (
    <div className={`demo-status demo-status-${tone}`} data-testid={testId}>
      <span className="demo-status-dot" aria-hidden="true" />
      <p>
        <b>{title}</b>
        {sub && <span>{sub}</span>}
      </p>
    </div>
  );
}

/** The DEMO ONLY box: clearly marked, never mistaken for the desk's real controls. */
function DemoBox({ children, note }: { children: React.ReactNode; note?: string }) {
  return (
    <div className="demo-box" role="group" aria-label="Demo only shortcuts" data-testid="demo-box">
      <p className="demo-box-label">Demo only{note && <span> {note}</span>}</p>
      <div className="demo-chips">{children}</div>
    </div>
  );
}

/** The wallet link for a second phone: the QR and the link with its beta guest pass. */
function SecondPhone({ hold, query }: { hold: HoldRecord; query: string }) {
  const origin = useSyncExternalStore(
    noSubscribe,
    () => window.location.origin,
    () => "",
  );
  const pass = useGuestLinkPass(hold.id, hold.expiresAt);
  const link = origin && pass !== undefined ? withGuestPass(`${origin}/wallet?${query}`, pass) : "";
  const [qr, setQr] = useState<string | null>(null);
  useEffect(() => {
    if (!link) return;
    QRCode.toDataURL(link, {
      margin: 4,
      width: 480,
      errorCorrectionLevel: "L",
      color: { dark: "#0a0a0a", light: "#ffffff" },
    }).then(setQr, () => setQr(null));
  }, [link]);
  return (
    <div className="demo-qr" data-testid="story-qr" data-url={link}>
      {qr ? (
        <Image src={qr} alt="QR code of the guest's link" width={160} height={160} unoptimized />
      ) : (
        <span className="demo-qr-wait" aria-hidden="true" />
      )}
      <p className="small">
        Scan it with a second phone to be the guest there. This screen updates when they approve.
      </p>
    </div>
  );
}

type ChargeRun =
  | { kind: "idle" }
  | { kind: "confirm"; amount: bigint }
  | { kind: "running"; amount: bigint }
  | { kind: "refused"; amount: bigint; error: string; moved: bigint | null }
  | { kind: "failed"; amount: bigint; error: string; moved: bigint | null };

/**
 * The guided demo's front desk (beta UX phase 2): one story with Hotel Galata, Room 204, a $200
 * hold, a $140 charge and $60 back. Every step is the real flow: the request is a real request,
 * the guest approves it with their own passkey in the real wallet, and the charge is a real
 * capture the network checks. On a wide screen the guest's phone sits beside the desk, showing
 * the real wallet in a frame.
 */
export function StoryDesk() {
  const backend = useHoldBackend();
  const merchant = useMerchant();
  const announce = useAnnounce();
  const story = useStory();
  const wide = useWide();
  const isMock = backend?.isMock === true;
  const { hold, error: readError } = useStoryHoldLive(story?.holdId ?? null);
  const view = deskView(story, hold?.status ?? null);
  const headRef = useRef<HTMLHeadingElement>(null);

  // Each new screen is announced and takes focus at its heading.
  const screen = view.screen;
  const shownScreen = useRef(screen);
  useEffect(() => {
    if (shownScreen.current === screen) return;
    shownScreen.current = screen;
    headRef.current?.focus({ preventScroll: true });
    window.scrollTo({ top: 0 });
  }, [screen]);

  const start = (ending: StoryEnding) => saveStory(newStory(ending));
  // Side by side, whose turn it is: while the desk waits, the guest acts on the phone beside it.
  const turn = wide ? wideTurn(view) : view;

  return (
    <div className={`demo ${wide ? "demo-wide" : ""}`} data-testid="story" data-screen={screen}>
      {config.backend === "mock" && <MockBanner />}
      {wide ? (
        <WideSteps view={turn} />
      ) : (
        view.step >= 1 &&
        view.step <= 4 && <StoryBar step={view.step as 1 | 2 | 3 | 4} role={view.role} />
      )}
      <div className="demo-main">
        <section
          className={`demo-panel ${turn.role === "desk" || turn.step === 0 || turn.step === 5 ? "demo-panel-on" : ""}`}
          aria-labelledby="demo-title"
          {...(wide ? ARRI_STAGE : {})}
        >
          {wide && (
            <div className="demo-panel-head">
              <RoleBadge role="desk" />
              {turn.role === "desk" && turn.step > 0 && turn.step < 5 && (
                <span className="demo-turn">Your turn</span>
              )}
            </div>
          )}
          <DeskScreen
            view={view}
            story={story}
            hold={hold}
            readError={readError}
            merchant={merchant}
            isMock={isMock}
            wide={wide}
            headRef={headRef}
            onStart={start}
            announce={announce}
          />
        </section>
        {wide && <PhoneFrame story={story} view={turn} hold={hold} />}
      </div>
    </div>
  );
}

function wideTurn(view: StoryView): StoryView {
  if (view.screen === "waiting") return { ...view, step: 2, role: "guest" };
  if (view.screen === "charged" || view.screen === "expired") {
    return { ...view, step: 4, role: "guest" };
  }
  return view;
}

function WideSteps({ view }: { view: StoryView }) {
  return (
    <ol className="demo-steps" aria-label="Guided demo steps">
      {([1, 2, 3, 4] as const).map((n) => {
        const role = n === 1 || n === 3 ? "desk" : "guest";
        const cls = n < view.step ? "done" : n === view.step ? `cur ${role}` : "";
        return (
          <li key={n} className={cls} aria-current={n === view.step ? "step" : undefined}>
            <span className="n" aria-hidden="true">
              {n}
            </span>
            {STEP_TEXT[n]}
          </li>
        );
      })}
    </ol>
  );
}

/** The guest's phone beside the desk: the real wallet in a frame, once there is a request. */
function PhoneFrame({
  story,
  view,
  hold,
}: {
  story: StoryState | null;
  view: StoryView;
  hold: HoldRecord | null;
}) {
  const guestTurn = view.step === 2 || view.step === 4;
  const src = story?.query && hold ? `/wallet?${story.query}` : null;
  return (
    <div className={`demo-phone-col ${guestTurn ? "demo-phone-on" : ""}`}>
      <div className="demo-panel-head">
        <RoleBadge role="guest" />
        {guestTurn && <span className="demo-turn demo-turn-guest">Your turn</span>}
      </div>
      <div className="demo-phone">
        {src ? (
          <iframe
            src={src}
            title="The guest's phone: the Arrha wallet"
            className="demo-phone-screen"
            allow="publickey-credentials-get; publickey-credentials-create"
            data-testid="story-phone"
          />
        ) : (
          <div className="demo-phone-screen demo-phone-empty">
            <Arri state="idle" size={96} />
            <p>
              <b>The guest&apos;s phone</b>
              The hotel&apos;s request shows up here first. No wallet needed yet.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

function DeskScreen({
  view,
  story,
  hold,
  readError,
  merchant,
  isMock,
  wide,
  headRef,
  onStart,
  announce,
}: {
  view: StoryView;
  story: StoryState | null;
  hold: HoldRecord | null;
  readError: string | null;
  merchant: ReturnType<typeof useMerchant>;
  isMock: boolean;
  wide: boolean;
  headRef: React.Ref<HTMLHeadingElement>;
  onStart: (e: StoryEnding) => void;
  announce: (s: string) => void;
}) {
  const backend = useHoldBackend();
  const [busy, setBusy] = useState<"setup" | "send" | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [qr, setQr] = useState(false);
  const now = useClock();
  const amount = story?.ending === "expiry" ? STORY_AMOUNT / 2 : STORY_AMOUNT;

  // A fresh tab has a new desk key (sessionStorage) with no test account yet: the demo sets it up
  // right here, in the same tap, instead of sending the judge to the desk page (docs/sealed-fixes.md).
  const deskKey = merchant.address;
  const ask = () => {
    if (!story || !deskKey) return;
    setFailure(null);
    const ms = story.ending === "expiry" ? EXPIRY_ENDING_MS : HOUR;
    const needsSetup = merchant.kind === "testnet" && merchant.ready !== true;
    let arri = beginArriWork(needsSetup ? "setup" : "request");
    const setUp = needsSetup ? (setBusy("setup"), merchant.ensureReady()) : Promise.resolve();
    setUp
      .then(() => {
        setBusy("send");
        if (needsSetup) {
          arri.stop();
          arri = beginArriWork("request");
        }
        return requireBackend(backend).createHoldRequest({
          merchant: deskKey,
          token: HOLD_TOKEN,
          merchantName: "Hotel Galata, front desk",
          reference: "Room 204",
          amount: usd(amount),
          expiresAt: new Date(Date.now() + ms),
        });
      })
      .then(
        (h) => {
          const b = requireBackend(backend);
          arri.done();
          saveStory({ ...story, holdId: h.id, query: b.shareQuery(h) });
          announce(`Request sent to Room 204 for ${formatMoney(h.authorized)}.`);
        },
        (e: unknown) => {
          arri.fail();
          setFailure(`${errorText(e)} Nothing was sent to the guest.`);
        },
      )
      .finally(() => setBusy(null));
  };

  const head = (text: string) => (
    <h1 id="demo-title" ref={headRef} tabIndex={-1} className="demo-title">
      {text}
    </h1>
  );

  switch (view.screen) {
    case "intro":
      return (
        <div className="demo-screen">
          <div className="demo-row">
            <Arri state="greeting" size={52} />
            <p className="demo-eyebrow">Guided demo, about 2 minutes</p>
          </div>
          {head("Try a hotel hold. You play both sides.")}
          <p className="demo-lede">
            A hold sets money aside without taking it, like a hotel does with your card at check-in.
            Here it works with dollars on your phone.
          </p>
          <ol className="demo-steps4">
            <li>
              <span className="n desk">1</span>The front desk asks to hold $200
            </li>
            <li>
              <span className="n guest">2</span>You, the guest, approve with Face ID or fingerprint
            </li>
            <li>
              <span className="n desk">3</span>The front desk charges $140 for the stay
            </li>
            <li>
              <span className="n guest">4</span>The other $60 is yours again, right away
            </li>
          </ol>
          <p className="demo-note">
            {wide
              ? "The front desk is on the left, the guest's phone on the right."
              : "Same phone for both roles. We tell you when to switch."}{" "}
            Amounts are test USDC, no real money.
          </p>
          <div className="demo-foot">
            <button
              type="button"
              className="btn btn-primary btn-block gw-big-btn"
              onClick={() => onStart("charge")}
            >
              Start at the front desk
            </button>
          </div>
        </div>
      );

    case "ask": {
      const ms = story?.ending === "expiry" ? EXPIRY_ENDING_MS : HOUR;
      const firstRun = merchant.kind === "testnet" && merchant.ready !== true;
      const progress = busy ? (
        <div className="demo-row" data-testid="demo-ask-progress">
          <p className="demo-note" role="status">
            {busy === "setup"
              ? "Setting up the front desk… a few seconds, once per tab."
              : "Sending the request to Room 204…"}
          </p>
        </div>
      ) : firstRun ? (
        <p className="demo-note">
          First time here: this also sets up the front desk&rsquo;s test account, right on this
          page.
        </p>
      ) : null;
      return (
        <div className="demo-screen">
          <p className="demo-eyebrow">Hotel Galata, front desk</p>
          {head(
            story?.ending === "expiry"
              ? "The other ending: a hold nobody charges"
              : "Ask Room 204 for a hold",
          )}
          <dl className="demo-terms">
            <div>
              <dt>Guest</dt>
              <dd>Room 204</dd>
            </div>
            <div>
              <dt>Hold up to</dt>
              <dd>
                {formatMoney(usd(amount))} <TestUsdcNote />
              </dd>
            </div>
            <div>
              <dt>Until</dt>
              <dd>
                {formatEnds(new Date(now + ms), { now: new Date(now) })}
                <small>
                  {story?.ending === "expiry"
                    ? "A real 3-minute hold, so it ends while you watch"
                    : "A one-hour demo stay"}
                </small>
              </dd>
            </div>
          </dl>
          <p className="demo-note">Filled in for the demo.</p>
          <Reassure>
            Nothing is taken from the guest now. The money stays in their wallet, set aside for you.
          </Reassure>
          {progress}
          <ActionError message={failure} />
          <div className="demo-foot">
            <button
              type="button"
              className="btn btn-primary btn-block gw-big-btn"
              onClick={ask}
              disabled={busy !== null || !deskKey}
            >
              {busy === "setup"
                ? "Setting up the front desk…"
                : busy === "send"
                  ? "Sending…"
                  : `Ask to hold ${formatMoney(usd(amount))}`}
            </button>
          </div>
        </div>
      );
    }

    case "waiting":
      return (
        <div className="demo-screen">
          <p className="demo-eyebrow">Hotel Galata, front desk</p>
          <div className="demo-row">
            <Arri state="timekeeping" size={44} />
            {head("Request sent to Room 204")}
          </div>
          <Status
            tone="wait"
            title={`Waiting for the guest to approve ${formatMoney(usd(amount))}`}
            sub="You see it here the moment they do."
            testId="story-waiting"
          />
          <p className="demo-note">
            In real life the guest gets this on their own phone.{" "}
            {wide ? "Here the phone on the right is theirs." : "Here you play them on this one."}
          </p>
          {qr && hold && story?.query && <SecondPhone hold={hold} query={story.query} />}
          {readError && <ActionError message={readError} />}
          {!wide && story?.query && (
            <div className="demo-foot">
              <Link
                href={`/wallet?${story.query}`}
                className="btn btn-to-guest btn-block gw-big-btn"
                data-testid="switch-to-guest"
              >
                <PhoneIcon />
                Switch to guest
              </Link>
              {!qr && (
                <button
                  type="button"
                  className="btn btn-ghost btn-block"
                  onClick={() => setQr(true)}
                >
                  Use a second phone instead
                </button>
              )}
            </div>
          )}
          {wide && !qr && (
            <button type="button" className="btn btn-ghost" onClick={() => setQr(true)}>
              Use a real second phone instead
            </button>
          )}
        </div>
      );

    case "charge":
      return hold ? (
        <ChargeScreen
          hold={hold}
          merchant={merchant}
          isMock={isMock}
          story={story}
          head={head}
          announce={announce}
        />
      ) : null;

    case "charged": {
      const back = hold ? hold.authorized - hold.captured : 0n;
      const tx = hold ? ([...hold.events].reverse().find((e) => e.txHash)?.txHash ?? null) : null;
      return (
        <div className="demo-screen">
          <p className="demo-eyebrow">Hotel Galata, Room 204</p>
          {head(
            hold && hold.captured > 0n
              ? `${formatMoney(hold.captured)} charged`
              : "Released in full",
          )}
          <Status
            tone="ok"
            title={
              hold && hold.captured > 0n
                ? `${formatMoney(hold.captured)} charged. ${formatMoney(back)} went back to the guest.`
                : `Nothing charged. ${formatMoney(back)} went back to the guest.`
            }
            sub="Paid to Hotel Galata just now. The hold is closed."
            testId="story-charged"
          />
          {hold && (
            <div className="gw-panel">
              <Timeline steps={holdTimeline(hold)} label="The hold" />
            </div>
          )}
          {!isMock && tx && <ProofLink hash={tx} />}
          <GuestHandoff wide={wide} story={story} label="See what the guest sees" />
        </div>
      );
    }

    case "expiring": {
      const left = hold ? countdownText(new Date(hold.expiresAt).getTime() - now) : null;
      return (
        <div className="demo-screen">
          <p className="demo-eyebrow">Hotel Galata, Room 204</p>
          {head("Nothing to press")}
          <Status
            tone="exp"
            title={`The guest approved ${hold ? formatMoney(hold.authorized) : ""}. Now nobody charges it.`}
            sub={
              hold
                ? `The hold ends by itself at ${formatTime(hold.expiresAt)}${left ? `, in ${left}` : ""}. Then all of it is the guest's again.`
                : undefined
            }
            testId="story-expiring"
          />
          {hold && (
            <div className="gw-panel">
              <Timeline steps={holdTimeline(hold)} label="The hold" />
            </div>
          )}
          <p className="demo-note">
            A hotel that forgets to charge does not keep the guest&apos;s money. This is a real hold
            on the network clock; nothing here speeds it up.
          </p>
        </div>
      );
    }

    case "expired":
      return (
        <div className="demo-screen">
          <p className="demo-eyebrow">Hotel Galata, Room 204</p>
          {head("The hold ended")}
          <Status
            tone="exp"
            title="Nothing was charged."
            sub={`The time ran out, so all ${hold ? formatMoney(hold.authorized) : ""} went back to the guest on its own.`}
            testId="story-expired"
          />
          {hold && (
            <div className="gw-panel">
              <Timeline steps={holdTimeline(hold)} label="The hold" />
            </div>
          )}
          <GuestHandoff wide={wide} story={story} label="See what the guest sees" />
        </div>
      );

    case "declined":
      return (
        <div className="demo-screen">
          {head("The guest said no")}
          <Status
            tone="no"
            title="Nothing was held and nothing moved."
            sub="A guest can always decline. The hotel would ask again or take another payment."
          />
          <div className="demo-foot">
            <button
              type="button"
              className="btn btn-primary btn-block gw-big-btn"
              onClick={() => onStart("charge")}
            >
              Run it again
            </button>
          </div>
        </div>
      );

    case "done":
      return <DoneScreen story={story} hold={hold} head={head} onStart={onStart} />;

    case "approve":
    case "approved":
    case "result":
      return null;
  }
}

/**
 * The end of the story. A run spends the guest's test USDC and the faucet serves a wallet once,
 * so the next run is offered only as far as the guest's free balance goes.
 */
function DoneScreen({
  story,
  hold,
  head,
  onStart,
}: {
  story: StoryState | null;
  hold: HoldRecord | null;
  head: (t: string) => React.ReactNode;
  onStart: (e: StoryEnding) => void;
}) {
  const backend = useHoldBackend();
  const payer = hold?.payer ?? null;
  const [free, setFree] = useState<{ payer: string; amount: bigint } | null>(null);
  useEffect(() => {
    if (!backend || !payer) return;
    let live = true;
    backend.getBalances(payer, HOLD_TOKEN).then(
      (b) => live && setFree({ payer, amount: b.total - b.held }),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [backend, payer]);
  const expiry = story?.ending === "expiry";
  const left = free?.payer === payer ? free.amount : null;
  const fits = (n: number) => left === null || left >= usd(n);
  const other: StoryEnding = expiry ? "charge" : "expiry";
  const otherNeeds = other === "expiry" ? STORY_AMOUNT / 2 : STORY_AMOUNT;
  return (
    <div className="demo-screen" data-testid="story-done">
      <div className="demo-row">
        <Arri state="releasing" size={56} />
        <p className="demo-eyebrow">Story complete</p>
      </div>
      {head("That was a hold.")}
      <ul className="demo-takeaways">
        <li>The money never left the guest&apos;s wallet until the hotel charged.</li>
        <li>The hotel could take less than the hold, never more: $201 of $200 is refused.</li>
        <li>
          {expiry
            ? "A hold nobody charges ends by itself, and all of it comes back."
            : "The rest came back the moment the hotel charged. No waiting for a refund."}
        </li>
      </ul>
      <p className="demo-note" data-testid="story-free">
        {left === null
          ? "Each run uses test USDC from the guest's wallet. A new wallet starts with $250."
          : `The guest's wallet has ${formatMoney(left)} free now.${
              fits(STORY_AMOUNT)
                ? ""
                : ` Another $200 run needs more than that. A new guest wallet starts with $250.`
            }`}
      </p>
      <div className="demo-foot">
        {fits(otherNeeds) && (
          <button
            type="button"
            className="btn btn-primary btn-block gw-big-btn"
            onClick={() => onStart(other)}
          >
            {other === "expiry" ? "Try the other ending (expiry)" : "Try the charge ending"}
          </button>
        )}
        {fits(STORY_AMOUNT) && (
          <button
            type="button"
            className={`btn btn-block ${fits(otherNeeds) ? "btn-ghost" : "btn-primary gw-big-btn"}`}
            onClick={() => onStart("charge")}
          >
            Run it again
          </button>
        )}
        <Link className="btn btn-ghost btn-block" href="/app">
          Back to the beta home
        </Link>
      </div>
    </div>
  );
}

/** On a phone, the way to the guest's screen; on a wide screen the phone is beside the desk. */
function GuestHandoff({
  wide,
  story,
  label,
}: {
  wide: boolean;
  story: StoryState | null;
  label: string;
}) {
  if (wide) {
    return (
      <p className="demo-note">
        Look at the guest&apos;s phone on the right, then{" "}
        <button
          type="button"
          className="demo-link"
          onClick={() => story && saveStory({ ...story, finished: true })}
        >
          finish the story
        </button>
        .
      </p>
    );
  }
  return story?.query ? (
    <div className="demo-foot">
      <Link
        href={`/wallet?${story.query}`}
        className="btn btn-to-guest btn-block gw-big-btn"
        data-testid="switch-to-guest"
      >
        <PhoneIcon />
        Switch to guest
      </Link>
      <span className="sr-only">{label}</span>
    </div>
  ) : null;
}

/**
 * The desk's compact charge screen: the approved hold, the final amount, one Charge button that
 * asks first, and the DEMO ONLY shortcuts. Every charge is a real capture: $201 goes to the
 * network and the network refuses it.
 */
function ChargeScreen({
  hold,
  merchant,
  isMock,
  story,
  head,
  announce,
}: {
  hold: HoldRecord;
  merchant: ReturnType<typeof useMerchant>;
  isMock: boolean;
  story: StoryState | null;
  head: (t: string) => React.ReactNode;
  announce: (s: string) => void;
}) {
  const backend = useHoldBackend();
  const id = useId();
  const [value, setValue] = useState("");
  const [run, setRun] = useState<ChargeRun>({ kind: "idle" });
  const [expiryInfo, setExpiryInfo] = useState(false);
  const [releasing, setReleasing] = useState(false);
  const [releaseError, setReleaseError] = useState<string | null>(null);
  const confirmRef = useRef<HTMLParagraphElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  const left = hold.authorized - hold.captured;
  // One action at a time: while it is with the network nothing here can start a second one.
  const busy = run.kind === "running" || releasing;
  const verified = isMock || hold.verification.state === "verified";
  const signer = merchant.signer;

  let parsed: bigint | null = null;
  try {
    parsed = value.trim() === "" ? null : parseUsdc(value);
  } catch {
    parsed = null;
  }

  useEffect(() => {
    if (run.kind === "confirm") confirmRef.current?.focus();
    if (run.kind === "refused" || run.kind === "failed") resultRef.current?.focus();
  }, [run.kind]);

  const charge = useCallback(
    (amount: bigint) => {
      if (!signer) return;
      setRun({ kind: "running", amount });
      const before = hold.captured;
      const arri = beginArriWork("charge", { say: true });
      void (async () => {
        const b = requireBackend(backend);
        try {
          await b.capture({ holdId: hold.id, amount, final: true }, signer);
          arri.done();
          announce(`Charged ${formatMoney(amount)}.`);
          setRun({ kind: "idle" });
        } catch (e) {
          // What moved, read again after the failure: never claim "nothing moved" unread.
          let moved: bigint | null = null;
          try {
            const fresh = await b.getHold(hold.id);
            if (fresh) moved = fresh.captured > before ? fresh.captured - before : 0n;
          } catch {
            moved = null;
          }
          arri.fail();
          const over =
            amount > left &&
            (e instanceof HoldError ? e.code === "OVER_CAPTURE" : true) &&
            moved === 0n;
          setRun({ kind: over ? "refused" : "failed", amount, error: errorText(e), moved });
        }
      })();
    },
    [announce, backend, hold.captured, hold.id, left, signer],
  );

  const releaseAndExpiry = () => {
    if (!signer || !story) return;
    setReleasing(true);
    setReleaseError(null);
    const arri = beginArriWork("release", { say: true });
    requireBackend(backend)
      .release(hold.id, signer)
      .then(
        () => {
          arri.done();
          saveStory(newStory("expiry"));
        },
        (e: unknown) => {
          arri.fail();
          setReleaseError(`${errorText(e)} Nothing moved.`);
        },
      )
      .finally(() => setReleasing(false));
  };

  if (run.kind === "refused") {
    return (
      <div className="demo-screen">
        <p className="demo-eyebrow">Hotel Galata, Room 204</p>
        {head(`${formatMoney(run.amount)} was not charged`)}
        <div
          className="demo-row demo-refused"
          ref={resultRef}
          tabIndex={-1}
          data-testid="story-refused"
        >
          <Arri state="refusing" size={52} />
          <Status
            tone="no"
            title="The network said no. Nothing moved."
            sub={`The guest approved up to ${formatMoney(left)}. Anything above it is refused by the network itself, not just this page.`}
          />
        </div>
        <Reassure>
          This limit is the guest&apos;s guarantee. The hotel can take less than the hold, never
          more.
        </Reassure>
        <details className="proof">
          <summary>Details</summary>
          <p className="fineprint">{run.error}</p>
        </details>
        <div className="demo-foot">
          <button
            type="button"
            className="btn btn-primary btn-block gw-big-btn"
            onClick={() => {
              setValue(String(STORY_CHARGE));
              setRun({ kind: "confirm", amount: usd(STORY_CHARGE) });
            }}
          >
            Charge {formatMoney(usd(STORY_CHARGE))} instead
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-block"
            onClick={() => setRun({ kind: "idle" })}
          >
            Back
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="demo-screen">
      <p className="demo-eyebrow">Hotel Galata, Room 204</p>
      {head("Charge the stay")}
      <Status
        tone="ok"
        title={`Guest approved. ${formatMoney(left)} is held for you.`}
        sub="The guest's money stays in their wallet until you charge."
        testId="story-approved"
      />
      {!verified && (
        <p className="demo-note" role="status">
          Checking the hold on the network before you can charge it…
        </p>
      )}
      <div className="demo-field">
        <label htmlFor={`${id}-amount`}>Final amount for the stay</label>
        <div className="demo-money">
          <span aria-hidden="true">$</span>
          <input
            id={`${id}-amount`}
            inputMode="decimal"
            autoComplete="off"
            placeholder="0"
            value={value}
            readOnly={busy}
            aria-describedby={`${id}-hint`}
            onChange={(e) => {
              setValue(e.target.value);
              setRun({ kind: "idle" });
            }}
          />
        </div>
        <p className="demo-hint" id={`${id}-hint`}>
          Up to {formatMoney(left)}. The rest goes back to the guest right away.
        </p>
      </div>

      <DemoBox>
        <button
          type="button"
          className="demo-chip"
          disabled={busy}
          onClick={() => {
            setValue(String(STORY_CHARGE));
            setRun({ kind: "idle" });
          }}
        >
          Finish the stay ({formatMoney(usd(STORY_CHARGE))})
        </button>
        <button
          type="button"
          className="demo-chip"
          disabled={busy}
          onClick={() => {
            setValue(String(STORY_OVERCHARGE));
            setRun({ kind: "idle" });
          }}
        >
          Try to overcharge ({formatMoney(usd(STORY_OVERCHARGE))})
        </button>
        <button
          type="button"
          className="demo-chip demo-chip-quiet"
          aria-expanded={expiryInfo}
          onClick={() => setExpiryInfo((v) => !v)}
        >
          Skip to expiry
        </button>
      </DemoBox>

      {expiryInfo && (
        <div className="demo-expiry" data-testid="story-expiry-info">
          <p>
            <b>The network&apos;s clock cannot be skipped.</b> This hold runs until{" "}
            {formatTime(hold.expiresAt)}, and nothing here can make it end sooner.
          </p>
          <p>
            To see the expiry ending for real, release this hold (nothing is charged, all{" "}
            {formatMoney(left)} goes back to the guest now) and start a new 3-minute hold of{" "}
            {formatMoney(usd(STORY_AMOUNT / 2))}. The guest approves it, nobody charges it, and it
            ends by itself while you watch.
          </p>
          <ActionError message={releaseError} />
          <button
            type="button"
            className="btn"
            onClick={releaseAndExpiry}
            disabled={busy || !signer}
          >
            {releasing ? "Releasing…" : "Release and start a 3-minute hold"}
          </button>
        </div>
      )}

      {run.kind === "confirm" && (
        <div
          className="confirm-action"
          role="group"
          aria-labelledby={`${id}-q`}
          data-testid="confirm-action"
        >
          <p id={`${id}-q`} className="confirm-action-question" ref={confirmRef} tabIndex={-1}>
            Charge {formatMoney(run.amount)}
            {run.amount <= left
              ? ` and release ${formatMoney(left - run.amount)} to the guest?`
              : "?"}
          </p>
          <p className="confirm-action-note">
            {run.amount > left
              ? `The guest approved ${formatMoney(left)}. The network will refuse it, and nothing will move.`
              : "The charge is final. The rest is the guest's again at once."}
          </p>
          <div className="confirm-action-buttons">
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy}
              onClick={() => charge(run.amount)}
            >
              Charge {formatMoney(run.amount)}
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => setRun({ kind: "idle" })}
            >
              Back
            </button>
          </div>
        </div>
      )}
      {run.kind === "failed" && (
        <div ref={resultRef} tabIndex={-1}>
          <ActionError
            message={`${run.error} ${run.moved === 0n ? "Nothing moved." : run.moved === null ? "Check the hold before trying again." : ""}`}
          />
        </div>
      )}

      {run.kind !== "confirm" && (
        <div className="demo-foot">
          <button
            type="button"
            className="btn btn-primary btn-block gw-big-btn"
            disabled={parsed === null || parsed <= 0n || !verified || !signer || busy}
            onClick={() => parsed !== null && setRun({ kind: "confirm", amount: parsed })}
          >
            {run.kind === "running"
              ? "Charging…"
              : parsed !== null && parsed > 0n
                ? `Charge ${formatMoney(parsed)}`
                : "Charge the final amount"}
          </button>
        </div>
      )}
    </div>
  );
}
