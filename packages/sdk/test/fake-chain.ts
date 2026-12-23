/**
 * A chain in memory for the merchant client, the feed and the offline examples: wallets with
 * one hold each, the policy's rules for capture and release, and the network's own rules that
 * the client relies on (a signed call lands at most once and not after its expiry ledger). It
 * checks real signatures. It is a stand-in, not the contracts: those are tested in Rust.
 */
import { Address, Keypair, Networks, hash, scValToNative, xdr } from "@stellar/stellar-sdk";
import { buildAuthorizationEntryPreimage } from "@stellar/stellar-sdk";
import { randomBytes } from "node:crypto";
import { addressCredentials, type MerchantSigner } from "../src/auth.ts";
import type { ArrhaChain, ChainEvent, EventPage, EventQuery } from "../src/chain.ts";
import { SubmissionRefusedError } from "../src/errors.ts";
import type { AtLedger } from "../src/reader.ts";
import { addr, delegated, fromB64, i128, struct, sym, toB64, u32, variant } from "../src/scval.ts";
import type { SignedCall, Submission, Submitter } from "../src/submitters.ts";
import { LATEST, contract, fakeReader, world, type HoldState, type World } from "./fixtures.ts";

/** A signer that keeps its key to itself, as a KMS would. */
export function signerOf(kp: Keypair): MerchantSigner {
  return { address: kp.publicKey(), sign: ({ payload }) => Promise.resolve(kp.sign(payload)) };
}

/** What a submission does. "lost": lands, but the answer never arrives. */
export type Delivery = "ok" | "pending" | "lost" | "dropped" | "delayed" | "refused";

export interface Approval {
  requestId: string;
  merchant: string;
  amount: bigint;
  ledgers?: number;
}

const cursorOf = (ledger: number, index: number): string =>
  `${(BigInt(ledger) << 32n) | BigInt(index)}-0`;

export class FakeChain implements ArrhaChain, Submitter {
  readonly policy = contract();
  readonly token = contract();
  readonly factory = contract();
  readonly wallets = new Map<string, World>();
  ledger = LATEST;
  oldestLedger = 1;
  passphrase: string = Networks.TESTNET;
  /** How the next submissions go; "ok" when it runs out. */
  readonly deliveries: Delivery[] = [];
  /** Every call a submission asked for, in order. */
  readonly submitted: SignedCall[] = [];
  /** Calls that moved something. */
  landed = 0;
  /** Most ledgers one event read scans. */
  scanLedgers = 10_000;
  /** Throw here to fail any chain access. */
  fault: (what: string) => void = () => undefined;
  private readonly log: ChainEvent[] = [];
  private readonly delayed: SignedCall[] = [];
  private readonly nonces = new Set<string>();

  /** The client's config for this chain. */
  readonly ids = { policy: this.policy, token: this.token, factory: this.factory };

  /** The payer approves: a new wallet with one hold, and its `hold_created` event. */
  approve(a: Approval): { account: string; ruleId: number } {
    this.ledger += 1;
    const w = world();
    const validUntil = this.ledger + (a.ledgers ?? 5_000);
    Object.assign(w, this.ids, { merchant: a.merchant, guardedToken: this.token });
    w.balance = a.amount + 5n;
    w.hold = {
      ruleId: 1,
      token: this.token,
      merchant: a.merchant,
      authorized: a.amount,
      captured: 0n,
      validUntil,
      released: false,
    };
    const guard = w.rules.get(0);
    if (guard) guard.policies = [this.policy];
    w.rules.set(1, {
      id: 1,
      name: `arrha ${a.requestId}`,
      type: variant("CallContract", addr(this.token)),
      signers: [delegated(a.merchant)],
      policies: [this.policy],
      validUntil,
    });
    this.wallets.set(w.account, w);
    this.emit("hold_created", w.account, a.merchant, {
      rule_id: u32(1),
      token: addr(this.token),
      amount: i128(a.amount),
      valid_until: u32(validUntil),
    });
    return { account: w.account, ruleId: 1 };
  }

