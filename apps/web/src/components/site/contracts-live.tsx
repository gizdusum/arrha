"use client";

import { useEffect, useState } from "react";
import { useT } from "@/lib/i18n/client.tsx";
import type { ContractsReport } from "@/lib/public-chain/contracts";
import { PROOF_CONTRACTS, contractUrl } from "@/lib/testnet-proof";
import { ExplorerLink } from "./explorer-link";

type State = { phase: "loading" } | { phase: "done"; report: ContractsReport };

/**
 * The deployed contracts, read live from testnet through `GET /api/chain/contracts`: each
 * one's wasm hash next to the hash this repository builds. Fails soft: without an answer it
 * still lists the contract IDs, with links to check them on stellar.expert.
 */
export function ContractsLive() {
  const t = useT();
  const [state, setState] = useState<State>({ phase: "loading" });

  useEffect(() => {
    const ctl = new AbortController();
    fetch("/api/chain/contracts", { signal: ctl.signal })
      .then((r) => (r.ok ? (r.json() as Promise<ContractsReport>) : Promise.reject(new Error())))
      .then((report) => setState({ phase: "done", report }))
      .catch(() => {
        if (!ctl.signal.aborted) {
          setState({ phase: "done", report: { ok: false, reason: "error", fetchedAt: "" } });
        }
      });
    return () => ctl.abort();
  }, []);

  const report = state.phase === "done" ? state.report : null;
  const live = report?.ok ? report.contracts : null;

  return (
    <div
      data-testid="contracts-live"
      data-state={state.phase === "loading" ? "loading" : report?.ok ? "ready" : "unavailable"}
    >
      <div className="doc-grid">
        {PROOF_CONTRACTS.map((c) => {
          const read = live?.find((r) => r.id === c.id);
          const match = read ? read.wasm !== null && read.wasm === read.expectedWasm : null;
          const unanswered = match === null && state.phase === "done";
          return (
            <article className="doc-card" key={c.id}>
              <h3>
                <code>{c.name}</code>
              </h3>
              <p>{t(c.role)}</p>
              <ExplorerLink
                t={t}
                href={contractUrl(c.id)}
                id={c.id}
                name={t("{name} contract", { name: c.name })}
              />
              <p className="doc-hash">
                {t("Wasm on testnet: {hash}", {
                  hash:
                    state.phase === "loading"
                      ? t("reading…")
                      : (read?.wasm ?? t("not read just now")),
                })}
              </p>
              {match === true && (
                <p className="doc-check doc-check-ok">
                  <span aria-hidden="true">✓</span> {t("Matches the wasm this repository builds")}
                </p>
              )}
              {match === false && (
                <p className="doc-check doc-check-no">
                  <span aria-hidden="true">✕</span>{" "}
                  {t("Does not match {hash}… from the repository", {
                    hash: read?.expectedWasm.slice(0, 8) ?? "",
                  })}
                </p>
              )}
              {unanswered && (
                <p className="doc-check doc-check-unknown">
                  {t("Testnet did not answer just now. Check the ID on stellar.expert.")}
                </p>
              )}
            </article>
          );
        })}
      </div>
      {report?.ok && (
        <p className="proof-note">
          {t("Read from Stellar testnet at ledger {ledger}.", { ledger: report.latestLedger })}
        </p>
      )}
    </div>
  );
}
