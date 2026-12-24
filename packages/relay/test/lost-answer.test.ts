/**
 * Sealed (docs/sealed-fixes.md, 25 Dec 2026, L1): the network's answer to a send or a lookup is
 * lost. The transaction may have landed, so the relay keeps its claim on it, answers PENDING with
 * the hash and never says that nothing was sent. Before, it forgot a wallet it had made, and the
 * faucet refused that wallet for good.
 */
import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { Keypair, type FeeBumpTransaction, type Transaction } from "@stellar/stellar-sdk";
import { checkRelayCall, decodeRelayBody, type DecodedCall } from "../src/allowlist.ts";
import { dripUsdc } from "../src/faucet.ts";
import type { PollResult, SendResult } from "../src/network.ts";
import { MemoryRateLimitStore } from "../src/rate-limit.ts";
import { MemoryWalletRegistry } from "../src/registry.ts";
import {
  SUBMIT_WAIT_MS,
  SponsorLane,
  TX_TIMEOUT_S,
  sponsorCall,
  type SponsorDeps,
} from "../src/sponsor.ts";
import {
  FakeNetwork,
  LATEST,
  createWallet,
  removeRule,
  testConfig,
  toBody,
  type Call,
} from "./fixtures.ts";

const cfg = testConfig();
const sponsor = Keypair.random();
const meta = { ip: "203.0.113.7" };
/** After this the first transaction has landed or never will. */
const SETTLED_MS = SUBMIT_WAIT_MS + TX_TIMEOUT_S * 1000;

/** What happens to the next transaction, and which answers about it get lost. */
interface Fate {
  readonly lands: boolean;
  readonly loses: readonly ("send" | "poll")[];
}

/** Loses answers, and shows `account` on chain once its deployment landed. */
class LossyNetwork extends FakeNetwork {
  fate: Fate | null = null;
  account = "";

  override async send(tx: Transaction | FeeBumpTransaction): Promise<SendResult> {
    if (this.fate?.lands === false && this.fate.loses.includes("send")) {
      this.sent.push(tx); // it left the relay and never arrived
      throw new Error("socket hang up");
    }
    const r = await super.send(tx);
    if (r.status === "PENDING" && this.fate?.lands !== false) {
      this.wallet(this.account);
      this.settleInFlight(true);
    }
    if (this.fate?.loses.includes("send")) throw new Error("socket hang up");
    return r;
  }

  override poll(hash: string): Promise<PollResult> {
    if (this.fate?.loses.includes("poll")) return Promise.reject(new Error("timeout"));
    if (this.fate?.lands === false) return Promise.resolve({ status: "NOT_FOUND" });
    return super.poll(hash);
  }
}

const dec = (c: Call): DecodedCall => {
  const d = decodeRelayBody(toBody(c));
  assert.ok(d.ok);
  return d;
};
const hashOf = (tx: Transaction | FeeBumpTransaction | undefined) => {
  assert.ok(tx);
  return Buffer.from(tx.hash()).toString("hex");
};
const said = (r: { ok: true; status?: string } | { ok: false; reason: string }) =>
  r.ok ? (r.status ?? "ok") : r.reason;

let t: number;
let net: LossyNetwork;
let deps: SponsorDeps;
let wallet: DecodedCall;
beforeEach(() => {
  t = 1_000;
  net = new LossyNetwork(cfg);
  net.usdcBalance = "10000";
  deps = {
    config: cfg,
    sponsor,
    network: net,
    limits: new MemoryRateLimitStore(),
    registry: new MemoryWalletRegistry(),
    queue: new SponsorLane(),
    now: () => t,
    sleep: () => Promise.resolve(),
  };
  wallet = dec(createWallet(cfg));
  const allowed = checkRelayCall(wallet, cfg, {
    latestLedger: LATEST,
    sponsor: sponsor.publicKey(),
  });
  assert.ok(allowed.ok);
  net.account = allowed.account;
});
const ask = () => sponsorCall(wallet, meta, deps);
const drip = async () => said(await dripUsdc(net.account, meta, deps));

