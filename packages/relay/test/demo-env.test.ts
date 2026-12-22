/** `pnpm demo` at the testnet rent of 22 Dec 2026, and the server's defaults next to it. */
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { describe, it } from "node:test";
import {
  DEFAULT_ADD_HOLD_FEE_CEILING_STROOPS,
  DEFAULT_CREATE_WALLET_FEE_CEILING_STROOPS,
  loadConfig,
  readEnv,
} from "../src/config.ts";
import { demoFeeEnv } from "../scripts/demo-env.ts";

const XLM = 10_000_000;
/** Measured on testnet on 22 Dec 2026. */
const WALLET_XLM = 137;
const DEMO_XLM = 450;
const configFor = (env: Record<string, string>) => loadConfig(readEnv(env, "/nonexistent"));

describe("the demo's fee settings", () => {
  it("cover a wallet and a whole demo at the rent of 22 Dec, with room for a rise", () => {
    const { feeCeilings, relayLimits } = configFor(demoFeeEnv({}));
    for (const [action, ceiling] of Object.entries(feeCeilings))
      assert.ok(ceiling >= 5 * WALLET_XLM * XLM, `${action}: ${String(ceiling)}`);
    assert.ok(relayLimits.feeBudgetStroopsPerDay >= 5 * DEMO_XLM * XLM);
    // Never more than the friendbot money the throwaway sponsor starts with.
    assert.ok(relayLimits.feeBudgetStroopsPerDay < 10_000 * XLM);
  });

  it("step back as a whole when the user set any fee limit", () => {
    assert.deepEqual(demoFeeEnv({ ARRHA_FEE_CEILING_STROOPS: "5000000" }), {});
    assert.notDeepEqual(demoFeeEnv({ ARRHA_FEE_CEILING_STROOPS: "" }), {});
  });

  it("are used by the demo script only; the server's defaults stay low", () => {
    const { feeCeilings, relayLimits } = configFor({});
    assert.equal(feeCeilings.createWallet, DEFAULT_CREATE_WALLET_FEE_CEILING_STROOPS);
    assert.equal(feeCeilings.addHold, DEFAULT_ADD_HOLD_FEE_CEILING_STROOPS);
    assert.ok(Math.max(...Object.values(feeCeilings)) <= 2 * XLM);
    assert.ok(relayLimits.feeBudgetStroopsPerDay <= 50 * XLM);
    const src = new URL("../src/", import.meta.url);
    for (const f of readdirSync(src))
      assert.doesNotMatch(readFileSync(new URL(f, src), "utf8"), /demo-env/, f);
    const demo = readFileSync(new URL("../scripts/demo.ts", import.meta.url), "utf8");
    assert.match(demo, /demoFeeEnv\(/);
  });
});
