/**
 * Sealed (docs/sealed-fixes.md, 25 Dec 2026): an RPC that takes a request and never answers. The
 * SDK's clients had no time limit, so a caller waited 5 minutes.
 */
import { Networks } from "@stellar/stellar-sdk";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { createRpcReader, rpcServer } from "../src/reader.ts";

test("a silent RPC ends in an error after timeoutMs, 30 s by default", async (t) => {
  const server = createServer(() => undefined);
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const rpcUrl = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
  const opts = { rpcUrl, networkPassphrase: Networks.TESTNET, allowHttp: true };
  const reader = createRpcReader({ ...opts, timeoutMs: 150 });
  const late = new Promise((r) => setTimeout(r, 5_000, "STILL WAITING").unref());
  const read = reader.latestLedger().then(
    () => "ANSWER",
    (e: unknown) => String(e),
  );
  assert.match(String(await Promise.race([read, late])), /timeout of 150 ms/);
  assert.equal(rpcServer(opts).httpClient.defaults.timeout, 30_000);
});
