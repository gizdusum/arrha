/**
 * Hold requests travel in the share link itself (`/wallet?req=…`), so the guest can open them
 * on another device without a server store. A request is only an ask: it moves nothing. What
 * the guest approves is shown from it and checked again on chain (the policy installs exactly
 * the amount, merchant and token the guest's passkey signed).
 */
import { z } from "zod";

const strkey = z.string().regex(/^[GC][A-Z2-7]{55}$/);

export const SharedRequestSchema = z.strictObject({
  v: z.literal(1),
  id: z.string().regex(/^[a-z0-9]{10}$/),
  merchant: z.string().regex(/^G[A-Z2-7]{55}$/),
  merchantName: z.string().max(60),
  reference: z.string().max(40),
  token: strkey,
  amount: z.string().regex(/^[1-9]\d{0,30}$/),
  expiresAt: z.iso.datetime(),
});
export type SharedRequest = z.infer<typeof SharedRequestSchema>;

/** A short random request id (also used in the hold rule's name). */
export function newRequestId(): string {
  const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789";
  return Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => alphabet[b % 36]).join("");
}

function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(s: string): string {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

/**
 * Free text from a link (merchant name, reference), made safe to show: format characters
 * (including bidirectional overrides that can reorder what is displayed) are removed, control
 * characters and line breaks become spaces, spaces are collapsed and the length is capped.
 */
export function cleanText(text: string, max: number): string {
  return text
    .replace(/\p{Cf}/gu, "")
    .replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

export function encodeRequest(r: SharedRequest): string {
  return toBase64Url(JSON.stringify(SharedRequestSchema.parse(r)));
}

/** The request in a link parameter, or null if it is missing or malformed. */
export function decodeRequest(param: string | null): SharedRequest | null {
  if (param === null || param.length > 2048 || !/^[A-Za-z0-9_-]+$/.test(param)) return null;
  try {
    const parsed = SharedRequestSchema.safeParse(JSON.parse(fromBase64Url(param)));
    if (!parsed.success) return null;
    const r = parsed.data;
    return {
      ...r,
      merchantName: cleanText(r.merchantName, 60),
      reference: cleanText(r.reference, 40),
    };
  } catch {
    return null;
  }
}
