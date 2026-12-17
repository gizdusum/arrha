import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { addr, delegated, variant } from "../src/scval.ts";
import { verifyHold, type VerifyReason, type VerifyResult } from "../src/verify.ts";
import { xdr } from "@stellar/stellar-sdk";
import {
  LATEST,
  UNTIL,
  contract,
  fakeReader,
  gAddress,
  paramsOf,
  world,
  type World,
} from "./fixtures.ts";

const rule = (w: World, id: number) => {
  const r = w.rules.get(id);
  assert.ok(r);
  return r;
};
const hold = (w: World) => {
  assert.ok(w.hold);
  return w.hold;
};

const outcome = (r: VerifyResult): string => (r.ok ? "OK" : r.reason);

async function refused(change: (w: World) => void, reason: VerifyReason, params = {}) {
  const w = world();
  change(w);
  const r = await verifyHold(fakeReader(w), { ...paramsOf(w), ...params });
  assert.equal(outcome(r), reason, r.ok ? "verified" : r.detail);
}

describe("verifyHold: a real hold", () => {
  it("passes and reports amount, captured, remaining and expiry", async () => {
    const w = world();
    const r = await verifyHold(fakeReader(w), paramsOf(w));
    assert.deepEqual(r, {
      ok: true,
      hold: {
        account: w.account,
        ruleId: 1,
        token: w.token,
        merchant: w.merchant,
        amount: 200n,
        captured: 60n,
        remaining: 140n,
        validUntilLedger: UNTIL,
        latestLedger: LATEST,
      },
    });
  });

  it("passes on the expiry ledger itself (valid_until is inclusive)", async () => {
    const w = world();
    w.latest = UNTIL;
    assert.equal((await verifyHold(fakeReader(w), paramsOf(w))).ok, true);
  });

  it("passes for a contract merchant", async () => {
    const w = world();
    const m = contract();
    rule(w, 1).signers = [delegated(m)];
    hold(w).merchant = m;
    assert.equal((await verifyHold(fakeReader(w), { ...paramsOf(w), merchant: m })).ok, true);
  });
});

describe("verifyHold: step 1, account code", () => {
  it("rejects an account that is not the kit wasm", () =>
    refused((w) => (w.wasm = "00".repeat(32)), "ACCOUNT_NOT_KIT"));
  it("rejects a contract with no wasm (a SAC)", () =>
    refused((w) => (w.wasm = null), "ACCOUNT_NOT_KIT"));
  it("accepts another wasm only when the caller asks for it", async () => {
    const w = world();
    w.wasm = "ab".repeat(32);
    const r = await verifyHold(fakeReader(w), { ...paramsOf(w), accountWasmHash: "ab".repeat(32) });
    assert.equal(r.ok, true);
  });
});

describe("verifyHold: step 2, guard on rule 0", () => {
  it("rejects rule 0 that is not Default", () =>
    refused((w) => (rule(w, 0).type = variant("CallContract", addr(w.token))), "GUARD_MISSING"));
  it("rejects rule 0 without the Arrha policy", () =>
    refused((w) => (rule(w, 0).policies = [contract()]), "GUARD_MISSING"));
  it("rejects a guard for another token", () =>
    refused((w) => (w.guardedToken = contract()), "GUARD_TOKEN_MISMATCH"));
  it("rejects an account the policy does not guard", () =>
    refused((w) => (w.guardedToken = null), "GUARD_TOKEN_MISMATCH"));
});

