/**
 * Fystack webhook checks (https://docs.fystack.io/webhooks). Server only.
 *
 * - Signature: `x-webhook-signature` is hex. The documented scheme is Ed25519 by the workspace's
 *   verification key over the event with its object keys sorted recursively, then
 *   `JSON.stringify` (`canonicalJson`). `@fystack/sdk` 0.2.0 also ships an HMAC-SHA256 variant
 *   keyed with the API secret; `ARRHA_FYSTACK_WEBHOOK_SCHEME=hmac` selects it.
 * - Fail-closed: no signature, a malformed one or a failed check is a refusal.
 * - Fystack sends no timestamp, so a captured delivery cannot be refused by age. Replays are
 *   harmless instead: a delivery counts once (`payload.idempotency_key`, else `payload.id`).
 */
import { createHmac, createPublicKey, timingSafeEqual, verify } from "node:crypto";
import { z } from "zod";

/** Object keys sorted at every level, then JSON; how Fystack canonicalizes before signing. */
export function canonicalJson(value: unknown): string {
  const sort = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(sort);
    if (v !== null && typeof v === "object") {
      const o = v as Record<string, unknown>;
      return Object.fromEntries(
        Object.keys(o)
          .sort()
          .map((k) => [k, sort(o[k])]),
      );
    }
    return v;
  };
  return JSON.stringify(sort(value));
}

const HEX_SIG = /^(?:[0-9a-f]{2})+$/i;
const SPKI_ED25519_PREFIX = Buffer.from("302a300506032b6570032100", "hex");

export function verifyEd25519(publicKeyHex: string, event: unknown, signatureHex: string): boolean {
  if (!/^[0-9a-f]{64}$/i.test(publicKeyHex) || !/^[0-9a-f]{128}$/i.test(signatureHex)) {
    return false;
  }
  try {
    const key = createPublicKey({
      key: Buffer.concat([SPKI_ED25519_PREFIX, Buffer.from(publicKeyHex, "hex")]),
      format: "der",
      type: "spki",
    });
    return verify(
      null,
      Buffer.from(canonicalJson(event), "utf8"),
      key,
      Buffer.from(signatureHex, "hex"),
    );
  } catch {
    return false;
  }
}

export function verifyHmac(secret: string, event: unknown, signatureHex: string): boolean {
  if (!HEX_SIG.test(signatureHex)) return false;
  const expected = createHmac("sha256", secret).update(canonicalJson(event), "utf8").digest();
  const actual = Buffer.from(signatureHex, "hex");
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export const webhookEnvelope = z.looseObject({
  event: z.string().min(1).max(64),
  payload: z.unknown(),
});

/** The fields of a `deposit.confirmed` payload Arrha relies on. */
export const depositConfirmed = z.looseObject({
  id: z.string().min(1).max(100),
  idempotency_key: z.string().min(1).max(200).nullish(),
  amount: z.string().regex(/^\d+(?:\.\d+)?$/),
  status: z.literal("confirmed"),
  tx_hash: z
    .string()
    .regex(/^(?:0x)?[0-9a-fA-F]{64}$/)
    .transform((h) => h.replace(/^0x/, "").toLowerCase()),
  to_address: z.string().min(1).max(100),
  asset_id: z.string().min(1).max(100),
  wallet_id: z.string().min(1).max(100),
  direction: z.literal("in").optional(),
});

export type DepositConfirmed = z.infer<typeof depositConfirmed>;
