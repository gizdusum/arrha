"use client";

import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { ActionError, Address, Card, MockBadge, StatusPill, formatDate } from "@/components/ui";
import { requireBackend, useAction } from "@/components/use-action";
import { HOLD_TOKEN, formatUsdc, parseUsdc, type HoldEvent, type HoldRecord } from "@/lib/arrha";
import { useBalances, useHoldBackend, useHolds } from "@/lib/arrha/react";
import { config } from "@/lib/arrha/config";
import { useWallet, type WalletSession } from "@/lib/passkey/use-wallet";

export function GuestWallet() {
  const wallet = useWallet();
  const backend = useHoldBackend();

  return (
    <div className="stack narrow">
      <div className="page-head">
        <div>
          <p className="eyebrow">Guest</p>
          <h1>Your wallet</h1>
        </div>
        {backend?.isMock && <MockBadge title="Mock backend: holds and balances are not on chain" />}
      </div>
      {!wallet.ready ? null : wallet.session ? (
        <SignedIn session={wallet.session} wallet={wallet} />
      ) : (
        <Connect wallet={wallet} />
      )}
    </div>
  );
}

type Wallet = ReturnType<typeof useWallet>;

function Connect({ wallet }: { wallet: Wallet }) {
  const holdId = useSearchParams().get("hold");
  const canCreate =
    config.relayerUrl !== null && config.policyId !== null && config.usdcToken !== null;
  return (
    <Card title={holdId ? "A merchant is asking for a hold" : "Open your wallet"}>
      <p className="muted">
        Your wallet is a smart account on Stellar testnet, unlocked with a passkey (Face ID, Touch
        ID or your device PIN). No seed phrase.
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
            Wallet creation is waiting for the testnet fee sponsor and the Arrha policy contract.
            Until then, use the demo wallet.
          </p>
        )}
        <button className="btn" onClick={wallet.connect} disabled={!!wallet.busy}>
          {wallet.busy === "connect" ? "Waiting for passkey…" : "I already have a wallet"}
        </button>
        <button className="btn btn-ghost" onClick={wallet.startDemo} disabled={!!wallet.busy}>
          Try with a demo wallet <MockBadge title="Demo wallet: made-up address, cannot sign" />
        </button>
      </div>
      <ActionError message={wallet.error} />
    </Card>
  );
}

