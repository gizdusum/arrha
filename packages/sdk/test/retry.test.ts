import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  Account,
  Contract,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
} from "@stellar/stellar-sdk";
import { ArrhaSdkError } from "../src/errors.ts";
import type { ChainReader } from "../src/reader.ts";
import { withNextLedgerRetry, type RetryAttempt } from "../src/retry.ts";
import { contract } from "./fixtures.ts";

const policy = contract();
const token = contract();
const source = Keypair.random().publicKey();
const policyError = (code: number) =>
  `HostError: Error(Contract, #${String(code)})\n [Diagnostic Event] contract:${policy}, topics:[error, Error(Contract, #${String(code)})]`;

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
const opts = { policy, sleep: noSleep };

/** A signed-looking envelope with one invocation; each sequence gives a new envelope. */
function envelope(seq: number, ops = 1): string {
  const b = new TransactionBuilder(new Account(source, String(seq)), {
    fee: "100",
    networkPassphrase: Networks.TESTNET,
  });
  for (let i = 0; i < ops; i++) b.addOperation(new Contract(token).call("decimals"));
  return b.setTimeout(30).build().toEnvelope().toXdr("base64");
}

function failingOnce(message: string, build?: () => string) {
  let builds = 0;
  let submits = 0;
  const attempt: RetryAttempt<string> = {
    build: () => Promise.resolve(build ? build() : envelope(++builds)),
    submit: () => {
      submits++;
      return submits === 1
        ? Promise.reject(new Error(message))
        : Promise.resolve(`ok after ${String(submits)}`);
    },
  };
  return { attempt, count: () => submits };
}

describe("withNextLedgerRetry", () => {
  it("returns at once when the first attempt succeeds", async () => {
    const reader = ledgers(10);
    const once = { build: () => Promise.resolve(envelope(1)), submit: () => Promise.resolve(1) };
    assert.equal(await withNextLedgerRetry(reader, once, opts), 1);
    assert.equal(reader.reads, 1);
  });

  for (const code of [16, 10])
    it(`retries once in a later ledger, rebuilt, on the policy's #${String(code)}`, async () => {
      const reader = ledgers(10, 3);
      const f = failingOnce(policyError(code));
      assert.equal(await withNextLedgerRetry(reader, f.attempt, opts), "ok after 2");
      assert.equal(f.count(), 2);
      assert.ok(reader.reads >= 3, "waited for a later ledger");
    });

  it("does not retry the token's #10 (insufficient balance)", async () => {
    const f = failingOnce(
      `HostError: Error(Contract, #10)\n [Diagnostic Event] contract:${token}, topics:[error, Error(Contract, #10)]`,
    );
    await assert.rejects(withNextLedgerRetry(ledgers(10), f.attempt, opts), /#10/);
    assert.equal(f.count(), 1);
  });

  it("does not retry an unattributed code", async () => {
    const f = failingOnce("HostError: Error(Contract, #16)");
    await assert.rejects(withNextLedgerRetry(ledgers(10), f.attempt, opts), /#16/);
    assert.equal(f.count(), 1);
  });

  it("does not retry other Arrha errors", async () => {
    const f = failingOnce(policyError(8));
    await assert.rejects(withNextLedgerRetry(ledgers(10), f.attempt, opts), /#8/);
    assert.equal(f.count(), 1);
  });

  it("retries an opaque auth rejection only when asked", async () => {
    const msg = "HostError: Error(Auth, InvalidAction)";
    const a = failingOnce(msg);
    await assert.rejects(withNextLedgerRetry(ledgers(10), a.attempt, opts));
    const b = failingOnce(msg);
    assert.equal(
      await withNextLedgerRetry(ledgers(10), b.attempt, { ...opts, retryOpaqueAuth: true }),
      "ok after 2",
    );
  });

  it("rethrows the second failure", async () => {
    let n = 0;
    const attempt = {
      build: () => Promise.resolve(envelope(++n)),
      submit: () => Promise.reject(new Error(policyError(16))),
    };
    await assert.rejects(withNextLedgerRetry(ledgers(10), attempt, opts), /#16/);
  });

  it("refuses to resend the same envelope", async () => {
    const same = envelope(1);
    const f = failingOnce(policyError(16), () => same);
    await assert.rejects(
      withNextLedgerRetry(ledgers(10), f.attempt, opts),
      (e: unknown) => e instanceof ArrhaSdkError && e.code === "RETRY_NOT_REBUILT",
    );
    assert.equal(f.count(), 1);
  });

  it("refuses an attempt that is not one invocation", async () => {
    for (const env of [envelope(1, 2), envelope(1, 0)]) {
      const f = failingOnce("unused", () => env);
      await assert.rejects(
        withNextLedgerRetry(ledgers(10), f.attempt, opts),
        (e: unknown) => e instanceof ArrhaSdkError && e.code === "NOT_ONE_INVOCATION",
      );
      assert.equal(f.count(), 0);
    }
    const classic = new TransactionBuilder(new Account(source, "1"), {
      fee: "100",
      networkPassphrase: Networks.TESTNET,
    })
      .addOperation(Operation.bumpSequence({ bumpTo: "5" }))
      .setTimeout(30)
      .build()
      .toEnvelope()
      .toXdr("base64");
    const c = failingOnce("unused", () => classic);
    await assert.rejects(
      withNextLedgerRetry(ledgers(10), c.attempt, opts),
      (e: unknown) => e instanceof ArrhaSdkError && e.code === "NOT_ONE_INVOCATION",
    );
    const junk = failingOnce("unused", () => "junk");
    await assert.rejects(
      withNextLedgerRetry(ledgers(10), junk.attempt, opts),
      (e: unknown) => e instanceof ArrhaSdkError && e.code === "INVALID_XDR",
    );
  });

  it("gives up when no new ledger closes in time", async () => {
    const stuck: ChainReader = {
      latestLedger: () => Promise.resolve(10),
      contractWasmHash: () => Promise.reject(new Error("unused")),
      call: () => Promise.reject(new Error("unused")),
    };
    const f = failingOnce(policyError(16));
    await assert.rejects(
      withNextLedgerRetry(stuck, f.attempt, { ...opts, timeoutMs: 0 }),
      (e: unknown) => e instanceof ArrhaSdkError && e.code === "RETRY_TIMEOUT",
    );
    assert.equal(f.count(), 1);
  });
});
