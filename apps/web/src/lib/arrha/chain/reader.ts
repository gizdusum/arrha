/**
 * Read-only chain access for the smart-account backend: simulated contract reads, ledger
 * entries and policy events. Nothing here signs or submits. Every contract return value is
 * parsed with Zod before use.
 */
import {
  Account,
  Address,
  Networks,
  Operation,
  StrKey,
  TransactionBuilder,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import { ChainCallError } from "@arrha/sdk";
import { z } from "zod";
import { ChainError } from "./errors.ts";
import type { LedgerClock } from "./ledger-time.ts";
import { fill, msg } from "../../i18n/translate.ts";

/**
 * Source account for simulations. Simulation does not load it, so any valid address works;
 * this one is all zeros and can never sign. Using it (not the signer) as the source makes
 * simulation return address credentials, which the relay requires: the sponsor, not the
 * signer, is the real source.
 */
export const READ_SOURCE = StrKey.encodeEd25519PublicKey(new Uint8Array(32));

export interface ChainConfig {
  rpcUrl: string;
  networkPassphrase: string;
  policyId: string;
  token: string;
}

const strkey = z.string().regex(/^[GC][A-Z2-7]{55}$/);
const i128 = z.bigint();

/** A hold as stored by the policy (`Hold` in contracts/arrha-policy/src/storage.rs). */
export const ChainHoldSchema = z.object({
  rule_id: z.number().int().nonnegative(),
  token: strkey,
  merchant: strkey,
  authorized: i128,
  captured: i128,
  valid_until: z.number().int().nonnegative(),
  released: z.boolean(),
});
export type ChainHold = z.infer<typeof ChainHoldSchema>;

export type ChainHoldStatus = "active" | "captured" | "released" | "expired";

/** Same rule as `Hold::status` in the contract, at `ledger`. */
export function chainHoldStatus(h: ChainHold, ledger: number): ChainHoldStatus {
  if (h.released) return "released";
  if (h.captured >= h.authorized) return "captured";
  if (h.valid_until < ledger) return "expired";
  return "active";
}

/** The parts of an account context rule the merchant check needs. */
export const ContextRuleSchema = z.object({
  id: z.number().int().nonnegative(),
  name: z.string(),
  context_type: z.union([
    z.tuple([z.literal("Default")]),
    z.tuple([z.literal("CallContract"), strkey]),
    z.tuple([z.string()]).rest(z.unknown()),
  ]),
  signers: z.array(z.tuple([z.string()]).rest(z.unknown())),
  policies: z.array(strkey),
  valid_until: z.number().int().nonnegative().nullable().optional(),
});
export type ContextRule = z.infer<typeof ContextRuleSchema>;

const HoldCreatedSchema = z.object({
  rule_id: z.number().int().nonnegative(),
  token: strkey,
  amount: i128,
  valid_until: z.number().int().nonnegative(),
});

/** A `hold_created` event: who opened which hold. */
export interface HoldCreatedEvent {
  account: string;
  merchant: string;
  ruleId: number;
  token: string;
  amount: bigint;
  validUntil: number;
  ledger: number;
}

const HoldCapturedSchema = z.object({ rule_id: z.number().int().nonnegative(), amount: i128 });
const HoldReleasedSchema = z.object({ rule_id: z.number().int().nonnegative(), released: i128 });

/** One step of a hold as the policy's events tell it: when it really happened, and its hash. */
export interface HoldStepEvent {
  kind: "approved" | "captured" | "released";
  account: string;
  ruleId: number;
  amount: bigint;
  /** ISO time the ledger closed. */
  at: string;
  txHash: string;
}

/**
 * One RPC request gives up after this. A browser would wait minutes on a server that took the
 * request and never answers, with the page still "loading".
 */
export const READ_TIMEOUT_MS = 20_000;

/** Ledgers sampled to measure the close pace (about 10 minutes). */
const CLOCK_SAMPLE = 120;

const sym = (s: string) => xdr.ScVal.scvSymbol(s);
/** Same value as `Networks.TESTNET`, kept as a plain string for comparison. */
const TESTNET_PASSPHRASE: string = Networks.TESTNET;

const addr = (a: string) => Address.fromString(a).toScVal();

export class ChainReader {
  readonly cfg: ChainConfig;
  readonly server: rpc.Server;

  constructor(cfg: ChainConfig, server?: rpc.Server) {
    if (cfg.networkPassphrase !== TESTNET_PASSPHRASE) {
      throw new ChainError("NOT_TESTNET", msg("Arrha runs on Stellar testnet only"));
    }
    this.cfg = cfg;
    this.server = server ?? new rpc.Server(cfg.rpcUrl, { timeout: READ_TIMEOUT_MS });
  }

  async latestLedger(): Promise<number> {
    return (await this.server.getLatestLedger()).sequence;
  }

  /**
   * The latest ledger and the average close time of the last {@link CLOCK_SAMPLE} ledgers.
   * Falls back to the nominal pace (the planner never goes below it anyway) if the sample
   * cannot be read.
   */
  async ledgerClock(): Promise<LedgerClock> {
    const latest = await this.latestLedger();
    try {
      const r = await this.server.getLedgers({
        startLedger: latest - CLOCK_SAMPLE,
        pagination: { limit: 1 },
      });
      const first = r.ledgers[0];
      const span = r.latestLedger - (first?.sequence ?? r.latestLedger);
      const seconds = r.latestLedgerCloseTime - Number(first?.ledgerCloseTime);
      if (first && span > 0 && seconds > 0) {
        return { latest: r.latestLedger, secondsPerLedger: seconds / span };
      }
    } catch {
      // Below: nominal pace.
    }
    return { latest, secondsPerLedger: 5 };
  }

  /**
   * Waits until a sent transaction is confirmed. Throws `TX_FAILED` if it failed on chain and
   * `NOT_CONFIRMED` if it is still unknown after `timeoutMs` (it may still land).
   */
  async confirmTransaction(hash: string, timeoutMs = 60_000, pollMs = 2_000): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      let status: string;
      try {
        status = (await this.server.getTransaction(hash)).status;
      } catch {
        status = "NOT_FOUND";
      }
      if (status === "SUCCESS") return;
      if (status === "FAILED") {
        throw new ChainError(
          "TX_FAILED",
          fill(msg("Transaction {hash} failed on the network"), { hash }),
        );
      }
      if (Date.now() >= deadline) {
        throw new ChainError(
          "NOT_CONFIRMED",
          fill(
            msg(
              "Transaction {hash} was sent but is not confirmed yet. Refresh in a minute before trying again.",
            ),
            { hash },
          ),
        );
      }
      await new Promise((r) => setTimeout(r, pollMs));
    }
  }

  /**
   * Simulates one host function (base64) with `auth` entries (base64): recording mode with no
   * entries, enforcing mode with signed ones. Returns the auth entries simulation asks for. A
   * failure throws `@arrha/sdk` `ChainCallError` with the diagnostic events, so
   * `decodeArrhaError` can tell which contract raised what.
   */
  async simulate(func: string, auth: readonly string[] = []): Promise<{ auth: string[] }> {
    const tx = new TransactionBuilder(new Account(READ_SOURCE, "0"), {
      fee: "100",
      networkPassphrase: this.cfg.networkPassphrase,
    })
      .addOperation(
        Operation.invokeHostFunction({
          func: xdr.HostFunction.fromXdr(func, "base64"),
          auth: auth.map((a) => xdr.SorobanAuthorizationEntry.fromXdr(a, "base64")),
        }),
      )
      .setTimeout(30)
      .build();
    const sim = await this.server.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(sim)) {
      throw new ChainCallError(
        sim.error,
        sim.events.map((e) => e.toXdr("base64")),
      );
    }
    return { auth: (sim.result?.auth ?? []).map((a) => a.toXdr("base64")) };
  }

  /** Simulates a read-only call and returns its native result. Throws on a contract error. */
  async read(contract: string, fn: string, args: xdr.ScVal[]): Promise<unknown> {
    const tx = new TransactionBuilder(new Account(READ_SOURCE, "0"), {
      fee: "100",
      networkPassphrase: this.cfg.networkPassphrase,
    })
      .addOperation(Operation.invokeContractFunction({ contract, function: fn, args }))
      .setTimeout(30)
      .build();
    const sim = await this.server.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(sim)) {
      throw new ChainError("READ_FAILED", `${fn} failed: ${sim.error.split("\n")[0] ?? sim.error}`);
    }
    const retval = sim.result?.retval;
    if (!retval) throw new ChainError("READ_FAILED", fill(msg("{fn} returned nothing"), { fn }));
    return scValToNative(retval);
  }

  async balance(account: string): Promise<bigint> {
    return i128.parse(await this.read(this.cfg.token, "balance", [addr(account)]));
  }

  async heldTotal(account: string): Promise<bigint> {
    return i128.parse(await this.read(this.cfg.policyId, "held_total", [addr(account)]));
  }

  async getHolds(account: string): Promise<ChainHold[]> {
    return z
      .array(ChainHoldSchema)
      .parse(await this.read(this.cfg.policyId, "get_holds", [addr(account)]));
  }

  async getHold(account: string, ruleId: number): Promise<ChainHold | null> {
    const v = await this.read(this.cfg.policyId, "get_hold", [
      addr(account),
      xdr.ScVal.scvU32(ruleId),
    ]);
    return ChainHoldSchema.nullable().parse(v ?? null);
  }

  async contextRule(account: string, ruleId: number): Promise<ContextRule> {
    return ContextRuleSchema.parse(
      await this.read(account, "get_context_rule", [xdr.ScVal.scvU32(ruleId)]),
    );
  }

  /**
   * `hold_created` events from `startLedger` up to now, for one merchant or one account, and
   * every step (approval, charge, release) of its holds in the same read.
   * RPC keeps about 7 days of events, so the start is clamped into that window. Pages through
   * until it reaches the latest ledger; `latestLedger` is how far the read really got.
   */
  async holdCreatedEvents(
    filter: { merchant: string } | { account: string },
    startLedger: number,
  ): Promise<{ events: HoldCreatedEvent[]; steps: HoldStepEvent[]; latestLedger: number }> {
    const filters = [this.holdFilter(filter)];
    const events: HoldCreatedEvent[] = [];
    const steps: HoldStepEvent[] = [];
    const start = await this.eventStart(startLedger);
    let page = await this.server.getEvents({ startLedger: start, filters, limit: 100 });
    // An empty page does not mean the end: RPC scans a bounded ledger range per request.
    // Follow the cursor until it reaches the latest ledger.
    for (let i = 0; i < 50; i++) {
      for (const e of page.events) {
        const step = parseHoldStep(e);
        steps.push(step);
        if (step.kind === "approved") events.push(parseHoldCreated(e));
      }
      if (cursorLedger(page.cursor) >= page.latestLedger) break;
      page = await this.server.getEvents({ cursor: page.cursor, filters, limit: 100 });
    }
    return { events, steps, latestLedger: reachedLedger(page) };
  }

  /** The policy's three hold events, for one merchant or one account. */
  private holdFilter(of: { merchant: string } | { account: string }): rpc.Api.EventFilter {
    const who = [
      "account" in of ? addr(of.account).toXdr("base64") : "*",
      "merchant" in of ? addr(of.merchant).toXdr("base64") : "*",
    ];
    return {
      type: "contract",
      contractIds: [this.cfg.policyId],
      topics: Object.keys(STEP_OF).map((name) => [
        sym("arrha").toXdr("base64"),
        sym(name).toXdr("base64"),
        ...who,
      ]),
    };
  }

  /**
   * `startLedger` moved into the ledgers the RPC still has: it refuses any other start. The
   * upper bound covers a node a few ledgers behind the one that served the last read.
   */
  private async eventStart(startLedger: number): Promise<number> {
    const { oldestLedger, latestLedger } = await this.server.getHealth();
    return Math.min(Math.max(startLedger, oldestLedger + 1), latestLedger);
  }

  /**
   * Token `transfer` events from `account` since `startLedger` (clamped into the RPC's event
   * window), and the transactions that also emitted `hold_captured` for it. A transfer in one of
   * those transactions is a merchant capture, not a send by the payer. `steps` are the account's
   * hold steps, from the same read.
   */
  async outgoingTransfers(
    account: string,
    startLedger: number,
  ): Promise<{
    transfers: OutgoingTransferEvent[];
    captureTxs: string[];
    steps: HoldStepEvent[];
    latestLedger: number;
  }> {
    const who = addr(account).toXdr("base64");
    const transfer = sym("transfer").toXdr("base64");
    const filters: rpc.Api.EventFilter[] = [
      // Stellar Asset Contract: transfer, from, to, asset.
      { type: "contract", contractIds: [this.cfg.token], topics: [[transfer, who, "*", "*"]] },
      this.holdFilter({ account }),
    ];
    const start = await this.eventStart(startLedger);
    const transfers: OutgoingTransferEvent[] = [];
    const captureTxs: string[] = [];
    const steps: HoldStepEvent[] = [];
    let page = await this.server.getEvents({ startLedger: start, filters, limit: 100 });
    for (let i = 0; i < 200; i++) {
      for (const e of page.events) {
        if (e.contractId?.contractId() === this.cfg.policyId) {
          const step = parseHoldStep(e);
          steps.push(step);
          if (step.kind === "captured") captureTxs.push(e.txHash);
        } else transfers.push(parseTransfer(e));
      }
      if (cursorLedger(page.cursor) >= page.latestLedger) break;
      page = await this.server.getEvents({ cursor: page.cursor, filters, limit: 100 });
    }
    return { transfers, captureTxs, steps, latestLedger: reachedLedger(page) };
  }
}

