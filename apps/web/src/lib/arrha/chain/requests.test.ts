import assert from "node:assert/strict";
import { test } from "node:test";
import { decodeRequest, encodeRequest, newRequestId, type SharedRequest } from "./requests.ts";

const req: SharedRequest = {
  v: 1,
  id: "abc123xyz0",
  merchant: "GD4BVKSEUKL2AINU6ENPUJZ3Q5DCMPABUF2WTSBZVC33CBWJZBWYCA2L",
  merchantName: "Hotel Galata · Front desk",
  reference: "Room 204",
  token: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
  amount: "2000000000",
  expiresAt: "2026-12-20T10:00:00.000Z",
};

test("a request survives the link round trip, including non-ASCII names", () => {
  const param = encodeRequest(req);
  assert.match(param, /^[A-Za-z0-9_-]+$/);
  assert.deepEqual(decodeRequest(param), req);
});

test("malformed or tampered links decode to null", () => {
  assert.equal(decodeRequest(null), null);
  assert.equal(decodeRequest("not base64!"), null);
  assert.equal(decodeRequest(encodeRequest(req).slice(0, -4)), null);
  const bad = (patch: Record<string, unknown>) =>
    decodeRequest(
      btoa(JSON.stringify({ ...req, ...patch }))
        .replace(/\+/g, "-")
        .replace(/\//g, "_")
        .replace(/=+$/, ""),
    );
  assert.equal(bad({ amount: "0" }), null);
  assert.equal(bad({ amount: "-5" }), null);
  assert.equal(bad({ merchant: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA" }), null);
  assert.equal(bad({ extra: 1 }), null);
  assert.equal(bad({ v: 2 }), null);
});

test("request ids are 10 lowercase alphanumerics", () => {
  for (let i = 0; i < 20; i++) assert.match(newRequestId(), /^[a-z0-9]{10}$/);
});

test("a forged link cannot smuggle control or bidi characters", () => {
  const forged = {
    v: 1,
    id: "abcdefghij",
    merchant: "GD4BVKSEUKL2AINU6ENPUJZ3Q5DCMPABUF2WTSBZVC33CBWJZBWYCA2L",
    merchantName: "Bank‮gnp.exe⁦\u0007",
    reference: "a\r\nb c",
    token: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
    amount: "10",
    expiresAt: "2026-12-20T10:00:00.000Z",
  };
  const param = Buffer.from(JSON.stringify(forged)).toString("base64url");
  const r = decodeRequest(param);
  assert.ok(r);
  assert.equal(r.merchantName, "Bankgnp.exe");
  assert.equal(r.reference, "a b c");
});
