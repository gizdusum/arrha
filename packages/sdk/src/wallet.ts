/**
 * Wallet creation through `arrha-factory`: the only way to make a wallet that merchants
 * trust (`verifyHold` checks `factory.is_arrha_account`). The factory fixes the account
 * wasm, the policy and the guarded token; the caller chooses only a salt and the signers.
 */
import { Address, Networks, StrKey, hash, xdr } from "@stellar/stellar-sdk";
import { z } from "zod";
import type { Invocation } from "./builders.ts";
import { TESTNET_FACTORY_ID } from "./constants.ts";
import { ArrhaSdkError } from "./errors.ts";
import type { ChainReader } from "./reader.ts";
import { addr, toB64, variant } from "./scval.ts";
import { AddressSchema, ContractSchema, HashHexSchema, decodeReturn } from "./schemas.ts";

const HexBytesSchema = z
  .string()
  .regex(/^([0-9a-f]{2})+$/, { error: "expected lowercase hex bytes" });

/** One signer of the wallet's rule 0. */
export const WalletSignerSchema = z.discriminatedUnion("kind", [
  /** A `G…` or `C…` address that authorizes for the wallet (tests, servers). */
  z.object({ kind: z.literal("delegated"), address: AddressSchema }),
  /**
   * A passkey: the WebAuthn verifier contract and the key data the kit stores for it,
   * as lowercase hex, verbatim.
   */
  z.object({ kind: z.literal("external"), verifier: ContractSchema, keyData: HexBytesSchema }),
]);

/** One signer of the wallet's rule 0. */
export type WalletSigner = z.infer<typeof WalletSignerSchema>;

/** Parameters of {@link buildWalletDeploy}, {@link buildWalletAddress} and {@link walletStatus}. */
export const WalletParamsSchema = z.object({
  /** The factory; from your own configuration. Default {@link TESTNET_FACTORY_ID}. */
  factory: ContractSchema.default(TESTNET_FACTORY_ID),
  /** 32 bytes, lowercase hex. The address depends on it and on the signers. */
  salt: HashHexSchema,
  /** Signers of rule 0; at least one. */
  signers: z.array(WalletSignerSchema).min(1),
  /**
   * The factory's network, for {@link walletAddress}. Default `Networks.TESTNET`. A wrong
   * value only makes {@link walletStatus} refuse the factory's answer.
   */
  networkPassphrase: z.string().min(1).default(Networks.TESTNET),
});

/** Parameters of {@link buildWalletDeploy}, {@link buildWalletAddress} and {@link walletStatus}. */
export type WalletParams = z.input<typeof WalletParamsSchema>;

function parseWallet(params: unknown): z.output<typeof WalletParamsSchema> {
  const r = WalletParamsSchema.safeParse(params);
  if (!r.success)
    throw new ArrhaSdkError("INVALID_PARAMS", r.error.issues.map((i) => i.message).join("; "));
  return r.data;
}

function signerVal(s: WalletSigner): xdr.ScVal {
  return s.kind === "delegated"
    ? variant("Delegated", addr(s.address))
    : variant("External", addr(s.verifier), xdr.ScVal.scvBytes(Buffer.from(s.keyData, "hex")));
}

function factoryCall(p: z.output<typeof WalletParamsSchema>, fn: string): Invocation {
  const args = [
    xdr.ScVal.scvBytes(Buffer.from(p.salt, "hex")),
    xdr.ScVal.scvVec(p.signers.map(signerVal)),
  ];
  const hostFunction = xdr.HostFunction.hostFunctionTypeInvokeContract(
    new xdr.InvokeContractArgs({
      contractAddress: Address.fromString(p.factory).toScAddress(),
      functionName: fn,
      args,
    }),
  );
  return {
    contractId: p.factory,
    functionName: fn,
    args: args.map(toB64),
    hostFunction: hostFunction.toXdr("base64"),
  };
}

