/**
 * Guards for the 20 to 22 Dec 2026 incidents (docs/sealed-fixes.md): each test fails if the
 * fix is undone.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DEFAULT_ADD_HOLD_FEE_CEILING_STROOPS,
  DEFAULT_CREATE_WALLET_FEE_CEILING_STROOPS,
  DEFAULT_FEE_CEILING_STROOPS,
  feeCeilings,
  loadConfig,
  readEnv,
} from "../src/config.ts";
import { DENY_REASONS, deny } from "../src/errors.ts";
import { HEADROOM_SHARE, headroom, headroomText } from "../src/fee-headroom.ts";

const EM_DASH = String.fromCharCode(0x2014);

/** Through a `number` parameter, so the check stays a real comparison for the linter. */
function atLeast(value: number, min: number) {
  assert.ok(value >= min, `${String(value)} is under ${String(min)}`);
}

describe("sealed: fee ceilings (22 Dec, wallet creation refused at 0.6 XLM)", () => {
  it("the code defaults are at least the documented values", () => {
    atLeast(DEFAULT_CREATE_WALLET_FEE_CEILING_STROOPS, 20_000_000);
    atLeast(DEFAULT_ADD_HOLD_FEE_CEILING_STROOPS, 15_000_000);
    atLeast(DEFAULT_FEE_CEILING_STROOPS, 2_500_000);
    const c = feeCeilings({});
    assert.ok(c.createWallet >= 20_000_000 && c.addHold >= 15_000_000);
  });

  it("the documented 22 Dec costs fit: steady ones within 60 %, the TTL catch-up under the cap", () => {
    const c = feeCeilings({});
    const lines = headroom(
      { createWallet: 6_085_116, addHold: 6_449_341, release: 9_195 },
      { ...c },
    );
    for (const l of lines) assert.ok(l.ok, headroomText(l));
    // The once-a-day deployment that also pays the factory's TTL catch-up must still go through.
    assert.ok(12_056_055 < c.createWallet);
  });
});

describe("sealed: faucet default of 250 test USDC (PR #8)", () => {
  const none = "/nonexistent/testnet.env";

  it("the default config loads, and its budget buys one 250 drip at the price cap", () => {
    const { faucet } = loadConfig(readEnv({}, none));
    assert.equal(faucet.amount, "250");
    assert.ok(
      Number(faucet.xlmBudgetPerDay) >= Number(faucet.amount) * Number(faucet.maxXlmPerUsdc),
    );
  });

  it("a server env whose budget cannot buy one drip is refused at start, with the reason", () => {
    assert.throws(
      () => loadConfig(readEnv({ ARRHA_FAUCET_XLM_BUDGET_PER_DAY: "250" }, none)),
      /faucet\.xlmBudgetPerDay must cover at least one drip/,
    );
  });
});

describe("sealed: honest fee refusal copy", () => {
  it("FEE_LIMIT_EXCEEDED does not blame network fees, and says nothing was sent", () => {
    for (const [reason, spec] of Object.entries(DENY_REASONS)) {
      if (spec.code !== "FEE_LIMIT_EXCEEDED") continue;
      assert.doesNotMatch(spec.message, /network fees? (are|is) high/i, reason);
      assert.match(spec.message, /Nothing was sent/, reason);
    }
    assert.equal(deny("FEE_OVER_CEILING").code, "FEE_LIMIT_EXCEEDED");
  });
});

describe("sealed: every refusal reaches people as plain words", () => {
  it("each reason has a short sentence without codes, brackets or em dashes", () => {
    for (const [reason, spec] of Object.entries(DENY_REASONS)) {
      const m = spec.message;
      assert.ok(m.trim().length >= 8, `${reason}: no copy`);
      assert.match(m, /[.!?]$/, `${reason}: not a sentence`);
      assert.ok(!m.includes(reason), `${reason}: the copy repeats its code`);
      assert.doesNotMatch(m, /\b[A-Z]{2,}_[A-Z_]+\b/, `${reason}: a code in the copy`);
      assert.ok(!m.includes(EM_DASH), `${reason}: em dash`);
    }
  });
});

describe("fee headroom judgement", () => {
  it("flags a fee above 60 % of its ceiling and keeps one at or under it", () => {
    const ceilings = { createWallet: 100, addHold: 100, capture: 100, release: 100 };
    const one = (fee: number) => {
      const [line] = headroom({ capture: fee }, ceilings);
      assert.ok(line);
      return line;
    };
    const [under, at, over] = [one(59), one(60), one(80)];
    assert.equal(HEADROOM_SHARE, 0.6);
    assert.ok(under.ok && at.ok);
    assert.equal(over.ok, false);
    assert.equal(over.percent, 80);
    assert.match(headroomText(over), /^capture: .* \(80 %\) OVER 60 %/);
  });

  it("22 Dec's capture (2,000,412 of 2,500,000) is flagged: the reason this check exists", () => {
    const [line] = headroom({ capture: 2_000_412 }, { ...feeCeilings({}) });
    assert.equal(line?.ok, false);
  });
});
