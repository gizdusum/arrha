"use client";

import { useEffect, useState } from "react";
import { TxLink, formatDateTime } from "@/components/ui";
import { formatUsdc } from "@/lib/arrha/amount";
import { useT } from "@/lib/i18n/client";
import { rich } from "@/lib/i18n/rich";
import { msg, type T } from "@/lib/i18n/translate";
import type { Feed, FeedItem, FeedKind } from "@/lib/public-chain/feed";
import { accountUrl, shorten } from "@/lib/testnet-proof";

const WORD: Record<FeedKind, string> = {
  hold: msg("Hold##noun"),
  capture: msg("Capture##noun"),
  release: msg("Release##noun"),
};

function what(i: FeedItem, t: T): string {
  const amount = t.number(formatUsdc(BigInt(i.amount)));
  if (i.kind === "hold") return t("{amount} held", { amount });
  if (i.kind === "release") return t("{amount} released", { amount });
  if (i.remaining === undefined) return t("{amount} captured", { amount });
  const left = t.number(formatUsdc(BigInt(i.remaining)));
  return t("{amount} captured, {left} still held", { amount, left });
}

type State = { phase: "loading" } | { phase: "done"; feed: Feed };

/**
 * Recent Arrha holds, captures and releases, read from Stellar testnet through this app's own
 * cached `GET /api/chain/ledger`. Fails soft: if the chain or the route does not answer, it
 * says so and the rest of the page stands. Rows reserve their height while loading, so the
 * section never shifts the page when the answer comes.
 */
export function LedgerFeed({ limit = 6, compact = false }: { limit?: number; compact?: boolean }) {
  const t = useT();
  const [state, setState] = useState<State>({ phase: "loading" });

  useEffect(() => {
    const ctl = new AbortController();
    fetch("/api/chain/ledger", { signal: ctl.signal, headers: { accept: "application/json" } })
      .then((r) =>
        r.ok ? (r.json() as Promise<Feed>) : Promise.reject(new Error(String(r.status))),
      )
      .then((feed) => setState({ phase: "done", feed }))
      .catch((e: unknown) => {
        if (ctl.signal.aborted) return;
        setState({
          phase: "done",
          feed: { ok: false, reason: e instanceof Error ? e.message : "error", fetchedAt: "" },
        });
      });
    return () => ctl.abort();
  }, []);

  const items = state.phase === "done" && state.feed.ok ? state.feed.items.slice(0, limit) : [];
  const status =
    state.phase === "loading"
      ? "loading"
      : !state.feed.ok
        ? "unavailable"
        : items.length === 0
          ? "empty"
          : "ready";

  return (
    <div
      className={compact ? "feed feed-compact" : "feed"}
      data-testid="ledger-feed"
      data-state={status}
      aria-busy={status === "loading"}
    >
      {status === "loading" && (
        <ul className="feed-list" aria-label={t("Loading recent holds from testnet")}>
          {Array.from({ length: Math.min(limit, 4) }, (_, i) => (
            <li key={i} className="feed-row feed-skeleton" aria-hidden="true" />
          ))}
        </ul>
      )}
      {status === "unavailable" && (
        <p className="feed-note" role="status">
          {t(
            "Stellar testnet did not answer just now, so there is nothing live to show. The contract IDs below still link to every record on stellar.expert.",
          )}
        </p>
      )}
      {status === "empty" && (
        <p className="feed-note">
          {t(
            "No Arrha holds on testnet in the last few days. The testnet RPC keeps about a week of events.",
          )}
        </p>
      )}
      {status === "ready" && (
        <ul
          className="feed-list"
          aria-label={t("Recent Arrha holds on Stellar testnet, newest first")}
        >
          {items.map((i) => (
            <li key={i.id} className={`feed-row feed-${i.kind}`}>
              <span className={`feed-kind feed-kind-${i.kind}`}>{t(WORD[i.kind])}</span>
              <span className="feed-what">
                <span className="feed-amount">{what(i, t)}</span>
                <span className="feed-who">
                  {rich(
                    t,
                    "wallet <a>{wallet}</a> to merchant <b>{merchant}</b>",
                    {
                      a: (c) => (
                        <a href={accountUrl(i.account)} target="_blank" rel="noopener noreferrer">
                          <code>{c}</code>
                        </a>
                      ),
                      b: (c) => (
                        <a href={accountUrl(i.merchant)} target="_blank" rel="noopener noreferrer">
                          <code>{c}</code>
                        </a>
                      ),
                    },
                    { wallet: shorten(i.account, 4, 4), merchant: shorten(i.merchant, 4, 4) },
                  )}
                </span>
              </span>
              <time className="feed-time" dateTime={i.at}>
                {formatDateTime(i.at, { t })}
              </time>
              <TxLink hash={i.txHash} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
