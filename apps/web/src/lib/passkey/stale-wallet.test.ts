import assert from "node:assert/strict";
import { test } from "node:test";
import { errorText } from "../arrha/action.ts";
import { HoldError } from "../arrha/types.ts";
import { actionFailure, walletErrorText } from "../../app/(app)/wallet/wallet-copy.ts";
import {
  STALE_WALLET_CODE,
  STALE_WALLET_COPY,
  STALE_WALLET_LINE,
  isStaleWalletError,
} from "./stale-wallet.ts";

/** Same shape as relay-client.ts `RelayRefusal` (which needs the Next alias to import). */
class Refusal extends Error {
  readonly reason: string;
  readonly code: string;
  constructor(message: string, reason: string, code: string) {
    super(`${message} (${reason})`);
    this.reason = reason;
    this.code = code;
  }
}
const relayStale = () =>
  new Refusal(
    "This is not an Arrha wallet (one the Arrha factory deployed).",
    STALE_WALLET_CODE,
    "UNAUTHORIZED",
  );
/** Same shape as smart-account.ts `PasskeyWalletError`. */
class WalletError extends Error {
  readonly code: string;
  constructor(code: string, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.code = code;
  }
}

test("the relay's refusal, this app's own check and a wrapped cause are all a stale wallet", () => {
  assert.equal(isStaleWalletError(relayStale()), true);
  assert.equal(
    isStaleWalletError(new WalletError(STALE_WALLET_CODE, "The factory does not vouch")),
    true,
  );
  assert.equal(isStaleWalletError(new Error("Approve failed", { cause: relayStale() })), true);
  assert.equal(isStaleWalletError("The test USDC faucet failed: no (NOT_ARRHA_WALLET)"), true);
});

test("other refusals are not a stale wallet", () => {
  assert.equal(isStaleWalletError(new Refusal("No such hold.", "HOLD_NOT_FOUND", "X")), false);
  assert.equal(isStaleWalletError(new WalletError("NOT_FOUND", "No passkey")), false);
  assert.equal(isStaleWalletError(new HoldError("NOT_FOUND", "Hold not found")), false);
  assert.equal(isStaleWalletError(null), false);
  assert.equal(isStaleWalletError("NOT_ARRHA_WALLET"), false);
});

test("no screen text carries the raw code; the card says what to do in plain words", () => {
  const shown = [
    errorText(relayStale()),
    actionFailure(relayStale(), {}).error,
    walletErrorText(relayStale(), "create"),
    walletErrorText(new WalletError(STALE_WALLET_CODE, "x"), "connect"),
    STALE_WALLET_LINE,
    ...Object.values(STALE_WALLET_COPY),
  ];
  for (const t of shown) {
    assert.doesNotMatch(t, /NOT_ARRHA_WALLET|[A-Z]{3,}_[A-Z_]+/, t);
    assert.ok(!t.includes(String.fromCharCode(0x2014)), t);
  }
  assert.equal(errorText(relayStale()), STALE_WALLET_LINE);
  assert.match(STALE_WALLET_COPY.body, /older version of Arrha, or from before the .* was reset/);
  assert.match(STALE_WALLET_COPY.body, /nothing real is lost/);
  assert.equal(actionFailure(relayStale(), {}).moved, "Nothing moved.");
});

test("a relay refusal's bracketed reason stays out of the main text", () => {
  const r = new Refusal("No such hold.", "HOLD_NOT_FOUND", "UNAUTHORIZED");
  assert.equal(errorText(r), "No such hold.");
  assert.equal(actionFailure(r, {}).error, "No such hold.");
  // A message that only looks like it ends in a code, without a `reason`, is left alone.
  assert.equal(errorText(new Error("Amount (USDC)")), "Amount (USDC)");
  // The network-down wording still reads the raw message.
  const down = new Refusal("Chain state is unavailable", "CHAIN_STATE_UNAVAILABLE", "X");
  assert.match(actionFailure(down, {}).error, /did not answer/);
});
