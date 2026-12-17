import assert from "node:assert/strict";
import { test } from "node:test";
import { RemoveRunError, removeEach } from "./remove-closed.ts";
import { HoldError } from "./types.ts";

test("a hold already removed elsewhere does not stop the run", async () => {
  const seen: number[] = [];
  const done = await removeEach(
    ["a", "b", "c"],
    (id) =>
      id === "b"
        ? Promise.reject(new HoldError("NOT_FOUND", "This hold is not on the chain any more"))
        : Promise.resolve(),
    (n) => seen.push(n),
  );
  assert.equal(done, 3);
  assert.deepEqual(seen, [1, 2, 3]);
});

test("any other error stops the run and says how many were removed", async () => {
  const tried: string[] = [];
  await assert.rejects(
    removeEach(
      ["a", "b", "c"],
      (id) => {
        tried.push(id);
        return id === "b"
          ? Promise.reject(new HoldError("PENDING", "still on its way"))
          : Promise.resolve();
      },
      () => undefined,
    ),
    (e) => e instanceof RemoveRunError && e.removed === 1 && e.message === "still on its way",
  );
  assert.deepEqual(tried, ["a", "b"]);
});
