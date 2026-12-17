/** The sign-up form, validated. Only the email and the consent are kept. */
import { z } from "zod";

export const MAX_EMAIL_LENGTH = 254;

/**
 * Trimmed, Unicode-normalized and lowercased, at most 254 characters. It must start with a letter
 * or digit, so an exported CSV cell can never start like a spreadsheet formula (`=`, `+`, `-`, `@`).
 */
export const EmailSchema = z
  .string()
  .transform((s) => s.normalize("NFC").trim().toLowerCase())
  .pipe(
    z
      .string()
      .max(MAX_EMAIL_LENGTH)
      .regex(/^[\p{L}\p{N}]/u)
      .pipe(z.email()),
  );

export type FormResult =
  | { kind: "ok"; email: string }
  | { kind: "honeypot" }
  | { kind: "invalid-email" }
  | { kind: "no-consent" };

/** The hidden field people never see; bots that fill every field fill it too. */
export const HONEYPOT_FIELD = "website";

export function readForm(body: string): FormResult {
  const form = new URLSearchParams(body);
  if ((form.get(HONEYPOT_FIELD) ?? "") !== "") return { kind: "honeypot" };
  const email = EmailSchema.safeParse(form.get("email") ?? "");
  if (!email.success) return { kind: "invalid-email" };
  if (form.get("consent") !== "yes") return { kind: "no-consent" };
  return { kind: "ok", email: email.data };
}
