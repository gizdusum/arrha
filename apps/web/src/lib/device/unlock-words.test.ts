import assert from "node:assert/strict";
import { test } from "node:test";
import { NEUTRAL_UNLOCK, platformOf, unlockWords } from "./unlock-words.ts";

const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1";
const IPAD_DESKTOP =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15";
const PIXEL =
  "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
const GALAXY =
  "Mozilla/5.0 (Linux; Android 14; SAMSUNG SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36";
const WINDOWS =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

test("iPhone and iPad say Face ID and iCloud Keychain", () => {
  assert.equal(platformOf(IPHONE), "ios");
  assert.equal(platformOf(IPAD_DESKTOP, 5), "ios");
  assert.equal(unlockWords("ios").short, "Face ID");
  assert.match(unlockWords("ios").savedIn, /iCloud Keychain/);
});

test("Android phones say fingerprint or screen lock and Google Password Manager", () => {
  assert.equal(platformOf(PIXEL), "android");
  assert.equal(platformOf(GALAXY), "android");
  assert.equal(unlockWords("android").long, "fingerprint or screen lock");
  assert.match(unlockWords("android").savedIn, /Google Password Manager/);
  assert.doesNotMatch(JSON.stringify(unlockWords("android")), /Face ID|iCloud/);
});

test("a Mac says Touch ID; anything else gets neutral words naming both", () => {
  assert.equal(platformOf(IPAD_DESKTOP, 0), "mac");
  assert.equal(unlockWords("mac").short, "Touch ID");
  assert.equal(platformOf(WINDOWS), "other");
  assert.equal(platformOf(""), "other");
  assert.equal(NEUTRAL_UNLOCK.short, "Face ID or fingerprint");
  assert.match(NEUTRAL_UNLOCK.savedIn, /iCloud Keychain or Google Password Manager/);
});

test("Android QA, 22 Dec: the Approve glyph is a fingerprint on Android, a face on iPhone", () => {
  assert.equal(unlockWords("android").glyph, "fingerprint");
  assert.equal(unlockWords("ios").glyph, "face");
  assert.equal(unlockWords("mac").glyph, "fingerprint");
  assert.equal(unlockWords("other").glyph, "lock");
  assert.equal(NEUTRAL_UNLOCK.glyph, "lock");
});
