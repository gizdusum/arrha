import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type ChainReader,
  ChainCallError,
  TESTNET_POLICY_ID,
  TESTNET_USDC_ID,
  buildCapture,
} from "@arrha/sdk";
import type { SignedCall } from "../types.ts";
import { mayHaveBeenSent } from "../sent.ts";
import { RelayRefusal, type RelayResult } from "./relay-client.ts";
import { RelaySender, fromEnvelope, toEnvelope } from "./send.ts";

const PASSPHRASE = "Test SDF Network ; September 2015";
const ACCOUNT = "CAN236N4ZPHU4P34QZJ3S7UKEXTJJRQM4Z4V25OMV66U2FSLP322UMYU";
const MERCHANT = "GD4BVKSEUKL2AINU6ENPUJZ3Q5DCMPABUF2WTSBZVC33CBWJZBWYCA2L";

/** A freshly "signed" call per attempt; the amount stands in for a new signature. */
function signer() {
  let n = 0;
  const sign = (): Promise<SignedCall> => {
    n++;
    const call = buildCapture({
      account: ACCOUNT,
      token: TESTNET_USDC_ID,
      to: MERCHANT,
      amount: BigInt(n),
      ruleId: 1,
    });
    return Promise.resolve({ func: call.hostFunction, auth: [] });
  };
  return { sign, count: () => n };
}

/** Each read of the latest ledger is one ledger later, so the retry never waits. */
function ledgers(): ChainReader {
  let ledger = 100;
  return {
    latestLedger: () => Promise.resolve(ledger++),
    contractWasmHash: () => Promise.reject(new Error("unused")),
    call: () => Promise.reject(new Error("unused")),
  };
}

const refusedInSimulation = new RelayRefusal("Simulation failed", "SIMULATION_ERROR", "SIM");
const ok: RelayResult = { hash: "h", status: "SUCCESS" };

function sender(submits: (() => Promise<RelayResult>)[], explain: () => Promise<unknown>) {
  const sent: SignedCall[] = [];
  const s = new RelaySender({
    ledgers: ledgers(),
    relay: {
      submit: (func, auth) => {
        sent.push({ func, auth });
        const next = submits.shift();
        return next ? next() : Promise.resolve(ok);
      },
    },
    simulate: explain,
    policy: TESTNET_POLICY_ID,
    networkPassphrase: PASSPHRASE,
  });
  return { s, sent };
}

const policyRaised = (code: number) =>
  new ChainCallError(
    `HostError: contract:${TESTNET_POLICY_ID}, topics:[error, Error(Contract, #${code})]`,
    [],
  );

test("a call survives the envelope round trip unchanged", async () => {
  const call = await signer().sign();
  assert.deepEqual(fromEnvelope(toEnvelope(call, PASSPHRASE)), call);
});

test("the policy's own same-ledger rejection is retried once, signed again", async () => {
  const { sign, count } = signer();
  const { s, sent } = sender([() => Promise.reject(refusedInSimulation)], () =>
    Promise.reject(policyRaised(16)),
  );
  assert.deepEqual(await s.send(sign, "merchant"), ok);
  assert.equal(count(), 2);
  assert.equal(sent.length, 2);
  assert.notEqual(sent[0]?.func, sent[1]?.func);
});

test("an error no contract is shown to raise, or another contract's, is not retried", async () => {
  const { sign, count } = signer();
  const { s } = sender([() => Promise.reject(refusedInSimulation)], () =>
    Promise.reject(
      new ChainCallError(
        `HostError: contract:${TESTNET_USDC_ID}, topics:[error, Error(Contract, #10)]`,
        [],
      ),
    ),
  );
  await assert.rejects(s.send(sign, "merchant"), ChainCallError);
  assert.equal(count(), 1);
});

test("an opaque auth rejection is retried for the payer only", async () => {
  const opaque = () =>
    Promise.reject(new ChainCallError("HostError: Error(Auth, InvalidAction)", []));
  const payer = signer();
  const p = sender([() => Promise.reject(refusedInSimulation)], opaque);
  assert.deepEqual(await p.s.send(payer.sign, "payer"), ok);
  assert.equal(payer.count(), 2);

  const merchant = signer();
  const m = sender([() => Promise.reject(refusedInSimulation)], opaque);
  await assert.rejects(m.s.send(merchant.sign, "merchant"), ChainCallError);
  assert.equal(merchant.count(), 1);
});

test("other refusals are thrown as they are, without a second simulation", async () => {
  let simulated = false;
  const { sign } = signer();
  const { s } = sender(
    [() => Promise.reject(new RelayRefusal("Too expensive", "FEE_OVER_CEILING", "FEE"))],
    () => {
      simulated = true;
      return Promise.resolve();
    },
  );
  await assert.rejects(
    s.send(sign, "payer"),
    (e: unknown) => e instanceof RelayRefusal && e.reason === "FEE_OVER_CEILING",
  );
  assert.equal(simulated, false);
});

test("a simulation refusal that our own simulation cannot explain stays the relay's", async () => {
  const { sign } = signer();
  const { s } = sender([() => Promise.reject(refusedInSimulation)], () => Promise.resolve());
  await assert.rejects(s.send(sign, "payer"), (e: unknown) => e === refusedInSimulation);
});

test("Android test, 24 Dec: a lost answer is told as maybe sent and never retried; a refusal stays one", async () => {
  const outcome = async (reason: string, code: string) => {
    const { sign, count } = signer();
    const { s } = sender([() => Promise.reject(new RelayRefusal("x", reason, code))], () =>
      Promise.reject(policyRaised(16)),
    );
    const e: unknown = await s.send(sign, "payer").then(
      () => null,
      (err: unknown) => err,
    );
    assert.equal(count(), 1, reason);
    return mayHaveBeenSent(e);
  };
  for (const reason of ["NETWORK", "BAD_RESPONSE", "INTERNAL"])
    assert.equal(await outcome(reason, "UNAVAILABLE"), true, reason);
  // The relay says NETWORK_UNAVAILABLE only before it signs, and PENDING when a send gets no
  // answer (packages/relay test/silent-network.test.ts), so the first is a plain refusal.
  for (const reason of [
    "RATE_LIMIT_WALLET",
    "NETWORK_BUSY",
    "NETWORK_UNAVAILABLE",
    "NOT_LANDED",
    "CHAIN_STATE_UNAVAILABLE",
  ])
    assert.equal(await outcome(reason, "UNAVAILABLE"), false, reason);
});
