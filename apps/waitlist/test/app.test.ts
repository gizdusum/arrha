import assert from "node:assert/strict";
import { test } from "node:test";
import { JOINED, errorLocation } from "../src/app.ts";
import { NOW, form, start } from "./helpers.ts";

const ok = form({ email: "Guest@Example.com", consent: "yes", website: "" });

test("a sign-up stores only the email, the time and the consent version", async () => {
  const h = await start();
  try {
    assert.deepEqual(await h.post(ok), { status: 303, location: JOINED });
    assert.deepEqual(h.store.all(), [
      { email: "guest@example.com", created_at: NOW.toISOString(), consent_version: "test-1" },
    ]);
  } finally {
    await h.close();
  }
});

test("a repeat looks exactly like a new sign-up and changes nothing", async () => {
  const h = await start();
  try {
    const first = await h.post(ok);
    const again = await h.post(form({ email: " GUEST@example.com", consent: "yes" }));
    assert.deepEqual(again, first);
    assert.equal(h.store.count(), 1);
  } finally {
    await h.close();
  }
});

test("a filled honeypot gets the success answer but stores nothing", async () => {
  const h = await start();
  try {
    const r = await h.post(
      form({ email: "bot@example.com", consent: "yes", website: "http://spam" }),
    );
    assert.deepEqual(r, { status: 303, location: JOINED });
    assert.equal(h.store.count(), 0);
  } finally {
    await h.close();
  }
});

test("errors redirect back with a code the page can show", async () => {
  const h = await start();
  try {
    assert.equal(
      (await h.post(form({ email: "nope", consent: "yes" }))).location,
      errorLocation("email"),
    );
    assert.equal(
      (await h.post(form({ email: "a@example.com" }))).location,
      errorLocation("consent"),
    );
    const json = await h.post('{"email":"a@example.com"}', { "content-type": "application/json" });
    assert.equal(json.location, errorLocation("invalid"));
    const big = await h.post(
      form({ email: "a@example.com", consent: "yes", pad: "x".repeat(3000) }),
    );
    assert.equal(big.location, errorLocation("invalid"));
    assert.equal(h.store.count(), 0);
  } finally {
    await h.close();
  }
});

test("only POST /api/waitlist is served", async () => {
  const h = await start();
  try {
    const get = await fetch(h.url);
    assert.equal(get.status, 405);
    assert.equal(get.headers.get("allow"), "POST");
    assert.equal(
      (await fetch(h.url.replace("/api/waitlist", "/other"), { method: "POST" })).status,
      404,
    );
  } finally {
    await h.close();
  }
});

test("too many attempts from one client are refused, others still get in", async () => {
  const h = await start({ ipLimit: 2 });
  try {
    const as = (ip: string, email: string) =>
      h.post(form({ email, consent: "yes" }), { "x-real-ip": ip });
    assert.equal((await as("203.0.113.1", "a@example.com")).location, JOINED);
    assert.equal((await as("203.0.113.1", "b@example.com")).location, JOINED);
    assert.equal((await as("203.0.113.1", "c@example.com")).location, errorLocation("rate"));
    assert.equal((await as("203.0.113.2", "d@example.com")).location, JOINED);
    assert.equal(h.store.count(), 3);
  } finally {
    await h.close();
  }
});

test("the hourly cap stops everyone once reached", async () => {
  const h = await start({ globalHourly: 2 });
  try {
    for (const [i, ip] of ["198.51.100.1", "198.51.100.2", "198.51.100.3"].entries()) {
      const r = await h.post(form({ email: `p${i}@example.com`, consent: "yes" }), {
        "x-real-ip": ip,
      });
      assert.equal(r.location, i < 2 ? JOINED : errorLocation("rate"));
    }
  } finally {
    await h.close();
  }
});

test("logs never carry the email address or the client IP", async () => {
  const h = await start({ ipLimit: 3 });
  try {
    const email = "Secret.Person@example.com";
    for (const extra of [{}, {}, { website: "x" }, {}]) {
      await h.post(form({ email, consent: "yes", ...extra }), { "x-real-ip": "192.0.2.77" });
    }
    await h.post(form({ email: "broken@", consent: "yes" }));
    const text = JSON.stringify(h.logs).toLowerCase();
    assert.ok(h.logs.length >= 5);
    assert.doesNotMatch(text, /secret\.person|example\.com|broken@|192\.0\.2\.77/);
    assert.deepEqual(
      h.logs.map((l) => l.outcome),
      ["added", "exists", "honeypot", "rate_ip", "invalid_email"],
    );
  } finally {
    await h.close();
  }
});