/** The policy's hold events and the step each one is. */
const STEP_OF: Record<string, HoldStepEvent["kind"]> = {
  hold_created: "approved",
  hold_captured: "captured",
  hold_released: "released",
};

function parseHoldStep(e: rpc.Api.EventResponse): HoldStepEvent {
  const [, name, account] = e.topic.map((t) => scValToNative(t) as unknown);
  const kind = STEP_OF[z.string().parse(name)];
  if (!kind) throw new ChainError("READ_FAILED", "Unexpected hold event");
  const value: unknown = scValToNative(e.value);
  const body =
    kind === "released"
      ? HoldReleasedSchema.transform((v) => ({ rule_id: v.rule_id, amount: v.released })).parse(
          value,
        )
      : HoldCapturedSchema.parse(value);
  return {
    kind,
    account: strkey.parse(account),
    ruleId: body.rule_id,
    amount: body.amount,
    at: new Date(e.ledgerClosedAt).toISOString(),
    txHash: e.txHash,
  };
}

const TransferValueSchema = z.union([i128, z.object({ amount: i128 })]);

function parseTransfer(e: rpc.Api.EventResponse): OutgoingTransferEvent {
  const to = strkey.parse(scValToNative(e.topic[2] ?? xdr.ScVal.scvVoid()));
  const v = TransferValueSchema.parse(scValToNative(e.value));
  return {
    to,
    amount: typeof v === "bigint" ? v : v.amount,
    at: new Date(e.ledgerClosedAt).toISOString(),
    txHash: e.txHash,
    ledger: e.ledger,
  };
}

/** A token `transfer` from an account, before captures are told apart. */
export interface OutgoingTransferEvent {
  to: string;
  amount: bigint;
  at: string;
  txHash: string;
  ledger: number;
}

/** The ledger an RPC event cursor points at (its TOID's upper 32 bits). */
export function cursorLedger(cursor: string): number {
  const toid = /^(\d+)-\d+$/.exec(cursor)?.[1];
  return toid === undefined ? Number.MAX_SAFE_INTEGER : Number(BigInt(toid) >> 32n);
}

/** How far a paged read got: the latest ledger, or its cursor when it stopped at the page cap. */
function reachedLedger(page: { cursor: string; latestLedger: number }): number {
  return Math.min(cursorLedger(page.cursor), page.latestLedger);
}

function parseHoldCreated(e: rpc.Api.EventResponse): HoldCreatedEvent {
  const [, , account, merchant] = e.topic.map((t) => scValToNative(t) as unknown);
  const body = HoldCreatedSchema.parse(scValToNative(e.value));
  return {
    account: strkey.parse(account),
    merchant: strkey.parse(merchant),
    ruleId: body.rule_id,
    token: body.token,
    amount: body.amount,
    validUntil: body.valid_until,
    ledger: e.ledger,
  };
}
