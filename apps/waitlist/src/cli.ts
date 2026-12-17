/**
 * Owner commands, run on the server as the `arrha` user:
 *   export [--out <file>]  all sign-ups as CSV (stdout by default)
 *   delete <email>         remove one address (a deletion request)
 *   count                  how many addresses are on the list
 * The database path comes from ARRHA_WAITLIST_DB (default /srv/arrha/waitlist/waitlist.db).
 */
import { writeFileSync } from "node:fs";
import { loadConfig } from "./config.ts";
import { WaitlistStore, toCsv } from "./store.ts";

export function run(args: string[], dbPath: string, out: (s: string) => void): number {
  const [command, ...rest] = args;
  switch (command) {
    case "export": {
      const store = new WaitlistStore(dbPath, { readonly: true });
      try {
        const csv = toCsv(store.all());
        const i = rest.indexOf("--out");
        const file = i >= 0 ? rest[i + 1] : undefined;
        if (i >= 0 && !file) throw new UsageError("--out needs a file name");
        if (file) writeFileSync(file, csv, { mode: 0o600, flag: "wx" });
        else out(csv);
      } finally {
        store.close();
      }
      return 0;
    }
    case "delete": {
      const email = rest[0];
      if (!email || rest.length !== 1) throw new UsageError("usage: delete <email>");
      const store = new WaitlistStore(dbPath, { mustExist: true });
      try {
        const r = store.remove(email);
        out(r.removed ? "deleted\n" : "not on the list\n");
        if (!r.flushed) out("warning: the write-ahead log is still in use; run delete again\n");
      } finally {
        store.close();
      }
      return 0;
    }
    case "count": {
      const store = new WaitlistStore(dbPath, { readonly: true });
      try {
        out(`${store.count()}\n`);
      } finally {
        store.close();
      }
      return 0;
    }
    case undefined:
    default:
      throw new UsageError("usage: export [--out <file>] | delete <email> | count");
  }
}

export class UsageError extends Error {
  override name = "UsageError";
}

if (import.meta.url === `file://${process.argv[1] ?? ""}`) {
  try {
    process.exitCode = run(process.argv.slice(2), loadConfig().dbPath, (s) =>
      process.stdout.write(s),
    );
  } catch (e) {
    process.stderr.write(`${e instanceof Error ? e.message : String(e)}\n`);
    process.exitCode = e instanceof UsageError ? 2 : 1;
  }
}
