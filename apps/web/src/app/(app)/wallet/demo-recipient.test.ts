import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DEMO_RECIPIENT_COPY,
  MOCK_DEMO_RECIPIENT,
  pickDemoRecipient,
  recipientName,
} from "./demo-recipient.ts";
import { addressProblem } from "./wallet-copy.ts";

const SPONSOR = "GBUBEI34QYB2ISEKU2FLYWIBCO4AQKOO5UZQTVDSJBW2ZQGG5ZVOW46E";
const OTHER = "CCUNXZJJIHOHAIO5N4UK2Y5CZ3FWARK7MDPXJ3QLQBKFLWHI7LTWYR3W";

test("testnet: the sponsor's public key by default, ARRHA_DEMO_RECIPIENT when it is valid", () => {
  assert.equal(
    pickDemoRecipient({ mock: false, override: undefined, sponsorPublic: SPONSOR }),
    SPONSOR,
  );
  assert.equal(pickDemoRecipient({ mock: false, override: OTHER, sponsorPublic: SPONSOR }), OTHER);
  // A typo in the env falls back to the sponsor, never to a broken address.
  assert.equal(
    pickDemoRecipient({ mock: false, override: "GNOPE", sponsorPublic: SPONSOR }),
    SPONSOR,
  );
  assert.equal(pickDemoRecipient({ mock: false, override: "", sponsorPublic: SPONSOR }), SPONSOR);
  // No sponsor (relay not configured) and no override: no chip.
  assert.equal(pickDemoRecipient({ mock: false, override: undefined, sponsorPublic: null }), null);
});

test("the offline mock uses its made-up address, and never the sponsor's", () => {
  assert.equal(
    pickDemoRecipient({ mock: true, override: undefined, sponsorPublic: null }),
    MOCK_DEMO_RECIPIENT,
  );
  assert.equal(addressProblem(MOCK_DEMO_RECIPIENT), null);
});

test("the demo hotel is shown by name; any other address shortened", () => {
  assert.equal(recipientName(SPONSOR, SPONSOR), "Demo Hotel, test only");
  assert.equal(recipientName(SPONSOR.toLowerCase(), SPONSOR), "Demo Hotel, test only");
  assert.equal(recipientName(OTHER, SPONSOR), "CCUNXZ…WYR3W");
  assert.equal(recipientName(OTHER, null), recipientName(OTHER, SPONSOR));
});

test("the copy is plain, says it is test money, names no real business", () => {
  const all = Object.values(DEMO_RECIPIENT_COPY).join(" ");
  assert.match(DEMO_RECIPIENT_COPY.name, /test only/);
  assert.match(DEMO_RECIPIENT_COPY.note, /Test money/);
  assert.doesNotMatch(all, /\b[A-Z]{2,}_[A-Z]/);
  assert.ok(!all.includes(String.fromCharCode(0x2014)));
});
