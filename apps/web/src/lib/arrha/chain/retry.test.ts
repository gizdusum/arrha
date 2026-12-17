import assert from "node:assert/strict";
import { test } from "node:test";
import { isSameLedgerRejection, retryOnceNextLedger, waitForNextLedger } from "./retry.ts";

test("recognises the same-ledger rejections and nothing else", () => {
  assert.ok(isSameLedgerRejection(new Error("HostError: Error(Contract, #16)")));
  assert.ok(isSameLedgerRejection(new Error("HostError: Error(Contract, #10)")));
  assert.ok(isSameLedgerRejection(new Error("simulation: Error(Auth, InvalidAction)")));
  assert.ok(isSameLedgerRejection(new Error("Relay refused: SIMULATION_ERROR")));
  assert.ok(
    isSameLedgerRejection(
      new Error("Payment failed", { cause: new Error("Error(Contract, #16)") }),
    ),
  );
  assert.equal(isSameLedgerRejection(new Error("Error(Contract, #1)")), false);
  assert.equal(isSameLedgerRejection(new Error("Error(Contract, #17)")), false);
  assert.equal(isSameLedgerRejection(new Error("FEE_OVER_CEILING")), false);
  assert.equal(isSameLedgerRejection({ message: "Error(Contract, #16)" }), false);
});

test("retries a same-ledger rejection exactly once, after the next ledger", async () => {
  const calls: string[] = [];
  let n = 0;
  const out = await retryOnceNextLedger(
    () => {
      calls.push("attempt");
      n++;
      return n === 1 ? Promise.reject(new Error("Error(Contract, #16)")) : Promise.resolve("ok");
    },
    () => {
      calls.push("wait");
      return Promise.resolve();
    },
  );
  assert.equal(out, "ok");
  assert.deepEqual(calls, ["attempt", "wait", "attempt"]);
});

test("a second rejection is shown, not retried again", async () => {
  let attempts = 0;
  await assert.rejects(
    retryOnceNextLedger(
      () => {
        attempts++;
        return Promise.reject(new Error("Error(Auth, InvalidAction)"));
      },
      () => Promise.resolve(),
    ),
    /InvalidAction/,
  );
  assert.equal(attempts, 2);
});

test("other failures are not retried", async () => {
  let attempts = 0;
  await assert.rejects(
    retryOnceNextLedger(
      () => {
        attempts++;
        return Promise.reject(new Error("FEE_OVER_CEILING"));
      },
      () => Promise.reject(new Error("must not wait")),
    ),
    /FEE_OVER_CEILING/,
  );
  assert.equal(attempts, 1);
});

test("waitForNextLedger returns once the ledger moves and gives up after a bound", async () => {
  const ledgers = [100, 100, 101];
  await waitForNextLedger(
    () => Promise.resolve(ledgers.shift() ?? 101),
    () => Promise.resolve(),
  );
  await assert.rejects(
    waitForNextLedger(
      () => Promise.resolve(100),
      () => Promise.resolve(),
      3,
    ),
    /did not close a new ledger/,
  );
});
