/**
 * Guards for the 20 to 22 Dec 2026 incidents (docs/sealed-fixes.md): each test fails if the
 * fix is undone.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  DEFAULT_ADD_HOLD_FEE_CEILING_STROOPS,
  DEFAULT_CREATE_WALLET_FEE_CEILING_STROOPS,
  DEFAULT_FEE_CEILING_STROOPS,
  feeCeilings,
  MAX_FEE_CEILING_STROOPS,
  loadConfig,
  readEnv,
} from "../src/config.ts";
import { DENY_REASONS, deny } from "../src/errors.ts";
import { HEADROOM_SHARE, headroom, headroomText } from "../src/fee-headroom.ts";
import { LEDGERS_PER_DAY, TTL_WARN_DAYS, ttlText, ttlWatch } from "../src/ttl-watch.ts";

const EM_DASH = String.fromCharCode(0x2014);

/** Through a `number` parameter, so the check stays a real comparison for the linter. */
function atLeast(value: number, min: number) {
  assert.ok(value >= min, `${String(value)} is under ${String(min)}`);
}

describe("sealed: fee ceilings (22 Dec, wallet creation refused at 0.6 XLM)", () => {
  it("the code defaults are at least the documented values", () => {
    atLeast(DEFAULT_CREATE_WALLET_FEE_CEILING_STROOPS, 20_000_000);
    atLeast(DEFAULT_ADD_HOLD_FEE_CEILING_STROOPS, 15_000_000);
    atLeast(DEFAULT_FEE_CEILING_STROOPS, 6_000_000);
    const c = feeCeilings({});
    assert.ok(c.createWallet >= 20_000_000 && c.addHold >= 15_000_000);
  });

  it("the documented 22 Dec costs fit: steady ones within 60 %, the TTL catch-up under the cap", () => {
    const c = feeCeilings({});
    const lines = headroom(
      {
        createWallet: 6_085_116,
        addHold: 6_449_341,
        capture: 2_000_412,
        execute: 2_811_260,
        release: 9_195,
      },
      { ...c },
    );
    for (const l of lines) assert.ok(l.ok, headroomText(l));
    // The once-a-day deployment that also pays the factory's TTL catch-up must still go through.
    assert.ok(12_056_055 < c.createWallet);
  });

  it("an operator can raise a ceiling to 5,000 XLM, and no further", () => {
    const none = "/nonexistent/testnet.env";
    const config = (stroops: number) =>
      loadConfig(
        readEnv(
          {
            ARRHA_FEE_CEILING_CREATE_WALLET_STROOPS: String(stroops),
            ARRHA_SPONSOR_FEE_BUDGET_STROOPS_PER_DAY: String(stroops),
          },
          none,
        ),
      );
    // 22 Dec: testnet rent rose about 200 times, a wallet simulated at 1,367,153,840 stroops.
    assert.equal(config(4_000_000_000).feeCeilings.createWallet, 4_000_000_000);
    assert.throws(() => config(MAX_FEE_CEILING_STROOPS + 1));
    // Raising one ceiling leaves the others at their defaults.
    assert.equal(config(4_000_000_000).feeCeilings.capture, DEFAULT_FEE_CEILING_STROOPS);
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
    const ceilings = { createWallet: 100, addHold: 100, capture: 100, execute: 100, release: 100 };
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

  it("22 Dec's capture and send were flagged at the old 0.25 XLM cap, and fit the new one", () => {
    const old = feeCeilings({ ARRHA_FEE_CEILING_STROOPS: 2_500_000 });
    const [capture, send] = headroom({ capture: 2_000_412, execute: 2_811_260 }, old);
    assert.equal(capture?.ok, false);
    assert.equal(send?.ok, false);
    assert.ok(send.fee > old.execute, "the send was refused outright");
    for (const l of headroom({ capture: 2_000_412, execute: 2_811_260 }, feeCeilings({})))
      assert.ok(l.ok, headroomText(l));
  });
});

describe("sealed: contract TTL (22 Dec, the policy had 6 days left)", () => {
  const latest = 6_373_589;
  const days = (d: number) => latest + Math.round(d * LEDGERS_PER_DAY);

  it("warns under 14 days, passes at 14 or more, and flags a missing entry", () => {
    assert.equal(TTL_WARN_DAYS, 14);
    const [short, edge, long, gone] = ttlWatch(
      [
        { name: "policy code", liveUntil: 6_476_554 },
        { name: "edge", liveUntil: days(14) },
        { name: "factory code", liveUntil: days(180) },
        { name: "lost", liveUntil: null },
      ],
      latest,
    );
    assert.ok(short && edge && long && gone);
    assert.equal(short.ok, false);
    assert.equal(short.daysLeft.toFixed(1), "6.0");
    assert.equal(edge.ok, true);
    assert.equal(ttlWatch([{ name: "x", liveUntil: days(13.9) }], latest)[0]?.ok, false);
    assert.equal(long.ok, true);
    assert.equal(gone.ok, false);
    assert.match(ttlText(short), /^ttl: policy code: 6\.0 days left, UNDER 14 days: extend it now/);
    assert.match(ttlText(long), /^ttl: factory code: 180\.0 days left ok$/);
    assert.match(ttlText(gone), /MISSING/);
  });

  it("an entry already past its TTL reads as 0 days, not negative", () => {
    const [past] = ttlWatch([{ name: "p", liveUntil: latest - 10 }], latest);
    assert.ok(past);
    assert.equal(past.daysLeft, 0);
    assert.equal(past.ok, false);
  });
});

describe("sealed: dependencies with known faults stay out of the lockfile (25 Dec)", () => {
  const lock = readFileSync(new URL("../../../pnpm-lock.yaml", import.meta.url), "utf8");
  /** Every version of `name` the lockfile installs, as numbers. */
  const versions = (name: string) =>
    [...lock.matchAll(new RegExp(`^  ${name}@(\\d+)\\.(\\d+)\\.(\\d+)`, "gm"))].map((m) =>
      m.slice(1).map(Number),
    );
  const below = (v: readonly number[], min: readonly number[]) => {
    const i = v.findIndex((n, at) => n !== min[at]);
    return i >= 0 && (v[i] ?? 0) < (min[i] ?? 0);
  };

  it("axios is 1.22.0 or later (GHSA-6746-99mh-37fc, GHSA-26pv-57r2-4g6r)", () => {
    const found = versions("axios");
    assert.ok(found.length > 0);
    for (const v of found) assert.ok(!below(v, [1, 22, 0]), `axios ${v.join(".")}`);
  });

  it("minimatch is 11.0.8 or later, or older than the fault (GHSA-c859-jr93-m5j4)", () => {
    const found = versions("minimatch");
    assert.ok(found.length > 0);
    for (const v of found)
      assert.ok(below(v, [7, 0, 0]) || !below(v, [11, 0, 8]), `minimatch ${v.join(".")}`);
  });
});
