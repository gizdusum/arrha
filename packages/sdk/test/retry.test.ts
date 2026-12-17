import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ArrhaSdkError } from "../src/errors.ts";
import type { ChainReader } from "../src/reader.ts";
import { withNextLedgerRetry } from "../src/retry.ts";

/** A reader whose ledger advances by one every `every` reads. */
function ledgers(start: number, every = 2): ChainReader & { reads: number } {
  const r = {
    reads: 0,
    latestLedger() {
      r.reads++;
      return Promise.resolve(start + Math.floor(r.reads / every));
    },
    contractWasmHash: () => Promise.reject(new Error("unused")),
    call: () => Promise.reject(new Error("unused")),
  };
  return r;
}

const noSleep = () => Promise.resolve();

function failingOnce(message: string) {
  let n = 0;
  const attempt = () => {
    n++;
    return n === 1 ? Promise.reject(new Error(message)) : Promise.resolve(`ok after ${String(n)}`);
  };
  return { attempt, count: () => n };
}

describe("withNextLedgerRetry", () => {
  it("returns at once when the first attempt succeeds", async () => {
    const reader = ledgers(10);
    assert.equal(
      await withNextLedgerRetry(reader, () => Promise.resolve(1), { sleep: noSleep }),
      1,
    );
    assert.equal(reader.reads, 1);
  });

  for (const code of [16, 10])
    it(`retries once in a later ledger on #${String(code)}`, async () => {
      const reader = ledgers(10, 3);
      const f = failingOnce(`HostError: Error(Contract, #${String(code)})`);
      assert.equal(await withNextLedgerRetry(reader, f.attempt, { sleep: noSleep }), "ok after 2");
      assert.equal(f.count(), 2);
      assert.ok(reader.reads >= 3, "waited for a later ledger");
    });

  it("does not retry other errors", async () => {
    const f = failingOnce("HostError: Error(Contract, #8)");
    await assert.rejects(withNextLedgerRetry(ledgers(10), f.attempt, { sleep: noSleep }), /#8/);
    assert.equal(f.count(), 1);
  });

  it("retries an opaque auth rejection only when asked", async () => {
    const msg = "HostError: Error(Auth, InvalidAction)";
    const a = failingOnce(msg);
    await assert.rejects(withNextLedgerRetry(ledgers(10), a.attempt, { sleep: noSleep }));
    const b = failingOnce(msg);
    assert.equal(
      await withNextLedgerRetry(ledgers(10), b.attempt, { sleep: noSleep, retryOpaqueAuth: true }),
      "ok after 2",
    );
  });

  it("rethrows the second failure", async () => {
    const attempt = () => Promise.reject(new Error("Error(Contract, #16)"));
    await assert.rejects(withNextLedgerRetry(ledgers(10), attempt, { sleep: noSleep }), /#16/);
  });

  it("gives up when no new ledger closes in time", async () => {
    const stuck: ChainReader = {
      latestLedger: () => Promise.resolve(10),
      contractWasmHash: () => Promise.reject(new Error("unused")),
      call: () => Promise.reject(new Error("unused")),
    };
    const f = failingOnce("Error(Contract, #16)");
    await assert.rejects(
      withNextLedgerRetry(stuck, f.attempt, { sleep: noSleep, timeoutMs: 0 }),
      (e: unknown) => e instanceof ArrhaSdkError && e.code === "RETRY_TIMEOUT",
    );
    assert.equal(f.count(), 1);
  });
});
