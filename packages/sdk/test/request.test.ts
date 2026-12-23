/** The wallet's own decoder (`apps/web`) must read what the SDK encodes. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { decodeRequest } from "../../../apps/web/src/lib/arrha/chain/requests.ts";
import { encodeWalletRequest, newRequestId, requestIdOfRule } from "../src/request.ts";
import { contract, gAddress } from "./fixtures.ts";

describe("wallet request", () => {
  it("is read back by the wallet exactly", () => {
    const r = {
      id: newRequestId(),
      merchant: gAddress(),
      merchantName: "Otel Çırağan & Söhne",
      reference: "BOOKING 1/2",
      token: contract(),
      amount: 200_0000000n,
      expiresAt: new Date("2027-01-05T10:00:00Z"),
    };
    const req = encodeWalletRequest(r);
    assert.match(req, /^[A-Za-z0-9_-]+$/);
    assert.deepEqual(decodeRequest(req), {
      ...r,
      v: 1,
      amount: "2000000000",
      expiresAt: "2027-01-05T10:00:00.000Z",
    });
  });

  it("makes ids the wallet accepts and finds them in the rule's name", () => {
    const ids = Array.from({ length: 200 }, newRequestId);
    for (const id of ids) assert.equal(requestIdOfRule(`arrha ${id}`), id);
    assert.equal(new Set(ids).size, ids.length);
    for (const name of ["arrha hold", "arrha", "arrha aaaaaaaaaaa", " arrha aaaaaaaaaa"])
      assert.equal(requestIdOfRule(name), null);
  });
});
