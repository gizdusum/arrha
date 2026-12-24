import assert from "node:assert/strict";
import { test } from "node:test";
import { unanswered } from "../arrha/sent.ts";
import { FAUCET_ALREADY_HAD, FAUCET_NO_ANSWER, isFaucetAlreadyGiven } from "./faucet.ts";

class Refusal extends Error {
  readonly reason: string;
  readonly code: string;
  constructor(message: string, reason: string, code: string) {
    super(`${message} (${reason})`);
    this.reason = reason;
    this.code = code;
  }
}

test("22 Dec: the faucet's 'already received' refusal is recognised by its reason", () => {
  const given = new Refusal(
    "This wallet already received test USDC.",
    "FAUCET_ALREADY_GIVEN",
    "RATE_LIMITED",
  );
  assert.equal(isFaucetAlreadyGiven(given), true);
  assert.equal(isFaucetAlreadyGiven(new Error("wrapped", { cause: given })), true);
  // Other faucet refusals stay failures, and words alone do not count.
  assert.equal(isFaucetAlreadyGiven(new Refusal("x", "FAUCET_LIMIT_TOTAL", "RATE_LIMITED")), false);
  assert.equal(isFaucetAlreadyGiven(new Error("This wallet already received test USDC.")), false);
  assert.equal(isFaucetAlreadyGiven("FAUCET_ALREADY_GIVEN"), false);
});

test("what the guest reads instead is calm, plain and has no code", () => {
  assert.equal(FAUCET_ALREADY_HAD, "You already have your test dollars.");
  assert.doesNotMatch(FAUCET_ALREADY_HAD, /failed|error|[A-Z]{2,}_[A-Z]/i);
  assert.ok(!FAUCET_ALREADY_HAD.includes(String.fromCharCode(0x2014)));
});

test("no answer from the faucet is no failure: the money may be coming", () => {
  assert.equal(unanswered(new Refusal("x", "NETWORK", "INTERNAL")), true);
  assert.equal(unanswered(new Refusal("x", "FAUCET_LIMIT_TOTAL", "RATE_LIMITED")), false);
  assert.equal(unanswered(new Error("fetch failed")), false);
  assert.match(FAUCET_NO_ANSWER, /may be coming/);
});
