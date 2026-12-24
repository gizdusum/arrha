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
import {
  HOLD_TOKEN,
  HoldError,
  formatMoney,
  parseTyped,
  parseUsdc,
  type HoldRecord,
} from "@/lib/arrha";
import { config } from "@/lib/arrha/config";
import { WAIT_LINE, mayHaveBeenSent } from "@/lib/arrha/sent";
import { useHoldBackend } from "@/lib/arrha/react";
import { useGuestLinkPass, withGuestPass } from "@/lib/beta/use-guest-link-pass";
import { useT } from "@/lib/i18n/client";
import { rich } from "@/lib/i18n/rich";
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
    const timer = window.setInterval(load, 3_000);
    const off = backend.subscribe(load);
    document.addEventListener("visibilitychange", load);
    return () => {
      live = false;
      window.clearInterval(timer);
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
    const timer = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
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
function DemoBox({ children }: { children: React.ReactNode }) {
  const t = useT();
  return (
    <div
      className="demo-box"
      role="group"
      aria-label={t("Demo only shortcuts")}
      data-testid="demo-box"
    >
      <p className="demo-box-label">{t("Demo only")}</p>
      <div className="demo-chips">{children}</div>
    </div>
  );
}

/** The wallet link for a second phone: the QR and the link with its beta guest pass. */
function SecondPhone({ hold, query }: { hold: HoldRecord; query: string }) {
  const t = useT();
  const origin = useSyncExternalStore(
    noSubscribe,
    () => window.location.origin,
    () => "",
  );
  const pass = useGuestLinkPass(hold.id, hold.expiresAt);
  // The second phone has no language choice of its own yet: it opens in the desk's language.
  const lang = t.locale === "en" ? "" : `&lang=${t.locale}`;
  const link =
    origin && pass !== undefined ? withGuestPass(`${origin}/wallet?${query}${lang}`, pass) : "";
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
        <Image
          src={qr}
          alt={t("QR code of the guest's link")}
          width={160}
          height={160}
          unoptimized
        />
      ) : (
        <span className="demo-qr-wait" aria-hidden="true" />
      )}
      <p className="small">
        {t(
          "Scan it with a second phone to be the guest there. This screen updates when they approve.",
        )}
      </p>
    </div>
  );
}

type ChargeRun =
  | { kind: "idle" }
  | { kind: "confirm"; amount: bigint }
  | { kind: "running"; amount: bigint }
  | { kind: "refused"; amount: bigint; error: string; moved: bigint | null }
  | { kind: "failed"; amount: bigint; error: string; moved: bigint | null; sent: boolean };

/**
 * The guided demo's front desk (beta UX phase 2): one story with Hotel Galata, Room 204, a $200
 * hold, a $140 charge and $60 back. Every step is the real flow: the request is a real request,
 * the guest approves it with their own passkey in the real wallet, and the charge is a real
 * capture the network checks. On a wide screen the guest's phone sits beside the desk, showing
 * the real wallet in a frame.
 */
