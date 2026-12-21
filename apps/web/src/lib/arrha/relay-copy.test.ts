/**
 * Sealed (docs/sealed-fixes.md): every refusal the relay or faucet can send reaches the main UI
 * as plain words, never as a code like "(NOT_ARRHA_WALLET)". The reasons come from the relay's
 * own catalogue, so a new reason is checked here the day it is added.
 */
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { DENY_REASONS } from "../../../../../packages/relay/src/errors.ts";
import { actionFailure, walletErrorText } from "../../app/(app)/wallet/wallet-copy.ts";
import { STALE_WALLET_LINE, isStaleWalletError } from "../passkey/stale-wallet.ts";
import { errorText } from "./action.ts";
import { RelayClient } from "./chain/relay-client.ts";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

/** The relay's own answer for a refusal (packages/relay/src/handlers.ts `deniedResponse`). */
function refuseWith(reason: keyof typeof DENY_REASONS) {
  const spec = DENY_REASONS[reason];
  globalThis.fetch = () =>
    Promise.resolve(
      Response.json(
        { success: false, error: spec.message, code: spec.code, reason },
        { status: 403 },
      ),
    );
}

const client = new RelayClient("http://x/api/relay", "http://x/api/faucet");
const CODE = /\b[A-Z]{2,}_[A-Z_]+\b/;

async function thrownBy(p: Promise<unknown>): Promise<unknown> {
  try {
    await p;
  } catch (e) {
    return e;
  }
  throw new Error("expected a refusal");
}

test("every relay and faucet reason reaches the screen as words, without its code", async () => {
  for (const reason of Object.keys(DENY_REASONS) as (keyof typeof DENY_REASONS)[]) {
    refuseWith(reason);
    for (const e of [await thrownBy(client.submit("f", [])), await thrownBy(client.drip("C"))]) {
      const shown = [
        errorText(e),
        actionFailure(e, {}).error,
        walletErrorText(e, "create"),
        walletErrorText(e, "connect"),
      ];
      for (const text of shown) {
        assert.doesNotMatch(text, CODE, `${reason}: "${text}"`);
        assert.ok(!text.includes(`(${reason})`), reason);
        assert.ok(text.trim().length > 0, reason);
      }
    }
  }
});

test("a wallet from the retired factory: the relay's refusal always means the new-wallet card", async () => {
  refuseWith("NOT_ARRHA_WALLET");
  for (const e of [await thrownBy(client.drip("C")), await thrownBy(client.submit("f", []))]) {
    assert.equal(isStaleWalletError(e), true);
    assert.equal(errorText(e), STALE_WALLET_LINE);
  }
});

test("the fee refusal is honest: it does not claim network fees are high", async () => {
  refuseWith("FEE_OVER_CEILING");
  const text = errorText(await thrownBy(client.submit("f", [])));
  assert.doesNotMatch(text, /network fees? (are|is) high/i);
  assert.match(text, /costs more than the demo covers/);
});
