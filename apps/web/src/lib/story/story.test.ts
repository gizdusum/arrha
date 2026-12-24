import assert from "node:assert/strict";
import { test } from "node:test";
import type { HoldStatus } from "../arrha/types.ts";
import {
  deskView,
  guestView,
  newStory,
  parseStory,
  type StoryHold,
  type StoryState,
} from "./story.ts";

const NOW = Date.parse("2026-12-24T12:00:00Z");
const at = (status: HoldStatus, over: Partial<StoryHold> = {}): StoryHold => ({
  status,
  ruleId: status === "requested" ? null : 1,
  expiresAt: "2026-12-24T13:00:00Z",
  ...over,
});
const asked: StoryState = { ...newStory(), holdId: "h1", query: "hold=h1" };

test("the desk's screens follow the real hold", () => {
  assert.equal(deskView(null, null, NOW).screen, "intro");
  assert.deepEqual(deskView(newStory(), null, NOW), { step: 1, role: "desk", screen: "ask" });
  assert.equal(deskView(asked, null, NOW).screen, "waiting");
  assert.equal(deskView(asked, at("requested"), NOW).screen, "waiting");
  assert.deepEqual(deskView(asked, at("active"), NOW), { step: 3, role: "desk", screen: "charge" });
  assert.equal(deskView(asked, at("captured"), NOW).screen, "charged");
  assert.equal(deskView(asked, at("released"), NOW).screen, "charged");
  assert.equal(deskView(asked, at("expired"), NOW).screen, "expired");
  assert.equal(deskView(asked, at("declined"), NOW).screen, "declined");
  assert.equal(deskView({ ...asked, finished: true }, at("captured"), NOW).step, 5);
});

test("the expiry ending never offers a charge: the desk waits for the real end", () => {
  const expiry = { ...asked, ending: "expiry" as const };
  assert.equal(deskView(expiry, at("active"), NOW).screen, "expiring");
  assert.equal(deskView(expiry, at("expired"), NOW).screen, "expired");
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

test("a request nobody answered in time ends the wait, unless an approval may still land", () => {
  const late = { expiresAt: "2026-12-24T11:59:59Z" };
  const show = (h: StoryHold) => deskView(asked, h, NOW).screen;
  assert.equal(show(at("requested", late)), "unanswered");
  const pending = { kind: "approve", at: NOW - 1000 } as const;
  assert.equal(show(at("requested", { ...late, pending })), "waiting");
  // The offline demo closes it itself, with no hold behind it.
  assert.equal(show(at("expired", { ...late, ruleId: null })), "unanswered");
  assert.equal(show(at("expired", late)), "expired");
});

test("after a reload the desk says nothing about a hold it has not read yet", () => {
  assert.deepEqual(deskView(asked, null, NOW, true), { step: 0, role: null, screen: "loading" });
  assert.equal(deskView(asked, at("active"), NOW, true).screen, "charge");
  assert.equal(deskView(newStory(), null, NOW, true).screen, "ask");
});
