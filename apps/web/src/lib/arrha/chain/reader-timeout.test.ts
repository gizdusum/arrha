/** Sealed (docs/sealed-fixes.md, 25 Dec 2026): a silent RPC must not leave a page loading. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { ChainReader, READ_TIMEOUT_MS } from "./reader.ts";

test("the browser's chain reads give up on a silent RPC", () => {
  const reader = new ChainReader({
    rpcUrl: "https://rpc.invalid",
    networkPassphrase: "Test SDF Network ; September 2015",
    policyId: "CDO56TTNYVURFM4VZB2ASQHKHXYGGVUC7LNPSCNRNFPZMLH54XTHST3V",
    token: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
  });
  assert.equal(reader.server.httpClient.defaults.timeout, READ_TIMEOUT_MS);
});