/**
 * `factory.deploy(salt, signers)`: deploys the wallet with the guard as its only
 * constructor policy and records it. Needs no auth entries; any fee payer can submit it.
 * If it fails, call {@link walletStatus}: the wallet may already exist (someone submitted
 * the same salt and signers first), which is as good as deploying it.
 *
 * @example
 * ```ts
 * const call = buildWalletDeploy({ factory, salt, signers: [{ kind: "external", verifier, keyData }] });
 * ```
 */
export function buildWalletDeploy(params: WalletParams): Invocation {
  return factoryCall(parseWallet(params), "deploy");
}

/**
 * `factory.account_address(salt, signers)` (read-only): the address `deploy` uses.
 *
 * @example
 * ```ts
 * const call = buildWalletAddress({ salt, signers });
 * ```
 */
export function buildWalletAddress(params: WalletParams): Invocation {
  return factoryCall(parseWallet(params), "account_address");
}

/**
 * The wallet address `factory.deploy(salt, signers)` gives, computed here without asking the
 * network: the factory deploys with salt `sha256(xdr(salt) || xdr(signers))`, so the address is
 * the contract id of (network, factory, that salt). Use it to check an RPC's answer.
 *
 * @example
 * ```ts
 * const address = walletAddress({ factory, salt, signers, networkPassphrase: Networks.TESTNET });
 * ```
 */
export function walletAddress(params: WalletParams): string {
  const p = parseWallet(params);
  const derived = hash(
    Buffer.concat([
      xdr.ScVal.scvBytes(Buffer.from(p.salt, "hex")).toXdr(),
      xdr.ScVal.scvVec(p.signers.map(signerVal)).toXdr(),
    ]),
  );
  const preimage = xdr.HashIdPreimage.envelopeTypeContractId(
    new xdr.HashIdPreimageContractId({
      networkId: hash(Buffer.from(p.networkPassphrase)),
      contractIdPreimage: xdr.ContractIdPreimage.contractIdPreimageFromAddress(
        new xdr.ContractIdPreimageFromAddress({
          address: Address.fromString(p.factory).toScAddress(),
          salt: derived,
        }),
      ),
    }),
  );
  return StrKey.encodeContract(hash(preimage.toXdr()));
}

/** What {@link walletStatus} found. */
export interface WalletStatus {
  /** The wallet's address for these salt and signers. */
  readonly address: string;
  /** Whether this factory has deployed it (it exists, with these signers and the guard). */
  readonly deployed: boolean;
}

/**
 * The wallet address for `salt` and `signers`, and whether the factory has deployed it.
 * The address binds the signers, so a wallet found here has exactly these signers and
 * the guard, whoever paid for it: treat `deployed: true` after a failed `deploy` (for
 * example a salt front-run) as success. Throws on read failures.
 *
 * @example
 * ```ts
 * const { address, deployed } = await walletStatus(reader, { salt, signers });
 * if (!deployed) await submit(buildWalletDeploy({ salt, signers }));
 * ```
 */
export async function walletStatus(
  reader: ChainReader,
  params: WalletParams,
): Promise<WalletStatus> {
  const p = parseWallet(params);
  const where = factoryCall(p, "account_address");
  const res = await reader.call(p.factory, "account_address", [...where.args]);
  const address = decodeReturn(ContractSchema, res.value);
  if (address === null) throw new ArrhaSdkError("INVALID_XDR", "account_address: not a contract");
  // The address is where the payer's money goes: never take it from the RPC alone.
  if (address.value !== walletAddress(p))
    throw new ArrhaSdkError(
      "ADDRESS_MISMATCH",
      "account_address: the RPC's answer is not the address these salt and signers give",
    );
  const known = await reader.call(p.factory, "is_arrha_account", [toB64(addr(address.value))]);
  const deployed = decodeReturn(z.boolean(), known.value);
  if (deployed === null) throw new ArrhaSdkError("INVALID_XDR", "is_arrha_account: not a bool");
  return { address: address.value, deployed: deployed.value };
}
