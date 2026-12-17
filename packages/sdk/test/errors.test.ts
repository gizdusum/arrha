import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { StrKey, xdr } from "@stellar/stellar-sdk";
import {
  ACCOUNT_ERRORS,
  ARRHA_ERRORS,
  ChainCallError,
  decodeArrhaError,
  errorText,
} from "../src/errors.ts";
import { contract } from "./fixtures.ts";

const policy = contract();
const account = contract();
const token = contract();
const ctx = { policy, account };
const raised = (by: string, code: number) =>
  ` [Diagnostic Event] contract:${by}, topics:[error, Error(Contract, #${String(code)})], data:"x"\n`;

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

/** A base64 diagnostic error event, as the RPC returns it in `sim.events`. */
function errorEvent(by: string, code: number, topic = "error"): string {
  return new xdr.DiagnosticEvent({
    inSuccessfulContractCall: false,
    event: new xdr.ContractEvent({
      ext: xdr.ExtensionPoint.v0(),
      contractId: new xdr.ContractId(StrKey.decodeContract(by)),
      type: xdr.ContractEventType.diagnostic,
      body: xdr.ContractEventBody.v0(
        new xdr.ContractEventV0({
          topics: [xdr.ScVal.scvSymbol(topic), xdr.ScVal.scvError(xdr.ScError.sceContract(code))],
          data: xdr.ScVal.scvVoid(),
        }),
      ),
    }),
  }).toXdr("base64");
}

describe("decodeArrhaError with structured events (ChainCallError)", () => {
  it("attributes the policy's code from the events, not the bare text", () => {
    const e = new ChainCallError("simulation: HostError: Error(Auth, InvalidAction)", [
      errorEvent(policy, 8),
      errorEvent(account, 3002),
    ]);
    assert.deepEqual(decodeArrhaError(e, ctx), { kind: "arrha", code: 8, name: "OverCapture" });
  });

  it("does not read the token's #10 as BelowHeld", () => {
    const e = new ChainCallError("simulation: HostError: Error(Contract, #10)", [
      errorEvent(token, 10),
    ]);
    assert.equal(decodeArrhaError(e, ctx).kind, "unknown");
    assert.equal(decodeArrhaError(e, { policy: token }).kind, "arrha");
  });

  it("ignores events that are not error events, and junk", () => {
    const e = new ChainCallError("x", [errorEvent(policy, 8, "log"), "junk"]);
    assert.equal(decodeArrhaError(e, ctx).kind, "unknown");
  });

  it("accepts any object with diagnosticEvents", () => {
    const e = { message: "x", diagnosticEvents: [errorEvent(account, 3016)] };
    assert.equal(decodeArrhaError(e, ctx).kind, "account");
    assert.equal(decodeArrhaError({ diagnosticEvents: "nope" }, ctx).kind, "unknown");
  });
});

describe("decodeArrhaError", () => {
  it("finds a code the policy raised (testnet e2e self-hold)", () => {
    const e = new Error(`simulation HostError: Error(Contract, #16)\n${raised(policy, 16)}`);
    assert.deepEqual(decodeArrhaError(e, ctx), {
      kind: "arrha",
      code: 16,
      name: "InsufficientFunds",
    });
  });

  it("finds the policy's code inside an auth failure's diagnostic log", () => {
    const log = `HostError: Error(Auth, InvalidAction)\n${raised(policy, 10)}${raised(account, 3002)}`;
    assert.deepEqual(decodeArrhaError(log, ctx), { kind: "arrha", code: 10, name: "BelowHeld" });
  });

  it("does not read the token's #10 (balance) as BelowHeld", () => {
    const log = `HostError: Error(Contract, #10)\n${raised(token, 10)}`;
    assert.equal(decodeArrhaError(log, ctx).kind, "unknown");
  });

  it("does not attribute a bare code with no diagnostic event", () => {
    assert.equal(decodeArrhaError("HostError: Error(Contract, #16)", ctx).kind, "unknown");
  });

  it("does not attribute codes when no contract is named", () => {
    assert.equal(decodeArrhaError(raised(policy, 16)).kind, "unknown");
  });

  it("finds account codes the account raised", () => {
    assert.deepEqual(decodeArrhaError(raised(account, 3016), ctx), {
      kind: "account",
      code: 3016,
      name: "UnauthorizedSigner",
    });
    assert.equal(decodeArrhaError(raised(policy, 3016), ctx).kind, "unknown");
  });

  it("skips codes it cannot attribute and takes the next one", () => {
    assert.deepEqual(
      decodeArrhaError(raised(token, 8) + raised(policy, 99) + raised(policy, 8), ctx),
      {
        kind: "arrha",
        code: 8,
        name: "OverCapture",
      },
    );
  });

  it("reports an opaque auth rejection", () => {
    assert.deepEqual(decodeArrhaError(new Error("HostError: Error(Auth, InvalidAction)"), ctx), {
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
