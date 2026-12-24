import assert from "node:assert/strict";
import { test } from "node:test";
import { walletErrorText } from "../../app/(app)/wallet/wallet-copy.ts";
import { isNetworkTrouble, readTwice } from "./network-trouble.ts";

const rpcError = { code: -32603, message: "internal error" };

test("an RPC error object and a dropped request are network trouble, a cancel is not", () => {
  assert.equal(isNetworkTrouble(rpcError), true);
  assert.equal(isNetworkTrouble(new TypeError("Load failed")), true);
  assert.equal(isNetworkTrouble(new TypeError("Failed to fetch")), true);
  assert.equal(isNetworkTrouble(new Error("timeout of 20000 ms exceeded")), true);
  assert.equal(isNetworkTrouble(new DOMException("signal timed out", "TimeoutError")), true);
  assert.equal(isNetworkTrouble(new DOMException("not allowed", "NotAllowedError")), false);
  const closed = "The operation either timed out or was not allowed.";
  assert.equal(isNetworkTrouble(new DOMException(closed, "NotAllowedError")), false);
  assert.equal(isNetworkTrouble(new Error("No Arrha wallet was made with this passkey.")), false);
});

test("a read is tried again once after network trouble, never after an answer", async () => {
  let n = 0;
  const flaky = () =>
    ++n === 1 ? Promise.reject(rpcError as unknown as Error) : Promise.resolve(7);
  assert.equal(await readTwice(flaky, 0), 7);
  n = 0;
  const refused = () => (n++, Promise.reject(new Error("no such wallet")));
  await assert.rejects(readTwice(refused, 0), /no such wallet/);
  assert.equal(n, 1);
});

test("network trouble while opening a wallet does not blame the passkey", () => {
  for (const e of [rpcError, new TypeError("Load failed")])
    assert.equal(
      walletErrorText(e, "connect"),
      "The test network did not answer. Try again in a moment.",
    );
});
