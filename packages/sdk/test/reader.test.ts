/**
 * Archived entries read like live ones (review, 22 Dec 2026). A payer's wallet instance and a
 * hold rule nobody has read since the approval live 7 days on testnet, less than the longest
 * hold. Since Protocol 23 the RPC still returns an archived entry (`liveUntilLedgerSeq` 0) and
 * simulates over it (the transaction data then lists it for automatic restore), so `verifyHold`
 * keeps working. The answers below were recorded from the public testnet RPC on 22 Dec 2026 for
 * a contract whose instance and code were both archived. If the reader ever treats either
 * answer as missing, a valid long hold would be refused.
 */
import { Networks } from "@stellar/stellar-sdk";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { createRpcReader } from "../src/reader.ts";

const ARCHIVED = "CAJCZZYL62TY4YN3F6QKWBI4L7TVYUTB3UNFSY3TE2ZAVRSKW3FAHEB3";
const WASM = "e105c599e0bb910bd2d66c0e7fb84176a5599d6ccfe83db342f1eb12d854d792";
const ANSWERS: Record<string, unknown> = {
  getLedgerEntries: {
    entries: [
      {
        key: "AAAABgAAAAESLOcL9qeOYbsvoKsFHF/nXFJh3RpZY3MmsgrGSrbKAwAAABQAAAAB",
        // The instance without its storage map.
        xdr: "AAAABgAAAAAAAAABEiznC/anjmG7L6CrBRxf51xSYd0aWWNzJrIKxkq2ygMAAAAUAAAAAQAAABMAAAAA4QXFmeC7kQvS1mwOf7hBdqVZnWzP6D2zQvHrEthU15IAAAAA",
        lastModifiedLedgerSeq: 6_251_454,
        liveUntilLedgerSeq: 0,
        extXdr: "AAAAAA==",
      },
    ],
    latestLedger: 6_386_050,
  },
  simulateTransaction: {
    transactionData:
      "AAAAAQAAAAIAAAAAAAAAAQAAAAAAAAACAAAABgAAAAESLOcL9qeOYbsvoKsFHF/nXFJh3RpZY3MmsgrGSrbKAwAAABQAAAABAAAAB+EFxZngu5EL0tZsDn+4QXalWZ1sz+g9s0Lx6xLYVNeSADm8RQAAWewAAFnsAAAADLPO+XI=",
    events: [],
    minResourceFee: "54556293490",
    results: [{ auth: [], xdr: "AAAAAwAAAA4=" }],
    latestLedger: 6_386_050,
  },
};

test("an archived contract instance and a call on it read like live ones", async (t) => {
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (c: Buffer) => (body += c.toString()));
    req.on("end", () => {
      const { id, method } = JSON.parse(body) as { id: number; method: string };
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ jsonrpc: "2.0", id, result: ANSWERS[method] }));
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const { port } = server.address() as AddressInfo;
  const reader = createRpcReader({
    rpcUrl: `http://127.0.0.1:${String(port)}`,
    networkPassphrase: Networks.TESTNET,
    allowHttp: true,
  });
  assert.deepEqual(await reader.contractWasmHash(ARCHIVED), { value: WASM, ledger: 6_386_050 });
  assert.deepEqual(await reader.call(ARCHIVED, "decimals", []), {
    value: "AAAAAwAAAA4=",
    ledger: 6_386_050,
  });
});
