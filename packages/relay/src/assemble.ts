/**
 * From a simulated call to the transaction the sponsor signs. The envelope's fee is a uint32
 * (about 429 XLM). When testnet's contract state passes its target size, rent alone can cost
 * more (22 Dec 2026), so a dearer call goes out in a fee bump, whose fee is an int64. The inner
 * envelope then offers only the inclusion fee, and the bump carries the whole cost.
 */
import {
  FeeBumpTransaction,
  TransactionBuilder,
  rpc,
  type Keypair,
  type Transaction,
} from "@stellar/stellar-sdk";

/** The most stroops one plain transaction envelope can offer. */
export const MAX_ENVELOPE_FEE_STROOPS = 4_294_967_295n;
/** Inclusion bid per operation, in stroops. A fee bump counts as one operation more. */
const INCLUSION_FEE = 100n;
/** Byte offset of the fee in a v1 envelope: envelope type, source key type, 32-byte key. */
const FEE_AT = 40;
/** The resource fee (int64) ends the transaction, before the empty signature list (uint32). */
const RESOURCE_FEE_FROM_END = 12;

export interface Assembled {
  /** The call as simulated, not yet signed. */
  readonly tx: Transaction;
  /** Everything the sponsor offers for it, in stroops. */
  readonly fee: string;
  readonly bumped: boolean;
}

/**
 * The simulated transaction with its resources and fee. `tx` is built with a 100-stroop fee.
 *
 * @example
 * ```ts
 * const a = assembleCall(tx, sim, Networks.TESTNET);
 * if (BigInt(a.fee) > ceiling) return deny("FEE_OVER_CEILING");
 * await network.send(signAssembled(a, sponsor, Networks.TESTNET));
 * ```
 */
export function assembleCall(
  tx: Transaction,
  sim: rpc.Api.SimulateTransactionSuccessResponse,
  networkPassphrase: string,
): Assembled {
  const resource = BigInt(sim.minResourceFee);
  if (resource + INCLUSION_FEE <= MAX_ENVELOPE_FEE_STROOPS) {
    const plain = rpc.assembleTransaction(tx, sim).build();
    return { tx: plain, fee: plain.fee, bumped: false };
  }
  // The SDK refuses to build an envelope whose fee does not fit, so it is built with a resource
  // fee of 1 and the two fee fields are then written in place.
  sim.transactionData.setResourceFee(1);
  const small = rpc.assembleTransaction(tx, { ...sim, minResourceFee: "1" }).build();
  const raw = Buffer.from(small.toXDR(), "base64");
  if (raw.readUInt32BE(FEE_AT) !== Number(small.fee)) throw new Error("fee field not found");
  if (raw.readBigInt64BE(raw.length - RESOURCE_FEE_FROM_END) !== 1n)
    throw new Error("resource fee field not found");
  raw.writeUInt32BE(Number(INCLUSION_FEE), FEE_AT);
  raw.writeBigInt64BE(resource, raw.length - RESOURCE_FEE_FROM_END);
  const inner = TransactionBuilder.fromXDR(raw.toString("base64"), networkPassphrase);
  if (inner instanceof FeeBumpTransaction) throw new Error("not a plain transaction");
  return { tx: inner, fee: (resource + 2n * INCLUSION_FEE).toString(), bumped: true };
}

/** Sign for sending: the transaction itself, or its fee bump, both by the sponsor. */
export function signAssembled(
  a: Assembled,
  sponsor: Keypair,
  networkPassphrase: string,
): Transaction | FeeBumpTransaction {
  a.tx.sign(sponsor);
  if (!a.bumped) return a.tx;
  const bump = TransactionBuilder.buildFeeBumpTransaction(
    sponsor,
    INCLUSION_FEE.toString(),
    a.tx,
    networkPassphrase,
  );
  // The ceiling and the budget were checked against `a.fee`: never offer anything else.
  if (bump.fee !== a.fee) throw new Error("fee bump offers a different fee");
  bump.sign(sponsor);
  return bump;
}