export function StoryDesk() {
  const t = useT();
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
                <span className="demo-turn">{t("Your turn")}</span>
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
  const t = useT();
  return (
    <ol className="demo-steps" aria-label={t("Guided demo steps")}>
      {([1, 2, 3, 4] as const).map((n) => {
        const role = n === 1 || n === 3 ? "desk" : "guest";
        const cls = n < view.step ? "done" : n === view.step ? `cur ${role}` : "";
        return (
          <li key={n} className={cls} aria-current={n === view.step ? "step" : undefined}>
            <span className="n" aria-hidden="true">
              {n}
            </span>
            {t(STEP_TEXT[n])}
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
  const t = useT();
  const guestTurn = view.step === 2 || view.step === 4;
  const src = story?.query && hold ? `/wallet?${story.query}` : null;
  return (
    <div className={`demo-phone-col ${guestTurn ? "demo-phone-on" : ""}`}>
      <div className="demo-panel-head">
        <RoleBadge role="guest" />
        {guestTurn && <span className="demo-turn demo-turn-guest">{t("Your turn")}</span>}
      </div>
      <div className="demo-phone">
        {src ? (
          <iframe
            src={src}
            title={t("The guest's phone: the Arrha wallet")}
            className="demo-phone-screen"
            allow="publickey-credentials-get; publickey-credentials-create"
            data-testid="story-phone"
          />
        ) : (
          <div className="demo-phone-screen demo-phone-empty">
            <Arri state="idle" size={96} />
            <p>
              <b>{t("The guest's phone")}</b>
              {t("The hotel's request shows up here first. No wallet needed yet.")}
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
  const t = useT();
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
          merchantName: t("Hotel Galata, front desk"),
          reference: t("Room 204"),
          amount: usd(amount),
          expiresAt: new Date(Date.now() + ms),
        });
      })
      .then(
        (h) => {
          const b = requireBackend(backend);
          arri.done();
          saveStory({ ...story, holdId: h.id, query: b.shareQuery(h) });
          announce(
            t("Request sent to Room 204 for {amount}.", { amount: formatMoney(h.authorized) }),
          );
        },
        (e: unknown) => {
          arri.fail();
          setFailure(`${t.message(errorText(e))} ${t("Nothing was sent to the guest.")}`);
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
            <p className="demo-eyebrow">{t("Guided demo, about 2 minutes")}</p>
          </div>
          {head(t("Try a hotel hold. You play both sides."))}
          <p className="demo-lede">
            {t(
              "A hold sets money aside without taking it, like a hotel does with your card at check-in. Here it works with dollars on your phone.",
            )}
          </p>
          <ol className="demo-steps4">
            <li>
              <span className="n desk">1</span>
              {t("The front desk asks to hold $200")}
            </li>
            <li>
              <span className="n guest">2</span>
              {t("You, the guest, approve with Face ID or fingerprint")}
            </li>
            <li>
              <span className="n desk">3</span>
              {t("The front desk charges $140 for the stay")}
            </li>
            <li>
              <span className="n guest">4</span>
              {t("The other $60 is yours again, right away")}
            </li>
          </ol>
          <p className="demo-note">
            {wide
              ? t("The front desk is on the left, the guest's phone on the right.")
              : t("Same phone for both roles. We tell you when to switch.")}{" "}
            {t("Amounts are test USDC, no real money.")}
          </p>
          <div className="demo-foot">
            <button
              type="button"
              className="btn btn-primary btn-block gw-big-btn"
              onClick={() => onStart("charge")}
            >
              {t("Start at the front desk")}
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
              ? t("Setting up the front desk… a few seconds, once per tab.")
              : t("Sending the request to Room 204…")}
          </p>
        </div>
      ) : merchant.kind === "testnet" && merchant.interrupted ? (
        <Status
          tone="wait"
          title={t("The page was reloaded before the front desk was ready.")}
          sub={t("Nothing is lost. The button below finishes the setup and sends the request.")}
          testId="setup-interrupted"
        />
      ) : firstRun ? (
        <p className="demo-note">
          {t(
            "First time here: this also sets up the front desk’s test account, right on this page.",
          )}
        </p>
      ) : null;
      return (
        <div className="demo-screen">
          <p className="demo-eyebrow">{t("Hotel Galata, front desk")}</p>
          {head(
            story?.ending === "expiry"
              ? t("The other ending: a hold nobody charges")
              : t("Ask Room 204 for a hold"),
          )}
          <dl className="demo-terms">
            <div>
              <dt>{t("Guest")}</dt>
              <dd>{t("Room 204")}</dd>
            </div>
            <div>
              <dt>{t("Hold up to")}</dt>
              <dd>
                {t.money(formatMoney(usd(amount)))} <TestUsdcNote />
              </dd>
            </div>
            <div>
              <dt>{t("Until##term")}</dt>
              <dd>
                {formatEnds(new Date(now + ms), { now: new Date(now), t })}
                <small>
                  {story?.ending === "expiry"
                    ? t("A real 3-minute hold, so it ends while you watch")
                    : t("A one-hour demo stay")}
                </small>
              </dd>
            </div>
          </dl>
          <p className="demo-note">{t("Filled in for the demo.")}</p>
          <Reassure>
            {t(
              "Nothing is taken from the guest now. The money stays in their wallet, set aside for you.",
            )}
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
                ? t("Setting up the front desk…")
                : busy === "send"
                  ? t("Sending…")
                  : t("Ask to hold {amount}", { amount: formatMoney(usd(amount)) })}
            </button>
          </div>
        </div>
      );
    }

    case "waiting":
      return (
        <div className="demo-screen">
          <p className="demo-eyebrow">{t("Hotel Galata, front desk")}</p>
          <div className="demo-row">
            <Arri state="timekeeping" size={44} />
            {head(t("Request sent to Room 204"))}
          </div>
          <Status
            tone="wait"
            title={t("Waiting for the guest to approve {amount}", {
              amount: formatMoney(usd(amount)),
            })}
            sub={t("You see it here the moment they do.")}
            testId="story-waiting"
          />
          <p className="demo-note">
            {t("In real life the guest gets this on their own phone.")}{" "}
            {wide
              ? t("Here the phone on the right is theirs.")
              : t("Here you play them on this one.")}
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
                {t("Switch to guest")}
              </Link>
              {!qr && (
                <button
                  type="button"
                  className="btn btn-ghost btn-block"
                  onClick={() => setQr(true)}
                >
                  {t("Use a second phone instead")}
                </button>
              )}
            </div>
          )}
          {wide && !qr && (
            <button type="button" className="btn btn-ghost" onClick={() => setQr(true)}>
              {t("Use a real second phone instead")}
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
          <p className="demo-eyebrow">{t("Hotel Galata, Room 204")}</p>
          {head(
            hold && hold.captured > 0n
              ? t("{amount} charged", { amount: formatMoney(hold.captured) })
              : t("Released in full"),
          )}
          <Status
            tone="ok"
            title={
              hold && hold.captured > 0n
                ? t("{charged} charged. {back} went back to the guest.", {
                    charged: formatMoney(hold.captured),
                    back: formatMoney(back),
                  })
                : t("Nothing charged. {back} went back to the guest.", { back: formatMoney(back) })
            }
            sub={t("Paid to Hotel Galata just now. The hold is closed.")}
            testId="story-charged"
          />
          {hold && (
            <div className="gw-panel">
              <Timeline steps={holdTimeline(hold, t)} label={t("The hold")} />
            </div>
          )}
          {!isMock && tx && <ProofLink hash={tx} />}
          <GuestHandoff wide={wide} story={story} label={t("See what the guest sees")} />
        </div>
      );
    }

    case "expiring": {
      const left = hold ? countdownText(new Date(hold.expiresAt).getTime() - now, t) : null;
      return (
        <div className="demo-screen">
          <p className="demo-eyebrow">{t("Hotel Galata, Room 204")}</p>
          {head(t("Nothing to press"))}
          <Status
            tone="exp"
            title={t("The guest approved {amount}. Now nobody charges it.", {
              amount: hold ? formatMoney(hold.authorized) : "",
            })}
            sub={
              hold
                ? left
                  ? t(
                      "The hold ends by itself at {time}, in {left}. Then all of it is the guest's again.",
                      { time: formatTime(hold.expiresAt, { t }), left },
                    )
                  : t("The hold ends by itself at {time}. Then all of it is the guest's again.", {
                      time: formatTime(hold.expiresAt, { t }),
                    })
                : undefined
            }
            testId="story-expiring"
          />
          {hold && (
            <div className="gw-panel">
              <Timeline steps={holdTimeline(hold, t)} label={t("The hold")} />
            </div>
          )}
          <p className="demo-note">
            {t(
              "A hotel that forgets to charge does not keep the guest's money. This is a real hold on the network clock; nothing here speeds it up.",
            )}
          </p>
        </div>
      );
    }

    case "expired":
      return (
        <div className="demo-screen">
          <p className="demo-eyebrow">{t("Hotel Galata, Room 204")}</p>
          {head(t("The hold ended"))}
          <Status
            tone="exp"
            title={t("Nothing was charged.")}
            sub={t("The time ran out, so all {amount} went back to the guest on its own.", {
              amount: hold ? formatMoney(hold.authorized) : "",
            })}
            testId="story-expired"
          />
          {hold && (
            <div className="gw-panel">
              <Timeline steps={holdTimeline(hold, t)} label={t("The hold")} />
            </div>
          )}
          <GuestHandoff wide={wide} story={story} label={t("See what the guest sees")} />
        </div>
      );

    case "declined":
      return (
        <div className="demo-screen">
          {head(t("The guest said no"))}
          <Status
            tone="no"
            title={t("Nothing was held and nothing moved.")}
            sub={t(
              "A guest can always decline. The hotel would ask again or take another payment.",
            )}
          />
          <div className="demo-foot">
            <button
              type="button"
              className="btn btn-primary btn-block gw-big-btn"
              onClick={() => onStart("charge")}
            >
              {t("Run it again")}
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
 * The end of the story. A run spends the guest's test USDC. Another run is always offered: the
 * wallet tops up from the approval when the money is short, and a demo in this tab must never
 * end on a page with no way to start over.
 */
function DoneScreen({
  story,
  hold,
  head,
  onStart,
}: {
  story: StoryState | null;
  hold: HoldRecord | null;
  head: (text: string) => React.ReactNode;
  onStart: (e: StoryEnding) => void;
}) {
  const t = useT();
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
        <p className="demo-eyebrow">{t("Story complete")}</p>
      </div>
      {head(t("That was a hold."))}
      <ul className="demo-takeaways">
        <li>{t("The money never left the guest's wallet until the hotel charged.")}</li>
        <li>
          {t("The hotel could take less than the hold, never more: $201 of $200 is refused.")}
        </li>
        <li>
          {expiry
            ? t("A hold nobody charges ends by itself, and all of it comes back.")
            : t("The rest came back the moment the hotel charged. No waiting for a refund.")}
        </li>
      </ul>
      <p className="demo-note" data-testid="story-free">
        {left === null
          ? t("Each run uses test USDC from the guest's wallet. A new wallet starts with $250.")
          : t("The guest's wallet has {amount} free now.", { amount: formatMoney(left) })}
        {left !== null && !fits(STORY_AMOUNT) && (
          <>
            {" "}
            {t(
              "Another $200 run needs more than that. The wallet can top up every 6 hours, and a new one starts with $250.",
            )}
          </>
        )}
      </p>
      <div className="demo-foot">
        {fits(otherNeeds) && (
          <button
            type="button"
            className="btn btn-primary btn-block gw-big-btn"
            onClick={() => onStart(other)}
          >
            {other === "expiry" ? t("Try the other ending (expiry)") : t("Try the charge ending")}
          </button>
        )}
        {/* With the money there, "Try the charge ending" already is this run. */}
        {!(other === "charge" && fits(otherNeeds)) && (
          <button
            type="button"
            className={`btn btn-block ${fits(otherNeeds) ? "btn-ghost" : "btn-primary gw-big-btn"}`}
            onClick={() => onStart("charge")}
          >
            {t("Run it again")}
          </button>
        )}
        <Link className="btn btn-ghost btn-block" href="/app">
          {t("Back to the beta home")}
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
  const t = useT();
  if (wide) {
    return (
      <p className="demo-note">
        {rich(t, "Look at the guest's phone on the right, then <a>finish the story</a>.", {
          a: (c) => (
            <button
              type="button"
              className="demo-link"
              onClick={() => story && saveStory({ ...story, finished: true })}
            >
              {c}
            </button>
          ),
        })}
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
        {t("Switch to guest")}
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
  head: (text: string) => React.ReactNode;
  announce: (s: string) => void;
}) {
  const t = useT();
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
    parsed = value.trim() === "" ? null : parseTyped(value, t.locale);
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
          announce(t("Charged {amount}.", { amount: formatMoney(amount) }));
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
          const error = errorText(e);
          setRun(
            over
              ? { kind: "refused", amount, error, moved }
              : { kind: "failed", amount, error, moved, sent: mayHaveBeenSent(e) },
          );
        }
      })();
    },
    [announce, backend, hold.captured, hold.id, left, signer, t],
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
          setReleaseError(
            `${t.message(errorText(e))} ${mayHaveBeenSent(e) ? t(WAIT_LINE) : t("Nothing moved.")}`,
          );
        },
      )
      .finally(() => setReleasing(false));
  };

  if (run.kind === "refused") {
    return (
      <div className="demo-screen">
        <p className="demo-eyebrow">{t("Hotel Galata, Room 204")}</p>
        {head(t("{amount} was not charged", { amount: formatMoney(run.amount) }))}
        <div
          className="demo-row demo-refused"
          ref={resultRef}
          tabIndex={-1}
          data-testid="story-refused"
        >
          <Arri state="refusing" size={52} />
          <Status
            tone="no"
            title={t("The network said no. Nothing moved.")}
            sub={t(
              "The guest approved up to {amount}. Anything above it is refused by the network itself, not just this page.",
              { amount: formatMoney(left) },
            )}
          />
        </div>
        <Reassure>
          {t(
            "This limit is the guest's guarantee. The hotel can take less than the hold, never more.",
          )}
        </Reassure>
        <details className="proof">
          <summary>{t("Details")}</summary>
          <p className="fineprint">{t.message(run.error)}</p>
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
            {t("Charge {amount} instead", { amount: formatMoney(usd(STORY_CHARGE)) })}
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-block"
            onClick={() => setRun({ kind: "idle" })}
          >
            {t("Back")}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="demo-screen">
      <p className="demo-eyebrow">{t("Hotel Galata, Room 204")}</p>
      {head(t("Charge the stay"))}
      <Status
        tone="ok"
        title={t("Guest approved. {amount} is held for you.", { amount: formatMoney(left) })}
        sub={t("The guest's money stays in their wallet until you charge.")}
        testId="story-approved"
      />
      {!verified && (
        <p className="demo-note" role="status">
          {t("Checking the hold on the network before you can charge it…")}
        </p>
      )}
      <div className="demo-field">
        <label htmlFor={`${id}-amount`}>{t("Final amount for the stay")}</label>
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
          {t("Up to {amount}. The rest goes back to the guest right away.", {
            amount: formatMoney(left),
          })}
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
          {t("Finish the stay ({amount})", { amount: formatMoney(usd(STORY_CHARGE)) })}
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
          {t("Try to overcharge ({amount})", { amount: formatMoney(usd(STORY_OVERCHARGE)) })}
        </button>
        <button
          type="button"
          className="demo-chip demo-chip-quiet"
          aria-expanded={expiryInfo}
          onClick={() => setExpiryInfo((v) => !v)}
        >
          {t("Skip to expiry")}
        </button>
      </DemoBox>

      {expiryInfo && (
        <div className="demo-expiry" data-testid="story-expiry-info">
          <p>
            {rich(
              t,
              "<b>The network's clock cannot be skipped.</b> This hold runs until {time}, and nothing here can make it end sooner.",
              { b: (c) => <b>{c}</b> },
              { time: formatTime(hold.expiresAt, { t }) },
            )}
          </p>
          <p>
            {t(
              "To see the expiry ending for real, release this hold (nothing is charged, all {left} goes back to the guest now) and start a new 3-minute hold of {amount}. The guest approves it, nobody charges it, and it ends by itself while you watch.",
              { left: formatMoney(left), amount: formatMoney(usd(STORY_AMOUNT / 2)) },
            )}
          </p>
          <ActionError message={releaseError} />
          <button
            type="button"
            className="btn"
            onClick={releaseAndExpiry}
            disabled={busy || !signer}
          >
            {releasing ? t("Releasing…") : t("Release and start a 3-minute hold")}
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
            {run.amount <= left
              ? t("Charge {amount} and release {rest} to the guest?", {
                  amount: formatMoney(run.amount),
                  rest: formatMoney(left - run.amount),
                })
              : t("Charge {amount}?", { amount: formatMoney(run.amount) })}
          </p>
          <p className="confirm-action-note">
            {run.amount > left
              ? t(
                  "The guest approved {amount}. The network will refuse it, and nothing will move.",
                  { amount: formatMoney(left) },
                )
              : t("The charge is final. The rest is the guest's again at once.")}
          </p>
          <div className="confirm-action-buttons">
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy}
              onClick={() => charge(run.amount)}
            >
              {t("Charge {amount}", { amount: formatMoney(run.amount) })}
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => setRun({ kind: "idle" })}
            >
              {t("Back")}
            </button>
          </div>
        </div>
      )}
      {run.kind === "failed" && (
        <div ref={resultRef} tabIndex={-1}>
          <ActionError
            message={`${t.message(run.error)} ${run.sent ? t(WAIT_LINE) : run.moved === 0n ? t("Nothing moved.") : run.moved === null ? t("Check the hold before trying again.") : ""}`}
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
              ? t("Charging…")
              : parsed !== null && parsed > 0n
                ? t("Charge {amount}", { amount: formatMoney(parsed) })
                : t("Charge the final amount")}
          </button>
        </div>
      )}
    </div>
  );
}
