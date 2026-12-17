/**
 * Child process for the concurrent-writer test: opens the relay database at argv[2] and makes
 * argv[3] hits on one key (limit argv[4]), then prints how many were allowed.
 */
import { SqliteRateLimitStore, openRelayDb } from "../../src/sqlite.ts";

const [path, hitsArg, limitArg] = process.argv.slice(2);
if (path === undefined || hitsArg === undefined || limitArg === undefined) process.exit(2);
const db = openRelayDb(path);
const store = new SqliteRateLimitStore(db);
let allowed = 0;
for (let i = 0; i < Number(hitsArg); i++) {
  const r = await store.hit("shared", Number(limitArg), 3_600_000, 1);
  if (r.allowed) allowed++;
}
db.close();
process.stdout.write(String(allowed));
