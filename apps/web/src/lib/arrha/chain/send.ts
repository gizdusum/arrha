/**
 * Sending signed calls through the relay with the same-ledger rule of `@arrha/sdk`
 * (`withNextLedgerRetry`): one attempt is one freshly built and signed call; after a
 * rejection the Arrha policy raised (`InsufficientFunds`, `BelowHeld`; for payer calls also the
 * opaque auth rejection), it waits for a later ledger and builds and signs again, once. Any
 * other failure is thrown as is.
 *
 * The relay keeps its simulation detail server-side. When it refuses a call in simulation,
 * this module simulates the same signed call itself (enforcing mode), so the error carries
 * the diagnostic events that say which contract refused and why (`decodeArrhaError`).
 *
 * The retry unit is a transaction envelope (the SDK checks it has exactly one invocation and
 * changed between attempts). The envelope is only a carrier: its source is the all-zero read
 * key, it is never signed or sent, and the relay builds its own transaction from the host
 * function and auth entries inside.
 */
import { type ChainReader as SdkReader, withNextLedgerRetry } from "@arrha/sdk";
import { Account, Operation, TransactionBuilder, xdr } from "@stellar/stellar-sdk";
import { LOST_ANSWER } from "../sent.ts";
import { HoldError, type SignedCall } from "../types.ts";
import { ChainError } from "./errors.ts";
import { READ_SOURCE } from "./reader.ts";
import { RelayRefusal, type RelayResult } from "./relay-client.ts";

/** Who signs the call: passkey payer calls may be refused only opaquely inside `__check_auth`. */
export type Signer = "payer" | "merchant";

/** What the backend uses to send a call; tests fake it. */
export interface CallSender {
  send(sign: () => Promise<SignedCall>, signer: Signer): Promise<RelayResult>;
}

export function toEnvelope(call: SignedCall, networkPassphrase: string): string {
  return new TransactionBuilder(new Account(READ_SOURCE, "0"), {
    fee: "100",
    networkPassphrase,
  })
    .addOperation(
      Operation.invokeHostFunction({
        func: xdr.HostFunction.fromXdr(call.func, "base64"),
        auth: call.auth.map((a) => xdr.SorobanAuthorizationEntry.fromXdr(a, "base64")),
      }),
    )
    .setTimeout(0)
    .build()
    .toEnvelope()
    .toXdr("base64");
}

export function fromEnvelope(envelope: string): SignedCall {
  const env = xdr.TransactionEnvelope.fromXdr(envelope, "base64");
  const op = env.type === "envelopeTypeTx" ? env.v1.tx.operations[0] : undefined;
  if (op?.body.type !== "invokeHostFunction") {
    throw new ChainError("UNEXPECTED_SHAPE", "Not a one-call transaction envelope");
  }
  const ihf = op.body.invokeHostFunctionOp;
  return {
    func: ihf.hostFunction.toXdr("base64"),
    auth: ihf.auth.map((a) => a.toXdr("base64")),
  };
}

/**
 * Relay outcomes that do not say whether the call was sent: the line or the answer broke on the
 * way here, or between the relay and the network after it signed (packages/relay sponsor.ts).
 */
const NO_ANSWER = new Set(["NETWORK", "BAD_RESPONSE", "NETWORK_UNAVAILABLE", "INTERNAL"]);

export interface RelaySenderDeps {
  /** Ledger reads for the retry's wait (`@arrha/sdk` reader). */
  ledgers: SdkReader;
  relay: { submit(func: string, auth: string[]): Promise<RelayResult> };
  /** Enforcing simulation of a signed call; throws `ChainCallError` with events on failure. */
  simulate(func: string, auth: readonly string[]): Promise<unknown>;
  policy: string;
  networkPassphrase: string;
}

export class RelaySender implements CallSender {
  private readonly d: RelaySenderDeps;

  constructor(d: RelaySenderDeps) {
    this.d = d;
  }

  send(sign: () => Promise<SignedCall>, signer: Signer): Promise<RelayResult> {
    return withNextLedgerRetry(
      this.d.ledgers,
      {
        build: async () => toEnvelope(await sign(), this.d.networkPassphrase),
        submit: (envelope) => this.submit(fromEnvelope(envelope)),
      },
      { policy: this.d.policy, retryOpaqueAuth: signer === "payer" },
    );
  }

  private async submit(call: SignedCall): Promise<RelayResult> {
    try {
      return await this.d.relay.submit(call.func, call.auth);
    } catch (e) {
      // The signed call left this device and no answer says what became of it.
      if (e instanceof RelayRefusal && NO_ANSWER.has(e.reason))
        throw new HoldError("PENDING", LOST_ANSWER);
      if (!(e instanceof RelayRefusal) || e.reason !== "SIMULATION_ERROR") throw e;
      // Our own simulation of the same call says which contract refused it, and why. If it
      // passes now, the relay's refusal stands.
      await this.d.simulate(call.func, call.auth);
      throw e;
    }
  }
}