  wallet(account: string): World {
    const w = this.wallets.get(account);
    if (!w) throw new Error("no such wallet");
    return w;
  }

  hold(account: string): HoldState {
    const { hold } = this.wallet(account);
    if (!hold) throw new Error("no hold");
    return hold;
  }

  /** The payer deletes the hold's rule and record. */
  remove(account: string): void {
    const w = this.wallet(account);
    w.hold = null;
    w.rules.delete(1);
  }

  /** Close `n` ledgers; delayed calls land in the first. */
  tick(n = 1): void {
    this.ledger += 1;
    for (const call of this.delayed.splice(0)) {
      try {
        this.apply(call);
      } catch {
        // It failed on chain, as a spent or expired signature does.
      }
    }
    this.ledger += n - 1;
  }

  emit(name: string, account: string, merchant: string, data: Record<string, xdr.ScVal>): void {
    const index = this.log.filter((e) => e.ledger === this.ledger).length + 1;
    this.log.push({
      id: cursorOf(this.ledger, index),
      ledger: this.ledger,
      txHash: randomBytes(32).toString("hex"),
      contractId: this.policy,
      topics: [sym("arrha"), sym(name), addr(account), addr(merchant)].map(toB64),
      value: toB64(struct(data)),
    });
  }

  // --- ArrhaChain ---

  networkPassphrase(): Promise<string> {
    return this.read("networkPassphrase", () => this.passphrase);
  }

  latestLedger(): Promise<number> {
    return this.read("latestLedger", () => this.ledger);
  }

  contractWasmHash(id: string): Promise<AtLedger<string | null>> {
    return this.on([...this.wallets.values()].find((w) => w.account === id)).contractWasmHash(id);
  }

  async call(id: string, fn: string, args: readonly string[]): Promise<AtLedger<string>> {
    await this.read(fn, () => null);
    const first = args[0] === undefined ? null : fromB64(args[0]);
    const named = first?.type === "scvAddress" ? Address.fromScVal(first).toString() : id;
    return this.on(this.wallets.get(id) ?? this.wallets.get(named)).call(id, fn, args);
  }

  authEntries(hostFunction: string): Promise<string[]> {
    return this.read("authEntries", () => {
      const { signer, invocation } = this.parse(hostFunction);
      const credentials = new xdr.SorobanAddressCredentials({
        address: Address.fromString(signer).toScAddress(),
        nonce: xdr.Int64.fromString(randomBytes(6).readUIntBE(0, 6).toString()),
        signatureExpirationLedger: 0,
        signature: xdr.ScVal.scvVoid(),
      });
      const entry = new xdr.SorobanAuthorizationEntry({
        credentials: xdr.SorobanCredentials.sorobanCredentialsAddressV2(credentials),
        rootInvocation: invocation,
      });
      return [entry.toXdr("base64")];
    });
  }

  eventWindow(): Promise<{ oldestLedger: number; latestLedger: number }> {
    return this.read("eventWindow", () => ({
      oldestLedger: this.oldestLedger,
      latestLedger: this.ledger,
    }));
  }

  events(q: EventQuery): Promise<EventPage> {
    return this.read("events", () => {
      const at = (c: string) => BigInt(c.slice(0, c.indexOf("-")));
      const after =
        "cursor" in q.from ? at(q.from.cursor) : (BigInt(q.from.startLedger) << 32n) - 1n;
      const startLedger = Number((after + 1n) >> 32n);
      const end = Math.min(this.ledger, startLedger + this.scanLedgers);
      const events = this.log
        .filter((e) => at(e.id) > after && e.ledger <= end)
        .filter((e) => q.topics.some((t) => t.every((x, i) => x === "*" || x === e.topics[i])))
        .slice(0, q.limit);
      const last = events.at(-1);
      const full = events.length === q.limit && last !== undefined;
      return {
        events,
        cursor: full ? last.id : cursorOf(end, 0xffff_ffff),
        latestLedger: this.ledger,
      };
    });
  }

  // --- Submitter ---

