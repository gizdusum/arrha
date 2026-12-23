/** The offline examples run to the end with the results they print. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { main as hotel } from "../examples/hotel-stay.ts";
import { main as provider } from "../examples/payment-provider.ts";

const quiet = () => undefined;

describe("examples", () => {
  it("hotel: charges 140 and releases 60 in three transactions, despite lost answers", async () => {
    assert.deepEqual(await hotel(quiet), ["1400000000", "600000000", "3"]);
  });

  it("provider: keeps merchants apart and refuses the fake hold", async () => {
    assert.deepEqual(await provider(quiet), [
      "accepted PAY-1",
      "accepted PAY-1",
      "accepted PAY-1",
      "refused NOT_FACTORY_ACCOUNT",
      "captured 100",
      "released 400",
      "captured 150",
      "released 350",
      "captured 200",
      "released 300",
    ]);
  });
});