describe("verifyHold: step 3, the hold rule", () => {
  it("reports a missing rule", () => refused(() => undefined, "RULE_NOT_FOUND", { ruleId: 7 }));
  it("rejects a Default rule", () =>
    refused((w) => (rule(w, 1).type = variant("Default")), "RULE_WRONG_TYPE"));
  it("rejects CallContract on another contract", () =>
    refused(
      (w) => (rule(w, 1).type = variant("CallContract", addr(contract()))),
      "RULE_WRONG_TYPE",
    ));
  it("rejects a second signer", () =>
    refused((w) => rule(w, 1).signers.push(delegated(gAddress())), "RULE_SIGNERS_MISMATCH"));
  it("rejects another merchant as signer", () =>
    refused((w) => (rule(w, 1).signers = [delegated(gAddress())]), "RULE_SIGNERS_MISMATCH"));
  it("rejects an External signer", () =>
    refused(
      (w) =>
        (rule(w, 1).signers = [
          variant("External", addr(w.merchant), xdr.ScVal.scvBytes(new Uint8Array(65))),
        ]),
      "RULE_SIGNERS_MISMATCH",
    ));
  it("rejects a rule with no signer", () =>
    refused((w) => (rule(w, 1).signers = []), "RULE_SIGNERS_MISMATCH"));
  it("rejects an extra policy", () =>
    refused((w) => rule(w, 1).policies.push(contract()), "RULE_POLICIES_MISMATCH"));
  it("rejects another policy", () =>
    refused((w) => (rule(w, 1).policies = [contract()]), "RULE_POLICIES_MISMATCH"));
  it("rejects a rule without expiry", () =>
    refused((w) => (rule(w, 1).validUntil = null), "RULE_EXPIRY_MISMATCH"));
});

describe("verifyHold: step 4, the policy's record", () => {
  it("rejects a rule with no hold record", () => refused((w) => (w.hold = null), "HOLD_NOT_FOUND"));
  it("rejects a record for another merchant", () =>
    refused((w) => (hold(w).merchant = gAddress()), "HOLD_MISMATCH"));
  it("rejects a record for another token", () =>
    refused((w) => (hold(w).token = contract()), "HOLD_MISMATCH"));
  it("rejects a record for another rule", () =>
    refused((w) => (hold(w).ruleId = 2), "HOLD_MISMATCH"));
  it("rejects a record whose expiry differs from the rule's", () =>
    refused((w) => (hold(w).validUntil = UNTIL + 1), "RULE_EXPIRY_MISMATCH"));
  it("rejects inconsistent amounts", () =>
    refused((w) => (hold(w).captured = 201n), "HOLD_MISMATCH"));
  it("rejects a released hold", () => refused((w) => (hold(w).released = true), "HOLD_RELEASED"));
  it("rejects a fully captured hold", () =>
    refused((w) => (hold(w).captured = 200n), "HOLD_CAPTURED"));
  it("rejects an expired hold", () => refused((w) => (w.latest = UNTIL + 1), "HOLD_EXPIRED"));
});

describe("verifyHold: fail-closed", () => {
  for (const fn of [
    "latestLedger",
    "contractWasmHash",
    "get_context_rule",
    "guarded_token",
    "get_hold",
  ])
    it(`fails when ${fn} fails`, () =>
      refused(
        (w) =>
          (w.fault = (f) => {
            if (f === fn) throw new Error("fetch failed");
          }),
        "READ_FAILED",
      ));

  it("fails on a malformed return value", async () => {
    const w = world();
    const reader = fakeReader(w);
    const r = await verifyHold(
      { ...reader, call: () => Promise.resolve(xdr.ScVal.scvU32(1).toXdr("base64")) },
      paramsOf(w),
    );
    assert.equal(outcome(r), "READ_FAILED");
  });

  it("fails on a return value that is not XDR", async () => {
    const w = world();
    const r = await verifyHold(
      { ...fakeReader(w), call: () => Promise.resolve("not base64!") },
      paramsOf(w),
    );
    assert.equal(outcome(r), "READ_FAILED");
  });

  it("rejects bad parameters without reading the chain", async () => {
    const w = world();
    const reader = fakeReader(w);
    for (const bad of [
      { account: "nope" },
      { ruleId: 0 },
      { ruleId: -1 },
      { merchant: "G123" },
      { token: gAddress() },
    ]) {
      const r = await verifyHold(reader, { ...paramsOf(w), ...bad });
      assert.equal(outcome(r), "INVALID_PARAMS");
    }
    assert.deepEqual(reader.calls, []);
  });
});
