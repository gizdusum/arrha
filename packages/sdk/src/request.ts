/**
 * Hold requests as the Arrha wallet reads them from a link (`/wallet?req=...`). A request is
 * only an ask: nothing moves until the payer signs. `test/request.test.ts` decodes what is
 * encoded here with the wallet's own code, so the two cannot drift apart.
 */
import { z } from "zod";
import { AddressSchema, ContractSchema } from "./schemas.ts";

/** What the link carries. `reference` and `merchantName` are shown to the payer. */
export interface WalletRequest {
  /** Random id. The wallet names the hold's rule after it, which ties the hold to the request. */
  readonly id: string;
  readonly merchant: string;
  readonly merchantName: string;
  readonly reference: string;
  readonly token: string;
  readonly amount: bigint;
  readonly expiresAt: Date;
}

/** Ten characters of base 36, drawn without bias. */
export const RequestIdSchema = z.string().regex(/^[a-z0-9]{10}$/);

/** A new random request id. */
export function newRequestId(): string {
  const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789";
  let id = "";
  while (id.length < 10)
    for (const b of crypto.getRandomValues(new Uint8Array(16)))
      if (b < 252 && id.length < 10) id += alphabet.charAt(b % 36);
  return id;
}

/** The request id in a hold rule's name, or null if the rule was not made for a request. */
export const requestIdOfRule = (ruleName: string): string | null =>
  /^arrha ([a-z0-9]{10})$/.exec(ruleName)?.[1] ?? null;

/**
 * The value of the wallet link's `req` parameter.
 *
 * @example
 * ```ts
 * const url = `https://wallet.example/wallet?req=${encodeWalletRequest(request)}`;
 * ```
 */
export function encodeWalletRequest(r: WalletRequest): string {
  const json = JSON.stringify({
    v: 1,
    id: RequestIdSchema.parse(r.id),
    merchant: AddressSchema.parse(r.merchant),
    merchantName: r.merchantName,
    reference: r.reference,
    token: ContractSchema.parse(r.token),
    amount: r.amount.toString(),
    expiresAt: r.expiresAt.toISOString(),
  });
  let bin = "";
  for (const b of new TextEncoder().encode(json)) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
