/**
 * The hotel stay of `hotel-stay.ts` on Stellar testnet, with real transactions:
 *
 *   pnpm --filter @arrha/sdk example:hotel:testnet
 *
 * Every key is fresh and funded by friendbot, and nothing is written to disk. A test asset
 * stands in for USDC, so the run deploys a factory for it; the policy is the deployed one. The
 * guest signs with a plain key in place of a passkey, and the hotel pays its own fees
 * (`createRpcSubmitter`). One answer is lost on purpose after the capture has landed.
 */
import assert from "node:assert/strict";
import {
  Address,
  Asset,
  BASE_FEE,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import {
  ArrhaMerchant,
  FACTORY_WASM_HASH,
  KIT_ACCOUNT_WASM_HASH,
  TESTNET_POLICY_ID,
  authorizeForRule,
  buildHoldRule,
  buildWalletDeploy,
  createHoldFeed,
  createMemoryStore,
  createRpcChain,
  createRpcSubmitter,
  type Submitter,
} from "@arrha/sdk";
import { addr, i128 } from "../src/scval.ts";
import { checkIn, checkOut } from "./hotel-stay.ts";

const rpcUrl = process.env.STELLAR_RPC_URL ?? "https://soroban-testnet.stellar.org";
const networkPassphrase = Networks.TESTNET;
const policy = process.env.ARRHA_POLICY_ID ?? TESTNET_POLICY_ID;
const UNIT = 10_000_000n;
const BOOKING = "BOOKING-1042";
const server = new rpc.Server(rpcUrl);
const chain = createRpcChain({ rpcUrl, networkPassphrase });

const say = (what: string, hash = "no transaction") => {
  console.log(`${what}\n    ${hash}`);
};

async function fund(kp: Keypair): Promise<void> {
  for (let i = 1; ; i++) {
    const r = await fetch(`https://friendbot.stellar.org?addr=${kp.publicKey()}`);
    if (r.ok) return;
    if (i === 5) throw new Error(`friendbot ${r.status}`);
    await new Promise((done) => setTimeout(done, 3_000 * i));
  }
}

/** Send one operation from `source`. Only the setup and the guest use this, not the hotel. */
async function send(source: Keypair, op: xdr.Operation, soroban = true) {
  const account = await server.getAccount(source.publicKey());
  const tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase })
    .addOperation(op)
    .setTimeout(60)
    .build();
  const ready = soroban ? await server.prepareTransaction(tx) : tx;
  ready.sign(source);
  const { hash, status } = await server.sendTransaction(ready);
  const done = await server.pollTransaction(hash, { attempts: 30 });
  if (done.status !== rpc.Api.GetTransactionStatus.SUCCESS)
    throw new Error(`${hash}: ${status}, ${done.status}`);
  return { hash, value: done.returnValue };
}

const contractIn = (v: xdr.ScVal | undefined): string => {
  assert.ok(v);
  return Address.fromScVal(v).toString();
};

const [guest, hotelKey, setup] = [Keypair.random(), Keypair.random(), Keypair.random()];
for (const kp of [guest, hotelKey, setup]) await fund(kp);

// Setup: a test asset, a factory for it, and the guest's wallet with 500 of it.
const asset = new Asset("ARRT", setup.publicKey());
const token = asset.contractId(networkPassphrase);
await send(setup, Operation.createStellarAssetContract({ asset }));
await send(hotelKey, Operation.changeTrust({ asset }), false);
const madeFactory = await send(
  setup,
  Operation.createCustomContract({
    address: Address.fromString(setup.publicKey()),
    wasmHash: Buffer.from(FACTORY_WASM_HASH, "hex"),
    constructorArgs: [
      xdr.ScVal.scvBytes(Buffer.from(KIT_ACCOUNT_WASM_HASH, "hex")),
      addr(policy),
      addr(token),
    ],
  }),
);
const factory = contractIn(madeFactory.value);
say(`Factory for the test asset: ${factory}`, madeFactory.hash);
const deploy = buildWalletDeploy({
  factory,
  salt: Buffer.from(Keypair.random().rawPublicKey()).toString("hex"),
  signers: [{ kind: "delegated", address: guest.publicKey() }],
});
const madeWallet = await send(
  setup,
  Operation.invokeHostFunction({
    func: xdr.HostFunction.fromXdr(deploy.hostFunction, "base64"),
    auth: [],
  }),
);
const wallet = contractIn(madeWallet.value);
say(`Guest wallet: ${wallet}`, madeWallet.hash);
await send(
  setup,
  Operation.invokeContractFunction({
    contract: token,
    function: "mint",
    args: [addr(wallet), i128(500n * UNIT)],
  }),
);