function SignedIn({ session, wallet }: { session: WalletSession; wallet: Wallet }) {
  const backend = useHoldBackend();
  const focusId = useSearchParams().get("hold");
  const { value: balances, error: balancesError } = useBalances(session.address, HOLD_TOKEN);
  // MOCK convenience: the mock shows every open request in this browser. A
  // real backend shows only the request the guest's link points to.
  const requests = useHolds({ status: ["requested"] });
  const mine = useHolds({ payer: session.address });

  const ordered = [...requests].sort((a, b) => (a.id === focusId ? -1 : b.id === focusId ? 1 : 0));
  const active = mine.filter((h) => h.status === "active");

  return (
    <>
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
            <MockBadge title="Demo wallet: made-up address, cannot sign" />
          )}
        </div>
        <div className="balances" data-testid="balances">
          <div className="balance">
            <span className="balance-label">Available</span>
            <span className="balance-value">{balances ? formatUsdc(balances.available) : "—"}</span>
          </div>
          <div className="balance balance-held">
            <span className="balance-label">Held</span>
            <span className="balance-value">{balances ? formatUsdc(balances.held) : "—"}</span>
          </div>
          <div className="balance balance-total">
            <span className="balance-label">Total USDC</span>
            <span className="balance-value">{balances ? formatUsdc(balances.total) : "—"}</span>
          </div>
        </div>
        {balancesError && (
          <p className="error" role="alert">
            Could not refresh balances ({balancesError}). The figures above may be out of date.
          </p>
        )}
        {backend?.isMock && (
          <p className="hint">
            <MockBadge /> Balances are invented by the mock backend (500 test USDC per wallet), not
            read from chain.
          </p>
        )}
      </Card>

      <Card title={`Hold requests (${requests.length})`}>
        {ordered.length === 0 ? (
          <p className="empty">No requests. A merchant will share a link or QR code with you.</p>
        ) : (
          <ul className="hold-list">
            {ordered.map((h) => (
              <RequestRow key={h.id} hold={h} focused={h.id === focusId} wallet={wallet} />
            ))}
          </ul>
        )}
      </Card>

      <Card title={`Active holds (${active.length})`}>
        {active.length === 0 ? (
          <p className="empty">Nothing is held right now.</p>
        ) : (
          <ul className="hold-list">
            {active.map((h) => (
              <li key={h.id} className="hold">
                <div className="hold-main">
                  <div>
                    <p className="hold-ref">{h.merchantName}</p>
                    <p className="muted small">
                      {h.reference} · releases by {formatDate(h.expiresAt)}
                      {h.ruleId !== null && <> · rule #{h.ruleId}</>}
                    </p>
                  </div>
                  <div className="hold-figs">
                    <p className="amount">{formatUsdc(h.authorized - h.captured)} USDC</p>
                    <StatusPill status={h.status} />
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <SendCard wallet={wallet} available={balances?.available ?? null} />

      <History holds={mine} />
    </>
  );
}

function RequestRow({
  hold,
  focused,
  wallet,
}: {
  hold: HoldRecord;
  focused: boolean;
  wallet: Wallet;
}) {
  const backend = useHoldBackend();
  const { busy, error, run } = useAction();

  const act = (kind: "approve" | "decline") => {
    run(async () => {
      const b = requireBackend(backend);
      const signer = await wallet.signer();
      if (!signer) throw new Error("Open your wallet first");
      if (kind === "approve") await b.approveHold(hold.id, signer);
      else await b.declineHold(hold.id, signer.address);
    });
  };

  return (
    <li className={`hold ${focused ? "hold-focus" : ""}`} data-testid="wallet-request">
      <div className="hold-main">
        <div>
          <p className="hold-ref">{hold.merchantName}</p>
          <p className="muted small">
            {hold.reference} · hold until {formatDate(hold.expiresAt)}
          </p>
        </div>
        <div className="hold-figs">
          <p className="amount">{formatUsdc(hold.authorized)} USDC</p>
        </div>
      </div>
      <p className="fineprint">
        The funds stay in your account but are reserved. The merchant can take at most{" "}
        {formatUsdc(hold.authorized)} USDC, and nothing after {formatDate(hold.expiresAt)}.
      </p>
      <div className="hold-actions">
        <button className="btn btn-primary" disabled={busy} onClick={() => act("approve")}>
          Approve hold
        </button>
        <button className="btn btn-ghost" disabled={busy} onClick={() => act("decline")}>
          Decline
        </button>
        {backend?.isMock && (
          <MockBadge title="Mock: approval is recorded without a passkey signature" />
        )}
      </div>
      <ActionError message={error} />
    </li>
  );
}

/**
 * Payer spend. Always routed through the account's `execute` (see PayerSigner),
 * and it can never dip into held funds: the guard enforces balance >= held.
 */
function SendCard({ wallet, available }: { wallet: Wallet; available: bigint | null }) {
  const backend = useHoldBackend();
  const [to, setTo] = useState("");
  const [amount, setAmount] = useState("");
  const { busy, error, run } = useAction();
  const [sent, setSent] = useState<string | null>(null);

  const submit = () => {
    setSent(null);
    run(
      async () => {
        const b = requireBackend(backend);
        const signer = await wallet.signer();
        if (!signer) throw new Error("Open your wallet first");
        const value = parseUsdc(amount);
        await b.payerTransfer(signer, HOLD_TOKEN, to.trim(), value);
        return value;
      },
      (value) => {
        setSent(`Sent ${formatUsdc(value)} USDC`);
        setAmount("");
      },
    );
  };

  return (
    <Card
      title="Send USDC"
      aside={backend?.isMock ? <MockBadge title="Mock: no transfer is submitted" /> : undefined}
    >
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <label>
          To (G… or C… address)
          <input value={to} onChange={(e) => setTo(e.target.value)} required spellCheck={false} />
        </label>
        <label>
          Amount (USDC)
          {available !== null && (
            <span className="muted"> · up to {formatUsdc(available)} available</span>
          )}
          <input
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            required
            aria-label="Send amount (USDC)"
          />
        </label>
        <ActionError message={error} />
        {sent && (
          <p className="success" role="status">
            {sent}
          </p>
        )}
        <button className="btn" type="submit" disabled={busy}>
          {busy ? "Sending…" : "Send"}
        </button>
        <p className="fineprint">
          Held funds cannot be sent until the merchant captures or releases them, or the hold
          expires.
        </p>
      </form>
    </Card>
  );
}

const EVENT_LABEL: Record<HoldEvent["kind"], string> = {
  requested: "Requested",
  approved: "You approved",
  declined: "You declined",
  cancelled: "Merchant withdrew request",
  captured: "Captured",
  released: "Released to you",
  expired: "Expired, released to you",
};

function History({ holds }: { holds: HoldRecord[] }) {
  const rows = holds
    .flatMap((h) => h.events.filter((e) => e.kind !== "requested").map((e) => ({ h, e })))
    .sort((a, b) => b.e.at.localeCompare(a.e.at));
  return (
    <Card title="History">
      {rows.length === 0 ? (
        <p className="empty">No activity yet.</p>
      ) : (
        <ul className="history">
          {rows.map(({ h, e }, i) => (
            <li key={`${h.id}-${i}`}>
              <span className="muted small">{formatDate(e.at)}</span>
              <span>
                {EVENT_LABEL[e.kind]} · {h.merchantName}
              </span>
              <span className="amount">{e.amount !== undefined ? formatUsdc(e.amount) : ""}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
