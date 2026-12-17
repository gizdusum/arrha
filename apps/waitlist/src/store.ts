/**
 * The waitlist table: email, sign-up time and the privacy notice version agreed to. Nothing else
 * (no IP address, no user agent).
 */
import Database from "better-sqlite3";
import { EmailSchema } from "./validate.ts";

export interface Signup {
  email: string;
  created_at: string;
  consent_version: string;
}

export class WaitlistStore {
  private readonly db: Database.Database;

  constructor(path: string, opts: { readonly?: boolean } = {}) {
    this.db = new Database(path, {
      readonly: opts.readonly ?? false,
      fileMustExist: opts.readonly ?? false,
    });
    if (!opts.readonly) {
      this.db.pragma("journal_mode = WAL");
      this.db.exec(`CREATE TABLE IF NOT EXISTS signups (
        email TEXT PRIMARY KEY,
        created_at TEXT NOT NULL,
        consent_version TEXT NOT NULL
      ) STRICT`);
    }
  }

  /** Adds an already validated email. A repeat changes nothing. */
  add(email: string, consentVersion: string, now: Date): "added" | "exists" {
    const r = this.db
      .prepare(
        "INSERT INTO signups (email, created_at, consent_version) VALUES (?, ?, ?) ON CONFLICT(email) DO NOTHING",
      )
      .run(email, now.toISOString(), consentVersion);
    return r.changes === 1 ? "added" : "exists";
  }

  all(): Signup[] {
    return this.db
      .prepare("SELECT email, created_at, consent_version FROM signups ORDER BY created_at, email")
      .all() as Signup[];
  }

  count(): number {
    return (this.db.prepare("SELECT count(*) AS n FROM signups").get() as { n: number }).n;
  }

  /** Deletes an email, given in any case or spacing. Returns whether it was on the list. */
  remove(email: string): boolean {
    const parsed = EmailSchema.safeParse(email);
    const key = parsed.success ? parsed.data : email.trim().toLowerCase();
    return this.db.prepare("DELETE FROM signups WHERE email = ?").run(key).changes > 0;
  }

  close(): void {
    this.db.close();
  }
}

/** RFC 4180 CSV with a header row. Emails never start with a formula character (see validate). */
export function toCsv(rows: Signup[]): string {
  const cell = (v: string) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const lines = ["email,created_at,consent_version"];
  for (const r of rows) lines.push([r.email, r.created_at, r.consent_version].map(cell).join(","));
  return lines.join("\r\n") + "\r\n";
}
