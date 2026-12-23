/**
 * The `/safety` page's live reads: each deployed Arrha contract's wasm hash on testnet,
 * compared with the hash this repository builds (docs/testnet.md). Read only.
 */
import { Address, xdr, type rpc } from "@stellar/stellar-sdk";
import { PROOF_CONTRACTS } from "../testnet-proof.ts";

/** docs/testnet.md: the release wasm each deployment was built from. */
export const EXPECTED_WASM: Readonly<Record<string, string>> = {
  "arrha-policy": "356f330280768deff5765fecad3775b27e6323b421d3b583e78e893c7770d48f",
  "arrha-factory": "1179ee0f17667be798cb00841c3a04a1e4ae9a647638edf5ac2370b5c7904ca8",
};

export interface ContractRead {
  name: string;
  role: string;
  id: string;
  expectedWasm: string;
  /** Null when the chain did not answer for this contract. */
  wasm: string | null;
  /** Ledger until which the contract instance stays live without a TTL bump. */
  liveUntil: number | null;
}

export type ContractsReport =
  | { ok: true; contracts: ContractRead[]; latestLedger: number; fetchedAt: string }
  | { ok: false; reason: string; fetchedAt: string };

export function instanceKey(id: string): xdr.LedgerKey {
  return xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: new Address(id).toScAddress(),
      key: xdr.ScVal.scvLedgerKeyContractInstance(),
      durability: xdr.ContractDataDurability.persistent,
    }),
  );
}

/** A hash as hex: the XDR library hands it over as bytes or as an opaque with `toBytes()`. */
export function hex(b: Uint8Array | { toBytes(): Uint8Array }): string {
  const bytes = b instanceof Uint8Array ? b : b.toBytes();
  return Array.from(bytes, (x) => x.toString(16).padStart(2, "0")).join("");
}

/** The wasm hash of a contract instance entry, or null for anything else (a built-in SAC). */
export function wasmOf(entry: rpc.Api.LedgerEntryResult): string | null {
  if (entry.val.type !== "contractData") return null;
  const val = entry.val.contractData.val;
  if (val.type !== "scvContractInstance") return null;
  const exe = val.instance.executable;
  return exe.type === "contractExecutableWasm" ? hex(exe.wasmHash) : null;
}

export async function readContracts(
  server: Pick<rpc.Server, "getLedgerEntries">,
): Promise<{ contracts: ContractRead[]; latestLedger: number }> {
  // One request per contract: each answer is matched to its contract without comparing keys.
  const answers = await Promise.all(
    PROOF_CONTRACTS.map((c) => server.getLedgerEntries(instanceKey(c.id))),
  );
  const contracts = PROOF_CONTRACTS.map((c, i) => {
    const entry = answers[i]?.entries[0];
    return {
      name: c.name,
      role: c.role,
      id: c.id,
      expectedWasm: EXPECTED_WASM[c.name] ?? "",
      wasm: entry ? wasmOf(entry) : null,
      liveUntil: entry?.liveUntilLedgerSeq ?? null,
    };
  });
  return { contracts, latestLedger: Math.max(...answers.map((a) => a.latestLedger)) };
}
