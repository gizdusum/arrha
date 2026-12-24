/**
 * A saved wallet the current factory does not know: from a factory a redeploy retired (21 and
 * 24 Dec), or from before a testnet reset, which removes every wallet and contract. The relay serves only wallets the current factory vouches for (`NOT_ARRHA_WALLET`, audit F2),
 * so such a wallet can no longer get test USDC, approve or send. The relay check stays: the app
 * recognises the refusal and offers a new wallet instead of printing the code.
 *
 * Pure TypeScript, no React, so the node test runner can check it (stale-wallet.test.ts).
 */
import { msg } from "../i18n/translate.ts";

/** The relay's and this app's reason for a wallet the current factory does not vouch for. */
export const STALE_WALLET_CODE = "NOT_ARRHA_WALLET";

/** The card that replaces the account when the saved wallet is stale. */
export const STALE_WALLET_COPY = {
  title: msg("Time for a new test wallet"),
  body: msg(
    "This test wallet is from an older version of Arrha, or from before the test network was reset. Create a new one to keep testing. Test money only, nothing real is lost.",
  ),
  create: msg("Create a new wallet"),
  creating: msg("Creating wallet…"),
  signOut: msg("Sign out"),
} as const;

/** The same news in one line, where a refusal shows as text (the desk, a failed action). */
export const STALE_WALLET_LINE = msg(
  "This test wallet is from an older version of Arrha, or from before the test network was reset, so it can no longer be used. Create a new wallet to keep testing. Test money only, nothing real is lost.",
);

/** Where the reason can sit on a thrown value: `code` (wallet errors) or `reason` (relay). */
function own(e: object, key: "code" | "reason"): unknown {
  return key in e ? (e as Record<string, unknown>)[key] : undefined;
}

/**
 * True when `e`, or one of its causes, says the wallet is not from the current factory: the
 * relay's refusal (`reason`), this app's own check (`code`), or a message that carries the
 * relay's reason in brackets.
 */
export function isStaleWalletError(e: unknown): boolean {
  let cur: unknown = e;
  for (let depth = 0; depth < 5 && cur !== null && typeof cur === "object"; depth++) {
    if (own(cur, "code") === STALE_WALLET_CODE || own(cur, "reason") === STALE_WALLET_CODE)
      return true;
    if (cur instanceof Error && cur.message.includes(`(${STALE_WALLET_CODE})`)) return true;
    cur = cur instanceof Error ? cur.cause : undefined;
  }
  return typeof e === "string" && e.includes(`(${STALE_WALLET_CODE})`);
}
