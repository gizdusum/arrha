/** The RPC-backed parts against a local JSON-RPC server with canned answers. */
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import {
  Account,
  Keypair,
  Networks,
  SorobanDataBuilder,
  TransactionBuilder,
  xdr,
} from "@stellar/stellar-sdk";
import { authorizeAsMerchant } from "../src/auth.ts";
import { buildCapture, buildRelease } from "../src/builders.ts";
import { createRpcChain } from "../src/chain.ts";
import {
  ArrhaClientError,
  ArrhaSdkError,
  ChainCallError,
  SubmissionRefusedError,
} from "../src/errors.ts";
import { createHoldFeed } from "../src/feed.ts";
import { createRpcReader } from "../src/reader.ts";
import {
  createRelaySubmitter,
  createRpcSubmitter,
  type RpcSubmitterOptions,
  type SignedCall,
} from "../src/submitters.ts";
import { FakeChain, signerOf } from "./fake-chain.ts";
import { contract, gAddress } from "./fixtures.ts";

type Answer = (params: Record<string, unknown>) => unknown;
let answers: Record<string, Answer> = {};
const asked: string[] = [];
const server = createServer((req, res) => {
  let body = "";
  req.on("data", (d: Buffer) => (body += d.toString()));
  req.on("end", () => {
    const { id, method, params } = JSON.parse(body) as {
      id: number;
      method: string;
      params: Record<string, unknown>;
    };
    asked.push(method);
    const result = answers[method]?.(params);
    res.setHeader("content-type", "application/json");
    res.end(
      JSON.stringify(
        result === undefined
          ? { jsonrpc: "2.0", id, error: { code: -32600, message: `no ${method}` } }
          : { jsonrpc: "2.0", id, result },
      ),
    );
  });
});
let rpcUrl = "";
before(async () => {
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  rpcUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => server.close());

const kp = Keypair.random();
const HASH = "ab".repeat(32);
const release = buildRelease({ policy: contract(), account: contract(), ruleId: 1 });
const call: SignedCall = { func: release.hostFunction, auth: [] };
const VOID = xdr.ScVal.scvVoid().toXdr("base64");
const simulation = (minResourceFee = "1000", dataFee = minResourceFee) => ({
  id: "1",
  latestLedger: 10,
  events: [],
  transactionData: new SorobanDataBuilder().setResourceFee(dataFee).build().toXdr("base64"),
  minResourceFee,
  cost: { cpuInsns: "0", memBytes: "0" },
  results: [{ auth: [], xdr: VOID }],
});

describe("createRpcSubmitter", () => {
  const submitter = (over: Partial<RpcSubmitterOptions> = {}) =>
    createRpcSubmitter({
      rpcUrl,
      allowHttp: true,
      maxFeeStroops: 100_000n,
      pollAttempts: 1,
      feePayer: {
        address: kp.publicKey(),
        signTransaction: (envelope) => {
          const tx = TransactionBuilder.fromXdr(envelope, Networks.TESTNET);
          tx.sign(kp);
          return Promise.resolve(tx.toEnvelope().toXdr("base64"));
        },
      },
      ...over,
    });
  const account = () => {
    const entry = new xdr.AccountEntry({
      accountId: kp.xdrAccountId(),
      balance: xdr.Int64.fromString("100000000"),
      seqNum: xdr.Int64.fromString("7"),
      numSubEntries: 0,
      inflationDest: null,
      flags: 0,
      homeDomain: "",
      thresholds: new Uint8Array([1, 0, 0, 0]),
      signers: [],
      ext: xdr.AccountEntryExt.v0(),
    });
    const key = xdr.LedgerKey.account(new xdr.LedgerKeyAccount({ accountId: kp.xdrAccountId() }));
    return {
      latestLedger: 10,
      entries: [
        {
          key: key.toXdr("base64"),
          xdr: xdr.LedgerEntryData.account(entry).toXdr("base64"),
          lastModifiedLedgerSeq: 1,
        },
      ],
    };
  };
  let sent: string[] = [];
  const network = (over: Record<string, Answer> = {}) => {
    sent = [];
    asked.length = 0;
    answers = {
      getLedgerEntries: account,
      simulateTransaction: () => simulation(),
      sendTransaction: (p) => {
        sent.push(String(p.transaction));
        return { status: "PENDING", hash: HASH, latestLedger: 10, latestLedgerCloseTime: "0" };
      },
      getTransaction: () => ({ status: "NOT_FOUND", latestLedger: 11, oldestLedger: 1 }),
      ...over,
    };
  };

  it("sends one signed testnet transaction and says pending until it is seen", async () => {
    network();
    assert.deepEqual(await submitter().submit(call), { hash: HASH, status: "pending" });
    const tx = TransactionBuilder.fromXdr(sent[0] ?? "", Networks.TESTNET);
    assert.equal(tx.signatures.length, 1);
    assert.equal(tx.operations.length, 1);
    assert.equal(sent.length, 1);
  });

  it("refuses a fee above the limit before signing", async () => {
    const feePayer = {
      address: kp.publicKey(),
      signTransaction: () => assert.fail("asked to sign"),
    };
    // The RPC's quote and the fee inside its transaction data are both checked.
    for (const sim of [simulation("99999999"), simulation("1", "99999999")]) {
      network({ simulateTransaction: () => sim });
      await assert.rejects(
        submitter({ feePayer }).submit(call),
        (e) => e instanceof SubmissionRefusedError && e.reason === "FEE_ABOVE_LIMIT",
      );
    }
    assert.equal(sent.length, 0);
  });

  it("sends nothing when the simulation fails or the fee payer signs something else", async () => {
    network({ simulateTransaction: () => ({ id: "1", latestLedger: 10, error: "HostError" }) });
    await assert.rejects(submitter().submit(call), ChainCallError);
    network();
    const other = new TransactionBuilder(new Account(kp.publicKey(), "1"), {
      fee: "100",
      networkPassphrase: Networks.TESTNET,
    })
      .setTimeout(30)
      .build();
    const feePayer = {
      address: kp.publicKey(),
      signTransaction: () => Promise.resolve(other.toEnvelope().toXdr("base64")),
    };
    await assert.rejects(
      submitter({ feePayer }).submit(call),
      (e) => e instanceof SubmissionRefusedError && e.reason === "FEE_PAYER_CHANGED_TX",
    );
    assert.equal(sent.length, 0);
  });

  it("reports a network refusal as one", async () => {
    network({
      sendTransaction: () => ({
        status: "TRY_AGAIN_LATER",
        hash: HASH,
        latestLedger: 10,
        latestLedgerCloseTime: "0",
      }),
    });
    await assert.rejects(
      submitter().submit(call),
      (e) => e instanceof SubmissionRefusedError && e.reason === "TRY_AGAIN_LATER",
    );
  });
});

describe("createRelaySubmitter", () => {
  const relay = (body: unknown) =>
    createRelaySubmitter({
      url: "https://relay.example/api/relay",
      fetch: () => Promise.resolve(new Response(JSON.stringify(body))),
    });

  it("maps the relay's answers", async () => {
    const ok = (status: string) => relay({ success: true, data: { hash: HASH, status } });
    assert.deepEqual(await ok("SUCCESS").submit(call), { hash: HASH, status: "confirmed" });
    assert.deepEqual(await ok("PENDING").submit(call), { hash: HASH, status: "pending" });
    await assert.rejects(
      relay({ success: false, error: "busy", reason: "NETWORK_BUSY" }).submit(call),
      (e) => e instanceof SubmissionRefusedError && e.reason === "NETWORK_BUSY",
    );
  });

  it("treats an answer it does not understand as lost, not as refused", async () => {
    for (const body of [null, "<html>", { success: true, data: { hash: null, status: "SUCCESS" } }])
      await assert.rejects(relay(body).submit(call), (e) => !(e instanceof SubmissionRefusedError));
  });

  it("does not send signed calls over plain http, except on this machine", () => {
    assert.throws(() => createRelaySubmitter({ url: "http://relay.example" }), ArrhaClientError);
    assert.ok(createRelaySubmitter({ url: "http://localhost:3100/api/relay" }));
  });
});

describe("createRpcChain", () => {
  const chain = () =>
    createRpcChain({ rpcUrl, allowHttp: true, networkPassphrase: Networks.TESTNET });

  it("reads the network, the event window and auth entries", async () => {
    const auth = await new FakeChain().authEntries(
      buildCapture({
        account: contract(),
        token: contract(),
        to: gAddress(),
        amount: 1n,
        ruleId: 1,
      }).hostFunction,
    );
    answers = {
      getNetwork: () => ({ passphrase: Networks.TESTNET, protocolVersion: "30" }),
      getHealth: () => ({ status: "healthy", latestLedger: 9, oldestLedger: 2 }),
      simulateTransaction: () => ({ ...simulation(), results: [{ auth, xdr: VOID }] }),
    };
    assert.equal(await chain().networkPassphrase(), Networks.TESTNET);
    assert.deepEqual(await chain().eventWindow(), { oldestLedger: 2, latestLedger: 9 });
    assert.deepEqual(await chain().authEntries(release.hostFunction), auth);
    answers = { simulateTransaction: () => ({ id: "1", latestLedger: 9, error: "HostError" }) };
    await assert.rejects(chain().authEntries(release.hostFunction), ChainCallError);
  });

  it("feeds the hold feed from raw getEvents pages", async () => {
    const fake = new FakeChain();
    const merchant = gAddress();
    fake.approve({ requestId: "aaaaaaaaaa", merchant, amount: 5n });
    fake.approve({ requestId: "aaaaaaaaaa", merchant, amount: 6n });
    const seen: unknown[] = [];
    interface Asked {
      startLedger?: number;
      filters: { contractIds: string[]; topics: string[][] }[];
      pagination: { cursor?: string; limit: number };
    }
    const raw = await fake.events({
      contractId: fake.policy,
      topics: [["*", "*", "*", "*"]],
      from: { startLedger: 1_000_000 },
      limit: 10,
    });
    const pages = raw.events.map((e) => ({
      latestLedger: raw.latestLedger,
      oldestLedger: 1,
      latestLedgerCloseTime: "0",
      oldestLedgerCloseTime: "0",
      cursor: e.id,
      events: [{ ...e, type: "contract", topic: e.topics, ledgerClosedAt: "" }],
    }));
    answers = {
      getNetwork: () => ({ passphrase: Networks.TESTNET, protocolVersion: "30" }),
      getHealth: () => ({ status: "healthy", latestLedger: raw.latestLedger, oldestLedger: 1 }),
      getEvents: (p) => {
        const q = p as unknown as Asked;
        seen.push(q.pagination.cursor ?? q.startLedger);
        assert.deepEqual(q.filters[0]?.contractIds, [fake.policy]);
        return pages.shift();
      },
    };
    const feed = createHoldFeed({
      chain: chain(),
      policy: fake.policy,
      merchants: [merchant],
      pageSize: 1,
    });
    const a = await feed.read({ fromLedger: 1_000_000 });
    const b = await feed.read({ cursor: a.cursor });
    assert.deepEqual([a.events[0]?.amount, b.events[0]?.amount], [5n, 6n]);
    assert.equal(a.caughtUp, false);
    assert.deepEqual(seen, [1_000_000, a.cursor]);
  });
});

describe("mainnet in the low-level functions", () => {
  const refused = (e: unknown) => e instanceof ArrhaSdkError && e.code === "NETWORK_NOT_ALLOWED";
  it("is refused by the reader, the chain and the signing helpers", async () => {
    const networkPassphrase = Networks.PUBLIC;
    assert.throws(() => createRpcReader({ rpcUrl, networkPassphrase }), refused);
    assert.throws(() => createRpcChain({ rpcUrl, networkPassphrase }), refused);
    await assert.rejects(
      authorizeAsMerchant({
        entries: [],
        expected: release,
        signer: signerOf(kp),
        latestLedger: 1,
        networkPassphrase,
      }),
      refused,
    );
  });
});
