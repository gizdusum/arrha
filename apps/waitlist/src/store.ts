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

  /**
   * `mustExist` (implied by `readonly`): fail if there is no database at `path` instead of
   * creating an empty one. The owner commands always set it, so a mistyped ARRHA_WAITLIST_DB
   * fails loudly instead of reporting an empty list.
   */
  constructor(path: string, opts: { readonly?: boolean; mustExist?: boolean } = {}) {
    const readonly = opts.readonly ?? false;
    const mustExist = readonly || (opts.mustExist ?? false);
    try {
      this.db = new Database(path, { readonly, fileMustExist: mustExist });
    } catch (e) {
      if (mustExist && e instanceof Error && "code" in e && e.code === "SQLITE_CANTOPEN") {
        throw new MissingDatabase(path);
      }
      throw e;
    }
    if (!readonly) {
      this.db.pragma("journal_mode = WAL");
      // Deleted rows are overwritten with zeros, not just unlinked.
      this.db.pragma("secure_delete = ON");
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

  /**
   * Deletes an email, given in any case or spacing, then copies the change into the database
   * file and empties the write-ahead log, so no copy of the row stays in either file.
   * `flushed` is false if a reader kept the log from being emptied (run it again).
   */
  remove(email: string): { removed: boolean; flushed: boolean } {
    const parsed = EmailSchema.safeParse(email);
    const key = parsed.success ? parsed.data : email.trim().toLowerCase();
    const removed = this.db.prepare("DELETE FROM signups WHERE email = ?").run(key).changes > 0;
    const [r] = this.db.pragma("wal_checkpoint(TRUNCATE)") as { busy: number }[];
    return { removed, flushed: r?.busy === 0 };
  }

  close(): void {
    this.db.close();
  }
}

export class MissingDatabase extends Error {
  override name = "MissingDatabase";
  constructor(path: string) {
    super(`No waitlist database at ${path}. Check ARRHA_WAITLIST_DB.`);
  }
}

/** RFC 4180 CSV with a header row. Emails never start with a formula character (see validate). */
export function toCsv(rows: Signup[]): string {
  const cell = (v: string) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const lines = ["email,created_at,consent_version"];
  for (const r of rows) lines.push([r.email, r.created_at, r.consent_version].map(cell).join(","));
  return lines.join("\r\n") + "\r\n";
}
