/** The sponsor's health check: honest, free, and invisible to visitors (docs/sealed-fixes.md). */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { beforeEach, describe, it } from "node:test";
import { Keypair } from "@stellar/stellar-sdk";
import { checkSponsor, sponsorHealth } from "../src/health.ts";
import { DAY_MS, MemoryRateLimitStore } from "../src/rate-limit.ts";
import { MemoryWalletRegistry } from "../src/registry.ts";
import { FEE_BUDGET_KEY, SponsorLane, type SponsorDeps } from "../src/sponsor.ts";
import { FakeNetwork, testConfig } from "./fixtures.ts";

const cfg = testConfig();
let net: FakeNetwork;
let deps: SponsorDeps & { readonly queue: SponsorLane };

beforeEach(() => {
  net = new FakeNetwork(cfg);
  deps = {
    config: cfg,
    sponsor: Keypair.random(),
    network: net,
    limits: new MemoryRateLimitStore(),
    registry: new MemoryWalletRegistry(),
    queue: new SponsorLane(),
    now: () => 1,
  };
});

const reason = async (): Promise<string> => {
  const h = await checkSponsor(deps);
  return h.ok ? "OK" : h.reason;
};

describe("sponsor health", () => {
  it("goes through simulation and sends, records and counts nothing", async () => {
    assert.equal(await reason(), "OK");
    assert.equal(net.simulated.length, 1);
    assert.equal(net.sent.length, 0);
    assert.equal(await deps.limits.count(FEE_BUDGET_KEY, 1), 0);
    assert.equal(await deps.limits.count("relay:global", 1), 0);
  });

  it("names what keeps visitors from being served", async () => {
    net.latestFails = true;
    assert.equal(await reason(), "NETWORK_UNAVAILABLE");
    net.latestFails = false;
    net.simError = "HostError";
    assert.equal(await reason(), "SIMULATION_ERROR");
    net.simError = null;
    net.minResourceFee = (BigInt(cfg.feeCeilings.createWallet) + 1n).toString();
    assert.equal(await reason(), "FEE_OVER_CEILING");
  });

  it("sees a used-up daily budget in the real store", async () => {
    const all = cfg.relayLimits.feeBudgetStroopsPerDay;
    await deps.limits.hit(FEE_BUDGET_KEY, all, DAY_MS, 1, all);
    assert.equal(await reason(), "FEE_BUDGET_EXHAUSTED");
  });

  it("sees a lane that hangs", async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    let free = (): void => undefined;
    void deps.queue.run(() => new Promise<void>((r) => (free = r)));
    const asked = reason();
    await new Promise((r) => setImmediate(r));
    t.mock.timers.tick(25_000);
    assert.equal(await asked, "LANE_STUCK");
    free();
  });

  it("answers in time when the network never does", async () => {
    net.latestLedger = () => new Promise(() => undefined);
    assert.deepEqual(await sponsorHealth(deps, 5), { ok: false, reason: "TIMEOUT" });
  });

  it("is not reachable from outside: both nginx sites pass only POST to /api/", () => {
    for (const f of ["nginx-arrha.app.conf", "nginx-arrha-app.conf"]) {
      const conf = readFileSync(new URL(`../../../deploy/app/${f}`, import.meta.url), "utf8");
      assert.match(conf, /location \/api\/ \{\n\s+limit_except POST \{ deny all; \}/, f);
      assert.ok(!conf.includes("health"), f);
    }
  });
});
