/**
 * The few network operations the relay and faucet need, behind an interface so
 * the core can be unit tested with a fake.
 */
import {
  Account,
  Address,
  Asset,
  Horizon,
  Operation,
  TransactionBuilder,
  rpc,
  xdr,
  type FeeBumpTransaction,
  type Transaction,
} from "@stellar/stellar-sdk";
import { hex } from "./xdr.ts";

export interface SendResult {
  hash: string;
  status: "PENDING" | "DUPLICATE" | "TRY_AGAIN_LATER" | "ERROR";
  error?: string;
}

export interface PollResult {
  status: "SUCCESS" | "FAILED" | "NOT_FOUND";
  ledger?: number;
}

export interface StellarNetwork {
  latestLedger(): Promise<number>;
  getAccount(address: string): Promise<Account>;
  /**
   * Simulate. "enforce" (default) requires the attached auth entries to be valid
   * as they are (relay); "record" lets the sponsor's own source-account auth be
   * recorded (faucet transfer from the sponsor).
   */
  simulate(tx: Transaction, mode?: "enforce" | "record"): Promise<rpc.Api.SimulateTransactionResponse>;
  send(tx: Transaction | FeeBumpTransaction): Promise<SendResult>;
  poll(hash: string): Promise<PollResult>;
  /** Hex wasm hash of a deployed contract, or null if it is not a wasm contract / not found. */
  contractWasmHash(contract: string): Promise<string | null>;
  /** Read-only contract call (simulation). Throws if the call fails. */
  read(source: string, contract: string, fn: string, args: xdr.ScVal[]): Promise<xdr.ScVal>;
  /** Classic balance of an asset (string, 7 decimals) or null if no trustline. */
  classicBalance(account: string, asset: Asset): Promise<string | null>;
}

export class RpcNetwork implements StellarNetwork {
  readonly server: rpc.Server;
  readonly horizon: Horizon.Server;
  private readonly passphrase: string;

  constructor(rpcUrl: string, horizonUrl: string, passphrase: string) {
    this.server = new rpc.Server(rpcUrl);
    this.horizon = new Horizon.Server(horizonUrl);
    this.passphrase = passphrase;
  }

  async latestLedger() {
    return (await this.server.getLatestLedger()).sequence;
  }

  getAccount(address: string) {
    return this.server.getAccount(address);
  }

  simulate(tx: Transaction, mode: "enforce" | "record" = "enforce") {
    return this.server.simulateTransaction(tx, undefined, mode);
  }

  async send(tx: Transaction | FeeBumpTransaction): Promise<SendResult> {
    const r = await this.server.sendTransaction(tx);
    return {
      hash: r.hash,
      status: r.status,
      ...(r.status === "ERROR" && r.errorResult ? { error: r.errorResult.result.type } : {}),
    };
  }

  async poll(hash: string): Promise<PollResult> {
    const r = await this.server.pollTransaction(hash, { attempts: 30, sleepStrategy: () => 1000 });
    return { status: r.status, ...("ledger" in r && r.ledger ? { ledger: r.ledger } : {}) };
  }

  async contractWasmHash(contract: string): Promise<string | null> {
    const key = xdr.LedgerKey.contractData(
      new xdr.LedgerKeyContractData({
        contract: Address.fromString(contract).toScAddress(),
        key: xdr.ScVal.scvLedgerKeyContractInstance(),
        durability: xdr.ContractDataDurability.persistent,
      }),
    );
    const res = await this.server.getLedgerEntries(key);
    const entry = res.entries[0];
    if (!entry) return null;
    if (entry.val.type !== "contractData") return null;
    const val = entry.val.contractData.val;
    if (val.type !== "scvContractInstance") return null;
    const exe = val.instance.executable;
    return exe.type === "contractExecutableWasm" ? hex(exe.wasmHash) : null;
  }

  async read(source: string, contract: string, fn: string, args: xdr.ScVal[]): Promise<xdr.ScVal> {
    const acc = await this.getAccount(source);
    const tx = new TransactionBuilder(acc, { fee: "100", networkPassphrase: this.passphrase })
      .addOperation(Operation.invokeContractFunction({ contract, function: fn, args }))
      .setTimeout(30)
      .build();
    const sim = await this.server.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
    if (!sim.result) throw new Error("no simulation result");
    return sim.result.retval;
  }

  async classicBalance(account: string, asset: Asset): Promise<string | null> {
    const acc = await this.horizon.loadAccount(account);
    const b = acc.balances.find(
      (x) =>
        "asset_code" in x &&
        x.asset_code === asset.getCode() &&
        "asset_issuer" in x &&
        x.asset_issuer === asset.getIssuer(),
    );
    return b ? b.balance : null;
  }
}