  async submit(call: SignedCall): Promise<Submission> {
    this.submitted.push(call);
    const how = this.deliveries.shift() ?? "ok";
    await Promise.resolve();
    const answer = { hash: randomBytes(32).toString("hex") };
    if (how === "refused") throw new SubmissionRefusedError("RATE_LIMITED", "too many requests");
    if (how === "delayed") this.delayed.push(call);
    if (how === "dropped" || how === "delayed") throw new Error("socket hang up");
    this.tick();
    this.apply(call);
    if (how === "lost") throw new Error("socket hang up");
    return { ...answer, status: how === "pending" ? "pending" : "confirmed" };
  }

  // --- the policy and the network ---

  private apply(call: SignedCall): void {
    const { account, merchant, amount, fn } = this.parse(call.func);
    const refuse = (why: string) => new SubmissionRefusedError(why, why);
    const hold = this.hold(account);
    const signers: string[] = [];
    const nonces: string[] = [];
    for (const b64 of call.auth) {
      const entry = xdr.SorobanAuthorizationEntry.fromXdr(b64, "base64");
      const creds = addressCredentials(entry.credentials);
      if (creds === null) throw refuse("NO_NONCE");
      const who = Address.fromScAddress(creds.address).toString();
      const nonce = `${who}:${creds.nonce.toString()}`;
      if (this.nonces.has(nonce)) throw refuse("NONCE_USED");
      if (creds.signatureExpirationLedger < this.ledger) throw refuse("SIGNATURE_EXPIRED");
      nonces.push(nonce);
      signers.push(who);
      if (who === account) continue; // vouched for by the merchant's __check_auth entry
      const until = creds.signatureExpirationLedger;
      const payload = hash(buildAuthorizationEntryPreimage(entry, until, Networks.TESTNET).toXdr());
      const [sig] = scValToNative(creds.signature) as { signature: Uint8Array }[];
      if (!sig || !Keypair.fromPublicKey(who).verify(payload, sig.signature))
        throw refuse("BAD_SIGNATURE");
    }
    if (!signers.includes(hold.merchant)) throw refuse("MerchantNotSigned");
    if (merchant !== hold.merchant) throw refuse("WrongCall");
    if (hold.released || hold.captured >= hold.authorized || hold.validUntil < this.ledger)
      throw refuse("HoldClosed");
    if (fn === "transfer") {
      if (!signers.includes(account)) throw refuse("UnvalidatedContext");
      if (amount > hold.authorized - hold.captured) throw refuse("OverCapture");
      hold.captured += amount;
      this.wallet(account).balance -= amount;
    } else hold.released = true;
    for (const n of nonces) this.nonces.add(n);
    this.landed += 1;
    const remaining = hold.authorized - hold.captured;
    if (fn === "transfer")
      this.emit("hold_captured", account, merchant, {
        rule_id: u32(1),
        amount: i128(amount),
        captured_total: i128(hold.captured),
        remaining: i128(remaining),
      });
    else
      this.emit("hold_released", account, merchant, { rule_id: u32(1), released: i128(remaining) });
  }

  private parse(func: string) {
    const f = xdr.HostFunction.fromXdr(func, "base64");
    if (f.type !== "hostFunctionTypeInvokeContract") throw new Error("not a contract call");
    const call = f.invokeContract;
    const args = call.args.map((a) => scValToNative(a) as unknown);
    const fn = call.functionName.toString();
    const account = String(args[0]);
    const merchant = fn === "transfer" ? String(args[1]) : this.hold(account).merchant;
    const root = xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(call);
    return {
      fn,
      account,
      merchant,
      amount: fn === "transfer" ? BigInt(String(args[2])) : 0n,
      signer: fn === "transfer" ? account : merchant,
      invocation: new xdr.SorobanAuthorizedInvocation({ function: root, subInvocations: [] }),
    };
  }

  private on(w: World = Object.assign(world(), this.ids)) {
    w.factoryConfig = { ...w.factoryConfig, policy: this.policy, token: this.token };
    w.latest = this.ledger;
    return fakeReader(w);
  }

  private async read<T>(what: string, value: () => T): Promise<T> {
    await Promise.resolve();
    this.fault(what);
    return value();
  }
}