describe("sealed: a deployment whose answer is lost stays the relay's own (L1)", () => {
  it("nothing lost: confirmed, recorded, and the faucet serves it", async () => {
    const r = await ask();
    assert.ok(r.ok && r.status === "SUCCESS");
    assert.equal(r.registered, true);
    assert.equal(await drip(), "ok");
  });

  it("lost at the send, landed: the lookup by hash finds it and it is recorded", async () => {
    net.fate = { lands: true, loses: ["send"] };
    const r = await ask();
    assert.ok(r.ok && r.status === "SUCCESS", said(r));
    assert.equal(r.hash, hashOf(net.sent[0]));
    assert.equal(r.registered, true);
    net.fate = null;
    assert.equal(await drip(), "ok");
  });

  for (const loses of [["send", "poll"], ["poll"]] as const) {
    for (const faucetFirst of [false, true]) {
      it(`lost at the ${loses.join(" and the ")}, landed: PENDING, then known to ${
        faucetFirst ? "the faucet at once" : "the next ask"
      }`, async () => {
        net.fate = { lands: true, loses };
        const r = await ask();
        assert.ok(r.ok && r.status === "PENDING", said(r));
        assert.equal(r.hash, hashOf(net.sent[0]));
        assert.equal(r.registered, false);
        net.fate = null;
        if (faucetFirst) assert.equal(await drip(), "ok");
        const sent = net.sent.length;
        const again = await ask();
        assert.ok(again.ok && again.status === "EXISTS", said(again));
        assert.equal(again.registered, true);
        assert.equal(net.sent.length, sent, "no second deployment");
        if (!faucetFirst) assert.equal(await drip(), "ok");
      });
    }
  }

  it("lost at the send, never landed: in flight until its time bound, then sent again", async () => {
    net.fate = { lands: false, loses: ["send"] };
    const r = await ask();
    assert.ok(r.ok && r.status === "PENDING", said(r));
    assert.equal(r.registered, false);
    assert.equal(await drip(), "NOT_ARRHA_WALLET", "nothing on chain, no test USDC");
    const soon = await ask();
    assert.ok(soon.ok && soon.status === "IN_FLIGHT", said(soon));
    assert.equal(soon.hash, r.hash);
    assert.equal(net.sent.length, 1);

    net.fate = null;
    t += SETTLED_MS;
    const later = await ask();
    assert.ok(later.ok && later.status === "SUCCESS", said(later));
    assert.equal(later.registered, true);
    assert.equal(await drip(), "ok");
  });

  it("the next guest is served after a send that never arrived", async () => {
    net.fate = { lands: false, loses: ["send"] };
    assert.equal(said(await ask()), "PENDING");
    net.fate = null;
    const other = await sponsorCall(dec(createWallet(cfg)), { ip: "198.51.100.9" }, deps);
    assert.equal(said(other), "SUCCESS", "the lane corrects its sequence number by itself");
  });

  it("lost at the send, failed on chain: TX_FAILED, and it may be asked for again at once", async () => {
    net.fate = { lands: true, loses: ["send"] };
    net.wallet = () => ""; // nothing appears on chain
    net.pollStatus = "FAILED";
    assert.equal(said(await ask()), "TX_FAILED");
    net.fate = null;
    net.pollStatus = "SUCCESS";
    assert.equal(said(await ask()), "SUCCESS");
  });

  it("certainly not sent: the claim goes at once", async () => {
    const cases = [
      ["SUBMIT_REJECTED", () => (net.sendStatus = "ERROR")],
      ["NETWORK_BUSY", () => (net.sendStatus = "TRY_AGAIN_LATER")],
      ["SIMULATION_ERROR", () => (net.simError = "no")],
    ] as const;
    for (const [reason, trouble] of cases) {
      trouble();
      assert.equal(said(await ask()), reason);
      assert.equal(await deps.registry.sentByRelay(net.account), false, reason);
      net.sendStatus = "PENDING";
      net.simError = null;
    }
    assert.equal(said(await ask()), "SUCCESS");
  });
});

describe("sealed: a rule removal whose answer is lost is not paid for twice (L1)", () => {
  it("stays claimed until its time bound passes", async () => {
    const account = net.wallet();
    net.closedHold(account, 5);
    const remove = () => sponsorCall(dec(removeRule(account, 5)), meta, deps);
    net.fate = { lands: false, loses: ["send"] };
    assert.equal(said(await remove()), "PENDING");
    net.fate = null;
    assert.equal(said(await remove()), "REMOVAL_IN_FLIGHT");
    assert.equal(net.sent.length, 1);
    t += SETTLED_MS;
    assert.equal(said(await remove()), "SUCCESS");
  });

  it("goes at once when the network refused the first one", async () => {
    const account = net.wallet();
    net.closedHold(account, 5);
    const remove = () => sponsorCall(dec(removeRule(account, 5)), meta, deps);
    net.sendStatus = "ERROR";
    assert.equal(said(await remove()), "SUBMIT_REJECTED");
    net.sendStatus = "PENDING";
    assert.equal(said(await remove()), "SUCCESS");
  });
});
