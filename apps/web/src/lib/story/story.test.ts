import assert from "node:assert/strict";
import { test } from "node:test";
import { deskView, guestView, newStory, parseStory, type StoryState } from "./story.ts";

const asked: StoryState = { ...newStory(), holdId: "h1", query: "hold=h1" };

test("the desk's screens follow the real hold", () => {
  assert.equal(deskView(null, null).screen, "intro");
  assert.deepEqual(deskView(newStory(), null), { step: 1, role: "desk", screen: "ask" });
  assert.equal(deskView(asked, null).screen, "waiting");
  assert.equal(deskView(asked, "requested").screen, "waiting");
  assert.deepEqual(deskView(asked, "active"), { step: 3, role: "desk", screen: "charge" });
  assert.equal(deskView(asked, "captured").screen, "charged");
  assert.equal(deskView(asked, "released").screen, "charged");
  assert.equal(deskView(asked, "expired").screen, "expired");
  assert.equal(deskView(asked, "declined").screen, "declined");
  assert.equal(deskView({ ...asked, finished: true }, "captured").step, 5);
});

test("the expiry ending never offers a charge: the desk waits for the real end", () => {
  const expiry = { ...asked, ending: "expiry" as const };
  assert.equal(deskView(expiry, "active").screen, "expiring");
  assert.equal(deskView(expiry, "expired").screen, "expired");
});

test("the guest's screens", () => {
  assert.deepEqual(guestView("requested"), { step: 2, role: "guest", screen: "approve" });
  assert.equal(guestView("active").screen, "approved");
  assert.deepEqual(guestView("captured"), { step: 4, role: "guest", screen: "result" });
  assert.equal(guestView("expired").step, 4);
});

test("a stored story is read back, anything else is no story", () => {
  assert.deepEqual(parseStory(JSON.stringify(asked)), asked);
  assert.equal(parseStory(null), null);
  assert.equal(parseStory("{"), null);
  assert.equal(parseStory(JSON.stringify({ ...asked, v: 2 })), null);
  assert.equal(parseStory(JSON.stringify({ ...asked, ending: "x" })), null);
});
