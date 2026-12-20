import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { xdr } from "@stellar/stellar-sdk";
import { addr, delegated, variant } from "../src/scval.ts";
import { TESTNET_FACTORY_ID } from "../src/constants.ts";
import { verifyHold, type VerifyReason, type VerifyResult } from "../src/verify.ts";
import {
  LATEST,
  UNTIL,
  addHold,
  contract,
  fakeReader,
  gAddress,
  paramsOf,
  world,
  type World,
} from "./fixtures.ts";

const rule = (w: World, id: number) => {
  const r = w.rules.get(id);
  assert.ok(r, `rule ${String(id)}`);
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

async function passes(change: (w: World) => void, params = {}) {
  const w = world();
  change(w);
  const r = await verifyHold(fakeReader(w), { ...paramsOf(w), ...params });
  assert.equal(outcome(r), "OK", r.ok ? "" : r.detail);
}

describe("verifyHold: a real hold", () => {
  it("passes and reports amount, captured, remaining, expiry and ledger", async () => {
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
        ledger: LATEST,
        balance: 1_000n,
        heldTotal: 140n,
      },
    });
  });

  it("passes with just over the margin left", () => passes((w) => (w.latest = UNTIL - 121)));

  it("passes on the last ledger before expiry when the caller asks for no margin", () =>
    passes((w) => (w.latest = UNTIL - 1), { minLedgersLeft: 0 }));

  it("passes for a contract merchant", async () => {
    const w = world();
    const m = contract();
    rule(w, 1).signers = [delegated(m)];
    hold(w).merchant = m;
    const r = await verifyHold(fakeReader(w), { ...paramsOf(w), merchant: m });
    assert.equal(outcome(r), "OK");
  });

  it("accepts other holds, open or closed, for any merchant", () =>
    passes((w) => {
      addHold(w, gAddress());
      addHold(w, gAddress(), true);
      addHold(w, w.merchant);
    }));

  it("reports the newest ledger its reads saw", async () => {
    const w = world();
    w.readLedger.set("get_holds", LATEST + 2);
    const r = await verifyHold(fakeReader(w), paramsOf(w));
    assert.equal(r.ok && r.hold.ledger, LATEST + 2);
  });
});

