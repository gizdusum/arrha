/** `pnpm demo` with a sponsor that ran dry (25 Dec 2026: 53 XLM left, and a guest needs 250 USDC). */
import { Keypair, Networks, TransactionBuilder, type Transaction } from "@stellar/stellar-sdk";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { loadConfig, readEnv } from "../src/config.ts";
import { LOW_SPONSOR_XLM, topUpSponsor } from "../scripts/demo-refill.ts";

const HORIZON = "https://horizon-testnet.stellar.org";
const sponsor = Keypair.random().publicKey();

/** Horizon and friendbot, in memory: friendbot funds an address once, a merge empties it. */
function fakeTestnet(xlm: number, opts: { passphrase?: string; friendbotDown?: boolean } = {}) {
  const ledger = new Map<string, number>([[sponsor, xlm]]);
  const calls: string[] = [];
  const merges: Transaction[] = [];
  const fetchIt = (url: string, init?: RequestInit): Promise<Response> => {
    calls.push(url);
    const reply = (body: unknown, status = 200) =>
      Promise.resolve(new Response(JSON.stringify(body), { status }));
    if (url === HORIZON) return reply({ network_passphrase: opts.passphrase ?? Networks.TESTNET });
    if (url.startsWith("https://friendbot.stellar.org")) {
      const addr = new URL(url).searchParams.get("addr") ?? "";
      if (opts.friendbotDown || ledger.has(addr)) return reply({}, 400);
      ledger.set(addr, 10_000);
      return reply({});
    }
    if (url === `${HORIZON}/transactions`) {
      const body = init?.body as URLSearchParams;
      const tx = TransactionBuilder.fromXdr(body.get("tx") ?? "", Networks.TESTNET) as Transaction;
      merges.push(tx);
      const op = tx.operations[0];
      assert.ok(op?.type === "accountMerge");
      ledger.set(op.destination, (ledger.get(op.destination) ?? 0) + (ledger.get(tx.source) ?? 0));
      ledger.delete(tx.source);
      return reply({ successful: true });
    }
    const balance = ledger.get(url.replace(`${HORIZON}/accounts/`, ""));
    if (balance === undefined) return reply({}, 404);
    return reply({
      sequence: "7",
      balances: [
        { asset_type: "credit_alphanum4", balance: "113.0000000" },
        { asset_type: "native", balance: String(balance) },
      ],
    });
  };
  return { fetchIt, calls, merges };
}

describe("the demo's sponsor top-up", () => {
  it("fills a dry sponsor through a merged throwaway account", async () => {
    const net = fakeTestnet(53.27);
    const r = await topUpSponsor(sponsor, HORIZON, net.fetchIt);
    assert.equal(r.toppedUp, true);
    assert.ok(r.xlm > 10_000);
    assert.equal(net.merges.length, 1);
    const tx = net.merges[0];
    assert.ok(tx);
    // The throwaway account pays, signs and is emptied; the sponsor only receives.
    assert.notEqual(tx.source, sponsor);
    assert.equal(tx.signatures.length, 1);
    const [signature] = tx.signatures;
    assert.ok(signature);
    assert.ok(Keypair.fromPublicKey(tx.source).verify(tx.hash(), signature.signature));
  });

  it("leaves a sponsor that has enough alone (a clean clone's 10,000)", async () => {
    const net = fakeTestnet(LOW_SPONSOR_XLM);
    assert.deepEqual(await topUpSponsor(sponsor, HORIZON, net.fetchIt), {
      xlm: LOW_SPONSOR_XLM,
      toppedUp: false,
    });
    assert.equal(net.calls.length, 1);
  });

  it("sends nothing on another network, or when friendbot refuses", async () => {
    const other = fakeTestnet(10, { passphrase: Networks.PUBLIC });
    await assert.rejects(topUpSponsor(sponsor, HORIZON, other.fetchIt), /not Stellar testnet/);
    assert.equal(
      other.calls.some((c) => c.includes("friendbot")),
      false,
    );
    const down = fakeTestnet(10, { friendbotDown: true });
    await assert.rejects(topUpSponsor(sponsor, HORIZON, down.fetchIt), /friendbot.*400/);
    assert.equal(down.merges.length, 0);
  });

  it("starts early enough to buy a guest's test USDC, and pnpm demo uses it", () => {
    const { faucet } = loadConfig(readEnv({}, "/nonexistent"));
    assert.ok(LOW_SPONSOR_XLM >= Number(faucet.amount) * Number(faucet.maxXlmPerUsdc));
    const demo = readFileSync(new URL("../scripts/demo.ts", import.meta.url), "utf8");
    assert.match(demo, /await topUpSponsor\(pub, HORIZON, get\)/);
  });
});
