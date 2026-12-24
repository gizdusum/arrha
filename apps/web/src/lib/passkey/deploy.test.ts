import assert from "node:assert/strict";
import { test } from "node:test";
import type { WalletDeployResult } from "../arrha/chain/relay-client.ts";
import { DeployAddressMismatch, deployThroughRelay } from "./deploy.ts";

const W = "CD3EUEAERBFH5N7NHPU7OYXL5CZJOXQTP7T47JSOQB6F5RKB56QD22ND";
const OTHER = "CAN236N4ZPHU4P34QZJ3S7UKEXTJJRQM4Z4V25OMV66U2FSLP322UMYU";

/** A relay that answers from a script, and a factory that shows the wallet after `wait`. */
function setup(answers: (WalletDeployResult | Error)[], deployedAtStart = false) {
  let deployed = deployedAtStart;
  const log = { sends: 0, waits: 0 };
  const deps = {
    address: W,
    send: () => {
      log.sends++;
      const a = answers.shift();
      if (!a) return Promise.reject(new Error("no answer scripted"));
      return a instanceof Error ? Promise.reject(a) : Promise.resolve(a);
    },
    deployed: () => Promise.resolve(deployed),
    waitUntilDeployed: () => {
      log.waits++;
      deployed = true;
      return Promise.resolve();
    },
  };
  return { deps, log };
}

test("a confirmed, recorded deployment is done in one call", async () => {
  const { deps, log } = setup([{ status: "SUCCESS", hash: "h", account: W, registered: true }]);
  assert.deepEqual(await deployThroughRelay(deps), { registered: true });
  assert.deepEqual(log, { sends: 1, waits: 0 });
});

test("EXISTS counts as created and keeps the relay's registered flag", async () => {
  for (const registered of [true, false]) {
    const { deps, log } = setup([{ status: "EXISTS", account: W, registered }]);
    assert.deepEqual(await deployThroughRelay(deps), { registered });
    assert.equal(log.sends, 1);
  }
});

test("IN_FLIGHT waits for the wallet, then asks once more and gets EXISTS", async () => {
  const { deps, log } = setup([
    { status: "IN_FLIGHT", account: W },
    { status: "EXISTS", account: W, registered: true },
  ]);
  assert.deepEqual(await deployThroughRelay(deps), { registered: true });
  assert.deepEqual(log, { sends: 2, waits: 1 });
});

test("PENDING is treated the same: wait, then one more ask records it", async () => {
  const { deps, log } = setup([
    { status: "PENDING", hash: "h", account: W, registered: false },
    { status: "EXISTS", account: W, registered: true },
  ]);
  assert.deepEqual(await deployThroughRelay(deps), { registered: true });
  assert.deepEqual(log, { sends: 2, waits: 1 });
});

test("a failing second ask still leaves a deployed wallet, just not for the faucet", async () => {
  const { deps } = setup([{ status: "IN_FLIGHT", account: W }, new Error("rate limited")]);
  assert.deepEqual(await deployThroughRelay(deps), { registered: false });
});

test("a refusal counts only if the factory already vouches for the wallet", async () => {
  const refused = setup([new Error("SIMULATION_ERROR")]);
  await assert.rejects(deployThroughRelay(refused.deps), /SIMULATION_ERROR/);
  assert.equal(refused.log.waits, 0);

  const raced = setup(
    [new Error("SIMULATION_ERROR"), { status: "EXISTS", account: W, registered: false }],
    true,
  );
  assert.deepEqual(await deployThroughRelay(raced.deps), { registered: false });
});

test("a relay that names another wallet is never trusted", async () => {
  const first = setup([{ status: "EXISTS", account: OTHER, registered: true }], true);
  await assert.rejects(deployThroughRelay(first.deps), DeployAddressMismatch);
  const second = setup([
    { status: "IN_FLIGHT", account: W },
    { status: "EXISTS", account: OTHER, registered: true },
  ]);
  await assert.rejects(deployThroughRelay(second.deps), DeployAddressMismatch);
});

/** What the relay client throws when no readable answer came back. */
const unanswered = (reason: string) =>
  Object.assign(new Error(`Could not reach the fee sponsor (${reason})`), { reason });

test("an answer lost on the way is asked for again, so a late success is not a failure", async () => {
  for (const reason of ["NETWORK", "BAD_RESPONSE", "NETWORK_UNAVAILABLE", "INTERNAL"]) {
    const { deps, log } = setup([
      unanswered(reason),
      { status: "IN_FLIGHT", account: W },
      { status: "EXISTS", account: W, registered: true },
    ]);
    assert.deepEqual(await deployThroughRelay(deps), { registered: true });
    assert.deepEqual(log, { sends: 3, waits: 1 });
  }
});

test("sealed (L2, 25 Dec): a deployment sent in silence is found, not left for a second wallet", async () => {
  // The relay lost the network after it signed, or failed; its deployment had landed by then.
  for (const reason of ["NETWORK_UNAVAILABLE", "INTERNAL"]) {
    const { deps, log } = setup([
      unanswered(reason),
      { status: "EXISTS", account: W, registered: true },
    ]);
    assert.deepEqual(await deployThroughRelay(deps), { registered: true });
    assert.deepEqual(log, { sends: 2, waits: 0 });
  }
});

test("no connection at all fails after the one repeat; a relay's own refusal is not repeated", async () => {
  const offline = setup([unanswered("NETWORK"), unanswered("NETWORK")]);
  await assert.rejects(deployThroughRelay(offline.deps), /NETWORK/);
  assert.equal(offline.log.sends, 2);
  const busy = setup([unanswered("NETWORK_BUSY")]);
  await assert.rejects(deployThroughRelay(busy.deps), /NETWORK_BUSY/);
  assert.equal(busy.log.sends, 1);
});