describe("verifyHold: step 1, factory and account code", () => {
  it("rejects a fake factory running another wasm that vouches for the account", () =>
    refused((w) => (w.factoryWasm = "22".repeat(32)), "FACTORY_NOT_ARRHA"));
  it("rejects a factory address with no wasm", () =>
    refused((w) => (w.factoryWasm = null), "FACTORY_NOT_ARRHA"));
  it("rejects a factory address the chain knows nothing about", () =>
    refused(() => undefined, "FACTORY_NOT_ARRHA", { factory: contract() }));
  it("accepts another factory wasm only when the caller names it", () =>
    passes((w) => (w.factoryWasm = "33".repeat(32)), { factoryWasmHash: "33".repeat(32) }));
  it("defaults to the testnet factory", async () => {
    const w = world();
    w.factory = TESTNET_FACTORY_ID;
    const { factory: _omit, ...rest } = paramsOf(w);
    assert.equal(outcome(await verifyHold(fakeReader(w), rest)), "OK");
  });
  it("rejects an account the factory did not deploy (late guard)", () =>
    refused((w) => w.vouched.clear(), "NOT_FACTORY_ACCOUNT"));
  it("rejects a factory pinned to another policy", () =>
    refused((w) => (w.factoryConfig.policy = contract()), "FACTORY_MISMATCH"));
  it("rejects a factory pinned to another token", () =>
    refused((w) => (w.factoryConfig.token = contract()), "FACTORY_MISMATCH"));
  it("rejects a factory pinned to another wasm", () =>
    refused((w) => (w.factoryConfig.wasm = "11".repeat(32)), "FACTORY_MISMATCH"));
  it("rejects an account that is not the kit wasm", () =>
    refused((w) => (w.wasm = "00".repeat(32)), "ACCOUNT_NOT_KIT"));
  it("rejects a contract with no wasm (a SAC)", () =>
    refused((w) => (w.wasm = null), "ACCOUNT_NOT_KIT"));
  it("names a SAC as not a kit account even though its rule reads fail", async () => {
    const w = world();
    const r = await verifyHold(fakeReader(w), { ...paramsOf(w), account: w.token });
    assert.equal(outcome(r), "ACCOUNT_NOT_KIT");
  });
  it("accepts another wasm only when the caller and the factory both name it", () =>
    passes(
      (w) => {
        w.wasm = "ab".repeat(32);
        w.factoryConfig.wasm = "ab".repeat(32);
      },
      { accountWasmHash: "ab".repeat(32) },
    ));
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

describe("verifyHold: step 3, no other rules", () => {
  it("rejects the reviewer's drain rule: CallContract(token), payer signer, no policy", () =>
    refused((w) => {
      w.rules.set(2, {
        id: 2,
        type: variant("CallContract", addr(w.token)),
        signers: [delegated(gAddress())],
        policies: [],
        validUntil: null,
      });
    }, "UNEXPECTED_RULE"));
  it("rejects a hold-shaped rule with no hold record", () =>
    refused((w) => {
      addHold(w, gAddress());
      w.otherHolds.pop();
    }, "UNEXPECTED_RULE"));
  it("rejects the main rule when the policy has no record for it", () =>
    refused((w) => (w.hold = null), "UNEXPECTED_RULE"));
  it("rejects another hold's rule with an extra signer", () =>
    refused((w) => {
      rule(w, addHold(w, gAddress())).signers.push(delegated(gAddress()));
    }, "UNEXPECTED_RULE"));
  it("rejects another hold's rule with an extra policy", () =>
    refused((w) => {
      rule(w, addHold(w, gAddress())).policies.push(contract());
    }, "UNEXPECTED_RULE"));
  it("rejects another hold's rule that is not CallContract(token)", () =>
    refused((w) => {
      rule(w, addHold(w, gAddress())).type = variant("Default");
    }, "UNEXPECTED_RULE"));
  it("rejects records that claim rule 0", () =>
    refused((w) => {
      addHold(w, gAddress());
      const other = w.otherHolds[0];
      assert.ok(other);
      other.ruleId = 0;
    }, "HOLD_MISMATCH"));
  it("reports a hold record whose rule is gone", () =>
    refused((w) => {
      const id = addHold(w, gAddress());
      w.rules.delete(id);
      w.rules.set(99, { ...rule(w, 1), id: 99 });
    }, "RULE_NOT_FOUND"));
});

describe("verifyHold: step 4, the hold rule", () => {
  it("reports a rule the policy has no hold on", () =>
    refused(() => undefined, "HOLD_NOT_FOUND", { ruleId: 7 }));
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
  it("rejects the hold for the wrong merchant", () =>
    refused(() => undefined, "RULE_SIGNERS_MISMATCH", { merchant: gAddress() }));
});

describe("verifyHold: step 5, the policy's record", () => {
  it("rejects a record for another merchant", () =>
    refused((w) => (hold(w).merchant = gAddress()), "HOLD_MISMATCH"));
  it("rejects a record for another token", () =>
    refused((w) => (hold(w).token = contract()), "HOLD_MISMATCH"));
  it("rejects a record for another rule", () =>
    refused((w) => (hold(w).ruleId = 2), "HOLD_NOT_FOUND"));
  it("rejects a record whose expiry differs from the rule's", () =>
    refused((w) => (hold(w).validUntil = UNTIL + 1), "RULE_EXPIRY_MISMATCH"));
  it("rejects inconsistent amounts", () =>
    refused((w) => (hold(w).captured = 201n), "HOLD_MISMATCH"));
  it("rejects a released hold", () => refused((w) => (hold(w).released = true), "HOLD_RELEASED"));
  it("rejects a fully captured hold", () =>
    refused((w) => (hold(w).captured = 200n), "HOLD_CAPTURED"));
  it("rejects an expired hold", () => refused((w) => (w.latest = UNTIL + 1), "HOLD_EXPIRED"));
  it("rejects a hold on its last capturable ledger", () =>
    refused((w) => (w.latest = UNTIL), "HOLD_EXPIRES_TOO_SOON"));
  it("rejects a hold within the default margin of 120 ledgers", () =>
    refused((w) => (w.latest = UNTIL - 120), "HOLD_EXPIRES_TOO_SOON"));
  it("honours a larger margin", () =>
    refused(() => undefined, "HOLD_EXPIRES_TOO_SOON", { minLedgersLeft: 500 }));
});

describe("verifyHold: step 6, consistent reads", () => {
  it("rejects reads that lie too many ledgers apart", () =>
    refused((w) => w.readLedger.set("get_holds", LATEST - 4), "INCONSISTENT_READS"));
  it("accepts reads within the default spread of 3", () =>
    passes((w) => w.readLedger.set("get_holds", LATEST - 3)));
  it("honours a tighter spread", () =>
    refused((w) => w.readLedger.set("config", LATEST - 1), "INCONSISTENT_READS", {
      maxLedgerSpread: 0,
    }));
});

describe("verifyHold: step 7, the balance covers all holds", () => {
  const heldTotal = async (w: World) => {
    const r = await verifyHold(fakeReader(w), paramsOf(w));
    assert.ok(r.ok, r.ok ? "" : r.detail);
    return r.hold.heldTotal;
  };

  it("passes when the balance covers every active hold", async () => {
    const w = world();
    addHold(w, gAddress());
    addHold(w, w.merchant);
    w.balance = 500n;
    assert.equal(await heldTotal(w), 160n);
  });

  it("passes when the balance exactly covers every active hold", () =>
    passes((w) => {
      addHold(w, gAddress());
      w.balance = 150n;
    }));

  it("rejects a balance below this hold alone", () =>
    refused((w) => (w.balance = 139n), "BALANCE_BELOW_HELD"));

  it("rejects a balance that covers this hold but not the others too", async () => {
    const w = world();
    addHold(w, gAddress());
    addHold(w, gAddress());
    w.balance = 159n;
    const r = await verifyHold(fakeReader(w), paramsOf(w));
    assert.equal(outcome(r), "BALANCE_BELOW_HELD");
    assert.match(r.ok ? "" : r.detail, /balance 159 is below the 160 held/);
  });

  it("ignores expired, released and fully captured holds", async () => {
    const w = world();
    const expired = addHold(w, gAddress());
    const released = addHold(w, gAddress());
    addHold(w, gAddress(), true);
    for (const h of w.otherHolds) {
      if (h.ruleId === expired) h.validUntil = LATEST - 1;
      if (h.ruleId === released) h.released = true;
    }
    w.balance = 140n;
    assert.equal(await heldTotal(w), 140n);
  });

  it("counts a hold that expires on the read's own ledger", () =>
    refused((w) => {
      const id = addHold(w, gAddress());
      const h = w.otherHolds.find((x) => x.ruleId === id);
      assert.ok(h);
      h.validUntil = LATEST;
      w.balance = 149n;
    }, "BALANCE_BELOW_HELD"));
});

describe("verifyHold: fail-closed", () => {
  for (const fn of [
    "latestLedger",
    "contractWasmHash",
    "config",
    "is_arrha_account",
    "get_context_rules_count",
    "get_context_rule",
    "guarded_token",
    "get_holds",
    "get_hold",
    "balance",
  ])
    it(`fails when ${fn} fails`, () =>
      refused(
        (w) =>
          (w.fault = (f) => {
            if (f === fn) throw new Error("fetch failed");
          }),
        "READ_FAILED",
      ));

  it("does not take an unattributed #3000 as a missing rule", async () => {
    const w = world();
    const reader = fakeReader(w);
    const r = await verifyHold(
      {
        ...reader,
        call: (id, fn, args) =>
          fn === "get_context_rule"
            ? Promise.reject(new Error("HostError: Error(Contract, #3000)"))
            : reader.call(id, fn, args),
      },
      paramsOf(w),
    );
    assert.equal(outcome(r), "READ_FAILED");
  });

  it("fails on a malformed return value", async () => {
    const w = world();
    const r = await verifyHold(
      {
        ...fakeReader(w),
        call: () => Promise.resolve({ value: xdr.ScVal.scvU32(1).toXdr("base64"), ledger: LATEST }),
      },
      paramsOf(w),
    );
    assert.equal(outcome(r), "READ_FAILED");
  });

  it("fails on a return value that is not XDR", async () => {
    const w = world();
    const r = await verifyHold(
      { ...fakeReader(w), call: () => Promise.resolve({ value: "not base64!", ledger: LATEST }) },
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
      { factory: gAddress() },
      { minLedgersLeft: -1 },
      { maxLedgerSpread: 1.5 },
    ]) {
      const r = await verifyHold(reader, { ...paramsOf(w), ...bad });
      assert.equal(outcome(r), "INVALID_PARAMS", JSON.stringify(bad));
    }
    assert.deepEqual(reader.calls, []);
  });
});
