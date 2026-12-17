import assert from "node:assert/strict";
import { test } from "node:test";
import type { ChainHold, ContextRule } from "./reader.ts";
import {
  ChainHoldVerifier,
  KIT_ACCOUNT_WASM_HASH,
  type VerifierReads,
  type VerifyHoldInput,
} from "./verify.ts";

const ACCOUNT = "CACCOUNTXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX";
const POLICY = "CPOLICYXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX";
const TOKEN = "CTOKENXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX";
const MERCHANT = "GMERCHANTXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX";
const OTHER = "GOTHERXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX";

const input: VerifyHoldInput = {
  account: ACCOUNT,
  ruleId: 3,
  merchant: MERCHANT,
  token: TOKEN,
  policyId: POLICY,
  amount: 200n,
};

interface World {
  ledger: number;
  wasm: string | null;
  rules: Record<number, ContextRule>;
  guarded: string | null;
  hold: ChainHold | null;
}

function world(): World {
  return {
    ledger: 1000,
    wasm: KIT_ACCOUNT_WASM_HASH,
    guarded: TOKEN,
    rules: {
      0: {
        id: 0,
        name: "multisig",
        context_type: ["Default"],
        signers: [["External", "CVERIFIER", new Uint8Array()]],
        policies: [POLICY],
        valid_until: null,
      },
      3: {
        id: 3,
        name: "arrha abc",
        context_type: ["CallContract", TOKEN],
        signers: [["Delegated", MERCHANT]],
        policies: [POLICY],
        valid_until: 2000,
      },
    },
    hold: {
      rule_id: 3,
      token: TOKEN,
      merchant: MERCHANT,
      authorized: 200n,
      captured: 0n,
      valid_until: 2000,
      released: false,
    },
  };
}

function reads(w: World): VerifierReads {
  return {
    latestLedger: () => Promise.resolve(w.ledger),
    contractWasmHash: () => Promise.resolve(w.wasm),
    contextRule: (_a, id) => {
      const r = w.rules[id];
      return r ? Promise.resolve(r) : Promise.reject(new Error("Error(Contract, #3000)"));
    },
    guardedToken: () => Promise.resolve(w.guarded),
    getHold: () => Promise.resolve(w.hold),
  };
}

async function verify(change: (w: World) => void = () => undefined) {
  const w = world();
  change(w);
  return new ChainHoldVerifier(reads(w)).verifyHold(input);
}

async function reason(change: (w: World) => void) {
  const r = await verify(change);
  return r.ok ? "ok" : r.reason;
}

const ruleOf = (w: World, id: number): ContextRule => {
  const r = w.rules[id];
  assert.ok(r);
  return r;
};
const rule3 = (w: World) => ruleOf(w, 3);

test("a real Arrha hold verifies", async () => {
  const r = await verify();
  assert.equal(r.ok, true);
});

test("an account not running the kit wasm is refused", async () => {
  assert.equal(await reason((w) => (w.wasm = "00".repeat(32))), "NOT_KIT_ACCOUNT");
  assert.equal(await reason((w) => (w.wasm = null)), "NOT_KIT_ACCOUNT");
});

test("an account without the guard on rule 0 is refused", async () => {
  assert.equal(await reason((w) => (ruleOf(w, 0).policies = [])), "NO_GUARD");
  assert.equal(
    await reason((w) => (ruleOf(w, 0).context_type = ["CallContract", TOKEN])),
    "NO_GUARD",
  );
  assert.equal(await reason((w) => (w.guarded = OTHER)), "GUARD_TOKEN");
});

test("a self-made hold record without a matching rule is refused", async () => {
  assert.equal(await reason((w) => (rule3(w).signers = [["Delegated", OTHER]])), "RULE_MISMATCH");
  assert.equal(await reason((w) => rule3(w).signers.push(["Delegated", OTHER])), "RULE_MISMATCH");
  assert.equal(await reason((w) => rule3(w).policies.push(OTHER)), "RULE_MISMATCH");
  assert.equal(await reason((w) => (rule3(w).context_type = ["Default"])), "RULE_MISMATCH");
  assert.equal(await reason((w) => (rule3(w).valid_until = 9999)), "RULE_MISMATCH");
  assert.equal(await reason((w) => (rule3(w).valid_until = null)), "RULE_MISMATCH");
});

test("a missing rule is a read failure, never a pass", async () => {
  assert.equal(await reason((w) => delete w.rules[3]), "READ_FAILED");
});

test("hold record mismatches and closed holds are refused", async () => {
  assert.equal(await reason((w) => (w.hold = null)), "NO_HOLD");
  assert.equal(
    await reason((w) => {
      if (w.hold) w.hold.merchant = OTHER;
    }),
    "HOLD_MISMATCH",
  );
  assert.equal(
    await reason((w) => {
      if (w.hold) w.hold.authorized = 199n;
    }),
    "HOLD_MISMATCH",
  );
  assert.equal(
    await reason((w) => {
      if (w.hold) w.hold.released = true;
    }),
    "HOLD_NOT_ACTIVE",
  );
  assert.equal(await reason((w) => (w.ledger = 2001)), "HOLD_NOT_ACTIVE");
});
