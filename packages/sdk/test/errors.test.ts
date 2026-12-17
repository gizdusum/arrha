import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ACCOUNT_ERRORS, ARRHA_ERRORS, decodeArrhaError, errorText } from "../src/errors.ts";

describe("error tables", () => {
  it("Arrha codes are 1..18, contiguous, as in error.rs", () => {
    assert.deepEqual(
      Object.values(ARRHA_ERRORS),
      Array.from({ length: 18 }, (_, i) => i + 1),
    );
  });
  it("account codes are unique", () => {
    const codes = Object.values(ACCOUNT_ERRORS);
    assert.equal(new Set(codes).size, codes.length);
  });
});

describe("decodeArrhaError", () => {
  it("finds an Arrha code in a simulation error (testnet e2e self-hold)", () => {
    assert.deepEqual(
      decodeArrhaError(new Error("self hold: simulation HostError: Error(Contract, #16)")),
      {
        kind: "arrha",
        code: 16,
        name: "InsufficientFunds",
      },
    );
  });

  it("finds the policy's code inside an auth failure's diagnostic log", () => {
    const log =
      "HostError: Error(Auth, InvalidAction)\n 0: [Diagnostic Event] topics:[error, Error(Contract, #10)]";
    assert.deepEqual(decodeArrhaError(log), { kind: "arrha", code: 10, name: "BelowHeld" });
  });

  it("finds account codes", () => {
    assert.deepEqual(decodeArrhaError("Error(Contract, #3016)"), {
      kind: "account",
      code: 3016,
      name: "UnauthorizedSigner",
    });
  });

  it("skips codes it does not know and takes the next known one", () => {
    assert.deepEqual(decodeArrhaError("Error(Contract, #99) then Error(Contract, #8)"), {
      kind: "arrha",
      code: 8,
      name: "OverCapture",
    });
  });

  it("reports an opaque auth rejection", () => {
    assert.deepEqual(decodeArrhaError(new Error("HostError: Error(Auth, InvalidAction)")), {
      kind: "auth-rejected",
    });
  });

  it("reports anything else as unknown, including plain objects", () => {
    assert.deepEqual(decodeArrhaError({ code: 503 }), { kind: "unknown", message: '{"code":503}' });
    assert.equal(decodeArrhaError(undefined).kind, "unknown");
  });

  it("errorText handles every thrown shape", () => {
    assert.equal(errorText(new Error("x")), "x");
    assert.equal(errorText("y"), "y");
    assert.equal(errorText(() => 1).includes("=>"), true);
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    assert.equal(errorText(cyclic), "[object Object]");
  });
});
