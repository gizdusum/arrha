"use client";

import { useEffect, useRef, useState } from "react";
import {
  Address,
  ChainProgress,
  ConfirmAction,
  HoldBar,
  MockBadge,
  MockBanner,
  Receipt,
  StatusPill,
  chainButtonLabel,
  type ChainStep,
} from "@/components/ui";
import { parseUsdc } from "@/lib/arrha/amount";
import { ArriWorkDemo } from "./arri-work-demo";
import { Tokens } from "./tokens";
import { WalletGhost } from "../(app)/wallet/wallet-ghost";
import "../(app)/wallet/wallet.css";

const u = parseUsdc;
const HASH = "84cc6590a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293affee";
const STEPS: ChainStep[] = ["signing", "submitted", "confirming", "confirmed", "failed"];
const VARIANTS = [
  ["Primary", "btn btn-primary"],
  ["Secondary", "btn"],
  ["Ghost", "btn btn-ghost"],
] as const;
const STATES = ["Rest", "Hover", "Focus", "Pressed", "Disabled"] as const;
const FORCE: Record<(typeof STATES)[number], string | undefined> = {
  Rest: undefined,
  Hover: "hover",
  Focus: "focus",
  Pressed: "active",
  Disabled: undefined,
};

function Section({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="card ds-section" aria-labelledby={id} data-testid={`ds-${id}`}>
      <h2 id={id}>{title}</h2>
      {children}
    </section>
  );
}

/** A live ChainProgress driven by buttons, to check announcements and focus. */
function ChainDemo() {
  const [step, setStep] = useState<ChainStep>("idle");
  const busy = step === "signing" || step === "submitted" || step === "confirming";
  return (
    <div className="ds-stack" data-testid="ds-chain-demo">
      <div className="ds-row">
        <button
          type="button"
          className="btn btn-primary"
          disabled={busy}
          onClick={() => {
            setStep("signing");
            window.setTimeout(() => setStep("submitted"), 700);
            window.setTimeout(() => setStep("confirming"), 1400);
            window.setTimeout(() => setStep("confirmed"), 2600);
          }}
          data-testid="ds-run"
        >
          {chainButtonLabel(step, "Charge $140", "merchant-key")}
        </button>
        <button type="button" className="btn btn-ghost" onClick={() => setStep("failed")}>
          Fail it
        </button>
        <button type="button" className="btn btn-ghost" onClick={() => setStep("idle")}>
          Reset
        </button>
      </div>
      <ChainProgress
        step={step}
        signer="merchant-key"
        txHash={step === "signing" || step === "idle" ? null : HASH}
        outcome="Charged $140. $60 released to the guest."
        error="The network refused the capture: the hold expired."
      />
    </div>
  );
}

function ConfirmDemo() {
  const [open, setOpen] = useState(true);
  const [step, setStep] = useState<ChainStep>("idle");
  if (!open) {
    return (
      <button type="button" className="btn btn-primary" onClick={() => setOpen(true)}>
        Charge $140
      </button>
    );
  }
  return (
    <ConfirmAction
      kind="capture"
      amount={u("140")}
      releaseRest={u("60")}
      onBack={() => {
        setOpen(false);
        setStep("idle");
      }}
      onConfirm={() => {
        setStep("signing");
        window.setTimeout(() => setStep("confirming"), 800);
      }}
      busyLabel={step === "idle" ? null : chainButtonLabel(step, "", "merchant-key")}
    >
      <ChainProgress
        step={step}
        signer="merchant-key"
        txHash={step === "confirming" ? HASH : null}
      />
    </ConfirmAction>
  );
}