// The hotel: the SDK's client, with a submitter that loses the answer when told to.
const direct = createRpcSubmitter({
  rpcUrl,
  maxFeeStroops: 10_000_000n,
  feePayer: {
    address: hotelKey.publicKey(),
    signTransaction: (envelope) => {
      const tx = TransactionBuilder.fromXdr(envelope, networkPassphrase);
      tx.sign(hotelKey);
      return Promise.resolve(tx.toEnvelope().toXdr("base64"));
    },
  },
});
const sent: string[] = [];
let loseNextAnswer = false;
const submitter: Submitter = {
  async submit(call) {
    const result = await direct.submit(call);
    sent.push(result.hash);
    if (!loseNextAnswer) return result;
    loseNextAnswer = false;
    throw new Error("socket hang up");
  },
};
const store = createMemoryStore();
const openDesk = () =>
  new ArrhaMerchant({
    chain,
    submitter,
    store,
    networkPassphrase,
    policy,
    factory,
    token,
    signer: {
      address: hotelKey.publicKey(),
      sign: ({ payload }) => Promise.resolve(hotelKey.sign(payload)),
    },
  });
const hotel = openDesk();
say(`Hotel: ${hotel.address}`);

// Check-in: the hotel asks, the guest's wallet reads the link and approves.
const start = await chain.latestLedger();
const request = await checkIn(hotel, BOOKING, new Date(Date.now() + 6 * 3_600_000));
const link = new URLSearchParams(request.walletQuery).get("req") ?? "";
const asked = JSON.parse(Buffer.from(link, "base64url").toString()) as Record<string, string>;
assert.equal(asked.merchant, hotel.address);
const seconds = (Date.parse(asked.expiresAt ?? "") - Date.now()) / 1_000;
const approval = buildHoldRule({
  account: wallet,
  policy,
  token,
  merchant: hotel.address,
  amount: BigInt(asked.amount ?? ""),
  validUntilLedger: (await chain.latestLedger()) + Math.floor(seconds / 6.25),
  name: `arrha ${asked.id ?? ""}`,
});
const auth = await authorizeForRule({
  entries: await chain.authEntries(approval.hostFunction),
  expected: approval,
  account: wallet,
  ruleId: 0,
  signer: guest,
  latestLedger: await chain.latestLedger(),
  networkPassphrase,
});
const approved = await send(
  setup,
  Operation.invokeHostFunction({
    func: xdr.HostFunction.fromXdr(approval.hostFunction, "base64"),
    auth: auth.map((a) => xdr.SorobanAuthorizationEntry.fromXdr(a, "base64")),
  }),
);
say("The guest approved 200", approved.hash);

// The hotel learns of the approval from the feed, and verifies the hold on chain.
const feed = createHoldFeed({ chain, policy, merchants: [hotel.address] });
let accepted = null;
for (let from: { fromLedger: number } | { cursor: string } = { fromLedger: start }; !accepted;) {
  const batch = await feed.read(from);
  for (const e of batch.events) if (e.type === "created") accepted = await hotel.acceptHold(e);
  from = { cursor: batch.cursor };
  if (batch.caughtUp && !accepted) await new Promise((done) => setTimeout(done, 2_000));
}
assert.equal(accepted.hold.remaining, 200n * UNIT);
await hotel.checkHold(BOOKING);
say(`Accepted for ${accepted.reference}: 200 held, every check passed`);

// Capture part of it. The transaction lands and its answer is lost; then the desk restarts.
loseNextAnswer = true;
const room = { id: "room", amount: 120n * UNIT };
const first = await hotel.capture(BOOKING, room).catch((e: unknown) => e);
assert.equal(loseNextAnswer, false, "the answer was lost");
say("Captured 120 (the answer was lost)", sent[0]);
console.log("    first call:", first instanceof Error ? first.message : first);
const again = await openDesk().capture(BOOKING, room);
console.log("    same id again, new process:", again);
assert.equal(again.alreadyDone, true);
assert.equal(again.capturedTotal, 120n * UNIT);
assert.equal(sent.length, 1, "nothing was sent again");

// Check-out repeats the room, adds the minibar and releases the rest.
const { amount } = await checkOut(hotel, BOOKING);
assert.equal(amount, 60n * UNIT);
assert.equal(sent.length, 3);
say("Captured 20 more", sent[1]);
say("Released the other 60", sent[2]);

const balance = async (who: string): Promise<unknown> => {
  const { result } = (await server.simulateTransaction(
    new TransactionBuilder(await server.getAccount(setup.publicKey()), {
      fee: BASE_FEE,
      networkPassphrase,
    })
      .addOperation(
        Operation.invokeContractFunction({
          contract: token,
          function: "balance",
          args: [addr(who)],
        }),
      )
      .setTimeout(30)
      .build(),
  )) as rpc.Api.SimulateTransactionSuccessResponse;
  return result && scValToNative(result.retval);
};
assert.equal(await balance(hotel.address), 140n * UNIT);
assert.equal(await balance(wallet), 360n * UNIT);
const end = await hotel.status(BOOKING);
assert.equal(end.state, "released");
console.log("On chain: the hotel has 140, the guest 360 of 500, and the hold is released.");
