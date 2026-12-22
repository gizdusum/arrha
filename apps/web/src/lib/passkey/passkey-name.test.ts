import assert from "node:assert/strict";
import { test } from "node:test";
import { USER_ID_MAX_BYTES, passkeyName, plainRegistration } from "./passkey-name.ts";

const EM_DASH = String.fromCharCode(0x2014);

test("a passkey is named 'Arrha test wallet, 22 Dec 02:14' in local time, with no em dash", () => {
  const at = new Date(2026, 11, 22, 2, 14, 3);
  assert.equal(passkeyName(at), "Arrha test wallet, 22 Dec 02:14");
  assert.equal(passkeyName(new Date(2027, 0, 5, 23, 7)), "Arrha test wallet, 5 Jan 23:07");
  for (let m = 0; m < 12; m++) assert.ok(!passkeyName(new Date(2026, m, 1)).includes(EM_DASH));
});

test("the kit's em dash and date are removed from what the passkey sheet shows", () => {
  // smart-account-kit 0.11.1 builds our name, an em dash, then `now.toLocaleString()`.
  const name = `Arrha test wallet, 22 Dec 02:14 ${EM_DASH} 12/22/2026, 2:14:03 AM`;
  const out = plainRegistration({
    optionsJSON: { user: { id: "x", name, displayName: name }, rp: { name: "Arrha" } },
  });
  assert.equal(out.optionsJSON.user.name, "Arrha test wallet, 22 Dec 02:14");
  assert.equal(out.optionsJSON.user.displayName, "Arrha test wallet, 22 Dec 02:14");
  assert.deepEqual(out.optionsJSON.rp, { name: "Arrha" });
  assert.ok(!JSON.stringify(out).includes(EM_DASH));
});

test("testnet, 22 Dec: the user handle stays within WebAuthn's 64 bytes", () => {
  const name = passkeyName(new Date(2026, 11, 22, 2, 14));
  // The kit's own handle for this name: base64url of `name:time:random`, over the limit.
  const kitHandle = `${name}:1766369640000:0.12345678901234567`;
  assert.ok(new TextEncoder().encode(kitHandle).length > USER_ID_MAX_BYTES);
  const out = plainRegistration({
    optionsJSON: { user: { id: btoa(kitHandle), name, displayName: name } },
  });
  const raw = atob(out.optionsJSON.user.id.replace(/-/g, "+").replace(/_/g, "/"));
  assert.ok(raw.length >= 1 && raw.length <= USER_ID_MAX_BYTES);
  assert.equal(raw.length, 16);
  assert.match(out.optionsJSON.user.id, /^[A-Za-z0-9_-]+$/);
  // A fresh handle each time.
  const again = plainRegistration({ optionsJSON: { user: { id: "x", name, displayName: name } } });
  assert.notEqual(again.optionsJSON.user.id, out.optionsJSON.user.id);
});