export function DesignSystem() {
  // Marks the page as hydrated, so e2e waits for React instead of for time.
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (root.current) root.current.dataset.ready = "true";
  }, []);
  return (
    <div className="ds" ref={root} data-testid="ds-root">
      <header className="page-head">
        <h1>Design system</h1>
        <p className="muted">Every shared component in every state. Not served in production.</p>
      </header>

      <Section id="tokens" title="Tokens">
        <Tokens />
      </Section>

      <Section id="mock-banner" title="MockBanner">
        <MockBanner />
      </Section>

      <Section id="buttons" title="Buttons">
        <p className="muted small">
          Every variant in every state (audit A2-43). Hover, focus and pressed are forced here with
          data-force; disabled is one look for all three: flat, a solid quiet border, muted text. A
          dashed border means mock, never disabled.
        </p>
        <table className="ds-states">
          <thead>
            <tr>
              <td />
              {STATES.map((st) => (
                <th key={st} scope="col">
                  {st}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {VARIANTS.map(([name, cls]) => (
              <tr key={name}>
                <th scope="row">{name}</th>
                {STATES.map((st) => (
                  <td key={st}>
                    <button
                      type="button"
                      className={cls}
                      disabled={st === "Disabled"}
                      data-force={FORCE[st]}
                      tabIndex={-1}
                    >
                      {name === "Primary" ? "Approve hold" : name}
                    </button>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </Section>

      <Section id="address" title="Address">
        <div className="ds-row">
          <Address
            value="GAI2MVH2XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX5L34"
            label="merchant address"
          />
        </div>
      </Section>

      <Section id="pills" title="Status pills">
        <div className="ds-row">
          {(
            [
              "requested",
              "active",
              "captured",
              "released",
              "expired",
              "declined",
              "cancelled",
            ] as const
          ).map((s) => (
            <StatusPill key={s} status={s} />
          ))}
          <MockBadge />
        </div>
      </Section>

      <Section id="hold-bar" title="HoldBar">
        <div className="ds-stack">
          <HoldBar caption="Wallet balances" free={u("300")} held={u("200")} legend />
          <HoldBar caption="A hold, partly captured" held={u("15")} captured={u("5")} legend />
          <HoldBar
            caption="The hotel stay, closed"
            size="lg"
            captured={u("140")}
            released={u("60")}
            legend
          />
          <HoldBar caption="A small hold stays visible" free={u("9990")} held={u("10")} legend />
          <HoldBar caption="Empty" free={0n} held={0n} legend />
        </div>
      </Section>

      <Section id="chain-progress" title="ChainProgress">
        <div className="ds-stack">
          <ChainDemo />
          {STEPS.map((step) => (
            <ChainProgress
              key={step}
              step={step}
              signer="passkey"
              txHash={step === "signing" ? null : HASH}
              outcome="Held $200 for Hotel Galata."
              error="The network refused the approval."
            />
          ))}
          <ChainProgress step="failed" signer="passkey" cancelled />
          <ChainProgress step="submitted" signer="mock" mock />
          <ChainProgress step="confirmed" signer="mock" mock outcome="Held $200 (mock)." />
        </div>
      </Section>

      <Section id="receipt" title="Receipt">
        <div className="ds-stack">
          <Receipt
            kind="capture"
            perspective="merchant"
            amount={u("140")}
            released={u("60")}
            txHash={HASH}
            at="2026-12-18T10:42:00Z"
            announce={false}
          />
          <Receipt
            kind="capture"
            perspective="guest"
            amount={u("140")}
            released={u("60")}
            counterparty="Hotel Galata"
            txHash={HASH}
            announce={false}
          />
          <Receipt
            kind="approve"
            perspective="guest"
            amount={u("200")}
            counterparty="Hotel Galata"
            txHash={HASH}
            announce={false}
          />
          <Receipt
            kind="release"
            perspective="merchant"
            amount={u("200")}
            txHash={HASH}
            announce={false}
            onDismiss={() => undefined}
          />
          <Receipt
            kind="send"
            perspective="guest"
            amount={u("25")}
            counterparty="GABC…XYZ"
            mock
            announce={false}
          />
          <Receipt kind="remove" perspective="guest" count={2} txHash={HASH} announce={false} />
          <Receipt kind="decline" perspective="merchant" announce={false} />
          <Receipt kind="expire" perspective="guest" amount={u("200")} announce={false} />
        </div>
      </Section>

      <Section id="confirm" title="ConfirmAction">
        <ConfirmDemo />
      </Section>

      <Section id="wallet-ghost" title="WalletGhost (a wallet being made)">
        <WalletGhost kind="create" specimen />
      </Section>

      <Section id="arri-work" title="Arri at work (while an action is with the network)">
        <ArriWorkDemo />
      </Section>
    </div>
  );
}
