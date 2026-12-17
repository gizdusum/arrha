import assert from "node:assert/strict";
import { test } from "node:test";
import { p256 } from "@noble/curves/nist.js";
import {
  type Assertion,
  type FindDeps,
  WalletLookupError,
  base64UrlEncode,
  candidateKeys,
  checkClientData,
  findPasskeyWallet,
  passkeyKeyData,
  signedDigest,
  toHex,
} from "./recover.ts";

const WALLET = "CAN236N4ZPHU4P34QZJ3S7UKEXTJJRQM4Z4V25OMV66U2FSLP322UMYU";
const OTHER = "CB64D3G7SM2RTH6JSGG34DDTFTQ5CFDKVDZJZSODMCX4NJ2HV2KN7OHT";
const CRED = "q83vEjRWeJA"; // base64url of ab cd ef 12 34 56 78 90

const CHALLENGE = new Uint8Array(32).fill(7);
const ORIGIN = "https://arrha.app";
const clientData = (over: object = {}) => ({
  type: "webauthn.get",
  challenge: base64UrlEncode(CHALLENGE),
  origin: ORIGIN,
  crossOrigin: false,
  ...over,
});

/** A passkey: a P-256 key that signs WebAuthn assertions as an authenticator does. */
function passkey() {
  const { secretKey, publicKey } = p256.keygen();
  const pub = toHex(p256.getPublicKey(secretKey, false));
  const sign = (credentialId = CRED, highS = false, client: object = clientData()): Assertion => {
    const a = {
      credentialId,
      authenticatorData: crypto.getRandomValues(new Uint8Array(37)),
      clientDataJSON: new TextEncoder().encode(JSON.stringify(client)),
      signature: new Uint8Array(),
    };
    let sig = p256.Signature.fromBytes(
      p256.sign(signedDigest(a), secretKey, { prehash: false, lowS: true }),
    );
    // Some authenticators do not normalize S; the key must still be found.
    if (highS) sig = new p256.Signature(sig.r, p256.Point.CURVE().n - sig.s);
    return { ...a, signature: sig.toBytes("der") };
  };
  return { pub, publicKey, sign };
}

/** The factory and the wallet as the chain shows them: one wallet for one passkey. */
function chain(credentialId: string, pub: string, rule0 = [passkeyKeyData(credentialId, pub)]) {
  const asked: string[] = [];
  const deps: FindDeps = {
    walletFor: (c, k) => {
      asked.push(k);
      return Promise.resolve(
        c === credentialId && k === pub
          ? { address: WALLET, deployed: true }
          : { address: OTHER, deployed: false },
      );
    },
    passkeySignersOnRule0: (a) => Promise.resolve(a === WALLET ? rule0 : []),
  };
  return { deps, asked };
}

test("the passkey's own public key is among the keys recovered from an assertion", () => {
  const p = passkey();
  for (const highS of [false, true]) {
    const keys = candidateKeys(p.sign(CRED, highS));
    assert.ok(keys.includes(p.pub), `highS ${String(highS)}`);
    assert.ok(keys.length >= 1 && keys.length <= 4);
    for (const k of keys) assert.match(k, /^04([0-9a-f]{2}){64}$/);
  }
});

test("a garbled signature gives no keys", () => {
  const p = passkey();
  assert.deepEqual(candidateKeys({ ...p.sign(), signature: new Uint8Array([1, 2, 3]) }), []);
});

test("the wallet the factory vouches for is found from one assertion, with no local record", async () => {
  const p = passkey();
  const { deps, asked } = chain(CRED, p.pub);
  assert.deepEqual(await findPasskeyWallet(p.sign(), deps), {
    contractId: WALLET,
    publicKey: p.pub,
  });
  assert.ok(asked.includes(p.pub));
});

test("another passkey, or the same key under another credential id, finds no wallet", async () => {
  const owner = passkey();
  const { deps } = chain(CRED, owner.pub);
  await assert.rejects(
    findPasskeyWallet(passkey().sign(), deps),
    (e) => e instanceof WalletLookupError && e.code === "NOT_FOUND",
  );
  // The address binds the credential id too.
  await assert.rejects(
    findPasskeyWallet(owner.sign("AAAA"), deps),
    (e) => e instanceof WalletLookupError && e.code === "NOT_FOUND",
  );
});

test("a wallet whose rule 0 no longer has this passkey is not opened", async () => {
  const p = passkey();
  const { deps } = chain(CRED, p.pub, [passkeyKeyData(CRED, passkey().pub)]);
  await assert.rejects(
    findPasskeyWallet(p.sign(), deps),
    (e) => e instanceof WalletLookupError && e.code === "NOT_ARRHA_WALLET",
  );
});

test("two candidates the factory both vouches for are refused, not guessed", async () => {
  const p = passkey();
  const deps: FindDeps = {
    walletFor: (_c, k) =>
      Promise.resolve({ address: k === p.pub ? WALLET : OTHER, deployed: true }),
    passkeySignersOnRule0: () => Promise.resolve([passkeyKeyData(CRED, p.pub)]),
  };
  const a = p.sign();
  // ECDSA recovery gives two keys for all but a negligible share of signatures.
  assert.ok(candidateKeys(a).length >= 2);
  await assert.rejects(
    findPasskeyWallet(a, deps),
    (e) => e instanceof WalletLookupError && e.code === "NOT_ARRHA_WALLET",
  );
});

test("a read error is not taken as 'no wallet'", async () => {
  const p = passkey();
  const deps: FindDeps = {
    walletFor: () => Promise.reject(new Error("rpc down")),
    passkeySignersOnRule0: () => Promise.resolve([]),
  };
  await assert.rejects(findPasskeyWallet(p.sign(), deps), /rpc down/);
});

test("only a sign-in for this challenge on this page is accepted", () => {
  const p = passkey();
  checkClientData(p.sign(), CHALLENGE, ORIGIN);
  for (const bad of [
    clientData({ type: "webauthn.create" }),
    clientData({ challenge: base64UrlEncode(new Uint8Array(32).fill(8)) }),
    clientData({ origin: "https://arrha.app.evil.example" }),
    clientData({ origin: undefined }),
  ])
    assert.throws(
      () => checkClientData(p.sign(CRED, false, bad), CHALLENGE, ORIGIN),
      (e) => e instanceof WalletLookupError && e.code === "BAD_ASSERTION",
    );
  assert.throws(
    () =>
      checkClientData({ ...p.sign(), clientDataJSON: new Uint8Array([1, 2]) }, CHALLENGE, ORIGIN),
    (e) => e instanceof WalletLookupError && e.code === "BAD_ASSERTION",
  );
});

test("base64url encoding matches the browser's challenge encoding", () => {
  assert.equal(base64UrlEncode(new Uint8Array([0xfb, 0xff, 0xfe])), "-__-");
  assert.equal(base64UrlEncode(new Uint8Array([1])), "AQ");
});
