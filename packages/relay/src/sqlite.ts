/**
 * Persistent relay state in one SQLite file (`ARRHA_RELAY_DB`): rate limits and budgets, the
 * wallets the relay deployed, and its pending deployments. Same semantics as the in-memory
 * {@link MemoryRateLimitStore} and {@link MemoryWalletRegistry}, but kept across restarts and
 * shared by every process that opens the same file.
 *
 * Every statement uses bound parameters. Every read-modify-write runs in a `BEGIN IMMEDIATE`
 * transaction, so several processes writing the same file never interleave inside one
 * operation; a writer that finds the file locked waits up to {@link BUSY_TIMEOUT_MS}.
 */
import Database from "better-sqlite3";
import { RelayConfigError } from "./errors.ts";
import {
  DEFAULT_MAX_KEYS,
  type HitReceipt,
  type RateLimitResult,
  type RateLimitStore,
} from "./rate-limit.ts";
import { DEFAULT_MAX_WALLETS, type DeployClaim, type WalletRegistry } from "./registry.ts";

/** How long a writer waits for another process's write lock before failing. */
export const BUSY_TIMEOUT_MS = 5_000;

/** Schema version stored in `PRAGMA user_version`. */
export const SCHEMA_VERSION = 1;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS rate_limits (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  reset_at INTEGER NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS rate_limits_reset_at ON rate_limits (reset_at);
CREATE TABLE IF NOT EXISTS wallets (
  account TEXT PRIMARY KEY,
  recorded_at INTEGER NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS pending_deploys (
  account TEXT PRIMARY KEY,
  until INTEGER NOT NULL,
  hash TEXT
) STRICT;
`;

/**
 * Open (and on first run create) the relay database at `path`. Fail-closed: any problem
 * (unwritable directory, not a database, a newer schema, WAL unavailable) throws
 * {@link RelayConfigError}, which the default handlers turn into `NOT_CONFIGURED`.
 *
 * @example
 * ```ts
 * const db = openRelayDb("/srv/arrha/app-data/relay.db");
 * const limits = new SqliteRateLimitStore(db);
 * const registry = new SqliteWalletRegistry(db);
 * ```
 */
export function openRelayDb(path: string): Database.Database {
  let db: Database.Database | undefined;
  try {
    db = new Database(path);
    db.pragma(`busy_timeout = ${String(BUSY_TIMEOUT_MS)}`);
    const mode = db.pragma("journal_mode = WAL", { simple: true });
    if (mode !== "wal") throw new Error(`journal_mode is ${String(mode)}, not wal`);
    // Budgets and the faucet record must survive a power loss, not only a crash.
    db.pragma("synchronous = FULL");
    const version = db.pragma("user_version", { simple: true });
    if (typeof version !== "number" || version > SCHEMA_VERSION) {
      throw new Error(`schema version ${String(version)} is newer than ${String(SCHEMA_VERSION)}`);
    }
    const migrate = db.transaction(() => {
      db?.exec(SCHEMA);
      db?.pragma(`user_version = ${String(SCHEMA_VERSION)}`);
    });
    migrate.immediate();
    return db;
  } catch (e) {
    db?.close();
    const why = e instanceof Error ? e.message : "unknown error";
    throw new RelayConfigError(`ARRHA_RELAY_DB: cannot open the relay database (${why})`);
  }
}

interface BucketRow {
  count: number;
  reset_at: number;
}

/**
 * {@link RateLimitStore} in SQLite. Same rules as the in-memory store: a window per key,
 * all-or-nothing cost, receipts that undo only in their own window, keys deleted at zero, and a
 * bounded table that refuses new keys (fail closed) when full of live ones.
 *
 * @example
 * ```ts
 * const limits = new SqliteRateLimitStore(openRelayDb(path));
 * await limits.hit("relay:global", 120, 3_600_000, Date.now());
 * ```
 */
export class SqliteRateLimitStore implements RateLimitStore {
  private readonly hitTx: (
    key: string,
    limit: number,
    windowMs: number,
    now: number,
    cost: number,
  ) => RateLimitResult;
  private readonly undoTx: (receipt: HitReceipt) => void;
  private readonly countStmt: Database.Statement<[string, number], { count: number }>;

  /**
   * @example
   * ```ts
   * new SqliteRateLimitStore(db, 100_000);
   * ```
   */
  constructor(db: Database.Database, maxKeys = DEFAULT_MAX_KEYS) {
    const get = db.prepare<[string], BucketRow>(
      "SELECT count, reset_at FROM rate_limits WHERE key = ?",
    );
    const size = db.prepare<[], { n: number }>("SELECT COUNT(*) AS n FROM rate_limits");
    const sweep = db.prepare<[number]>("DELETE FROM rate_limits WHERE reset_at <= ?");
    const put = db.prepare<[string, number, number]>(
      "INSERT INTO rate_limits (key, count, reset_at) VALUES (?, ?, ?) " +
        "ON CONFLICT (key) DO UPDATE SET count = excluded.count, reset_at = excluded.reset_at",
    );
    const del = db.prepare<[string]>("DELETE FROM rate_limits WHERE key = ?");
    const tableSize = (): number => size.get()?.n ?? 0;

    const hit = db.transaction(
      (key: string, limit: number, windowMs: number, now: number, cost: number) => {
        let b = get.get(key);
        if (b === undefined || b.reset_at <= now) {
          if (b === undefined && tableSize() >= maxKeys) sweep.run(now);
          const live = get.get(key);
          if (live === undefined && tableSize() >= maxKeys) {
            return { allowed: false, remaining: 0, retryAfterMs: windowMs } as const;
          }
          b = { count: 0, reset_at: now + windowMs };
        }
        if (b.count + cost > limit) {
          if (b.count === 0) del.run(key);
          return {
            allowed: false,
            remaining: Math.max(0, limit - b.count),
            retryAfterMs: b.reset_at - now,
          } as const;
        }
        put.run(key, b.count + cost, b.reset_at);
        return {
          allowed: true,
          remaining: limit - b.count - cost,
          receipt: { key, windowEnd: b.reset_at, cost },
        } as const;
      },
    );
    this.hitTx = (...args) => hit.immediate(...args);

    const undo = db.transaction((r: HitReceipt) => {
      const b = get.get(r.key);
      if (b?.reset_at !== r.windowEnd) return;
      const left = Math.max(0, b.count - r.cost);
      if (left === 0) del.run(r.key);
      else put.run(r.key, left, b.reset_at);
    });
    this.undoTx = (r) => {
      undo.immediate(r);
    };
    this.countStmt = db.prepare("SELECT count FROM rate_limits WHERE key = ? AND reset_at > ?");
  }

  /**
   * @example
   * ```ts
   * const r = await limits.hit("faucet:total", 100, DAY_MS, Date.now());
   * if (!r.allowed) console.log(r.retryAfterMs);
   * ```
   */
  hit(
    key: string,
    limit: number,
    windowMs: number,
    now: number,
    cost = 1,
  ): Promise<RateLimitResult> {
    return Promise.resolve(this.hitTx(key, limit, windowMs, now, cost));
  }

  /**
   * @example
   * ```ts
   * if (r.allowed) await limits.undo(r.receipt);
   * ```
   */
  undo(receipt: HitReceipt): Promise<void> {
    this.undoTx(receipt);
    return Promise.resolve();
  }

  /**
   * @example
   * ```ts
   * await limits.count("relay:global", Date.now()); // 0 if no live window
   * ```
   */
  count(key: string, now: number): Promise<number> {
    return Promise.resolve(this.countStmt.get(key, now)?.count ?? 0);
  }
}

interface PendingRow {
  until: number;
  hash: string | null;
}

/**
 * {@link WalletRegistry} in SQLite: the wallets the relay deployed and its pending
 * deployments, with the same rules as {@link MemoryWalletRegistry}.
 *
 * @example
 * ```ts
 * const registry = new SqliteWalletRegistry(openRelayDb(path));
 * await registry.has("C…");
 * ```
 */
export class SqliteWalletRegistry implements WalletRegistry {
  private readonly addTx: (account: string) => boolean;
  private readonly claimTx: (account: string, now: number, until: number) => DeployClaim;
  private readonly hasStmt: Database.Statement<[string], { one: number }>;
  private readonly sentStmt: Database.Statement<[string, string], { one: number }>;
  private readonly submittedStmt: Database.Statement<[string, number, string]>;
  private readonly releaseStmt: Database.Statement<[string]>;
  private readonly settledStmt: Database.Statement<[string]>;

  /**
   * @example
   * ```ts
   * new SqliteWalletRegistry(db, 500_000);
   * ```
   */
  constructor(db: Database.Database, max = DEFAULT_MAX_WALLETS) {
    const walletCount = db.prepare<[], { n: number }>("SELECT COUNT(*) AS n FROM wallets");
    const pendingCount = db.prepare<[], { n: number }>("SELECT COUNT(*) AS n FROM pending_deploys");
    this.hasStmt = db.prepare("SELECT 1 AS one FROM wallets WHERE account = ?");
    const insertWallet = db.prepare<[string, number]>(
      "INSERT OR IGNORE INTO wallets (account, recorded_at) VALUES (?, ?)",
    );
    const dropPending = db.prepare<[string]>("DELETE FROM pending_deploys WHERE account = ?");
    const add = db.transaction((account: string): boolean => {
      if (this.hasStmt.get(account) === undefined && (walletCount.get()?.n ?? 0) >= max) {
        return false;
      }
      insertWallet.run(account, Date.now());
      dropPending.run(account);
      return true;
    });
    this.addTx = (a) => add.immediate(a);

    const getPending = db.prepare<[string], PendingRow>(
      "SELECT until, hash FROM pending_deploys WHERE account = ?",
    );
    const putPending = db.prepare<[string, number]>(
      "INSERT INTO pending_deploys (account, until, hash) VALUES (?, ?, NULL) " +
        "ON CONFLICT (account) DO UPDATE SET until = excluded.until, hash = NULL",
    );
    const claim = db.transaction((account: string, now: number, until: number): DeployClaim => {
      const p = getPending.get(account);
      if (p !== undefined && p.until > now) return { kind: "inFlight", hash: p.hash };
      if (p === undefined && (pendingCount.get()?.n ?? 0) >= max) return { kind: "full" };
      putPending.run(account, until);
      return { kind: "claimed" };
    });
    this.claimTx = (a, now, until) => claim.immediate(a, now, until);

    this.submittedStmt = db.prepare(
      "UPDATE pending_deploys SET hash = ?, until = MAX(until, ?) WHERE account = ?",
    );
    this.releaseStmt = dropPending;
    this.settledStmt = db.prepare("UPDATE pending_deploys SET until = 0 WHERE account = ?");
    this.sentStmt = db.prepare(
      "SELECT 1 AS one FROM wallets WHERE account = ? " +
        "UNION ALL SELECT 1 FROM pending_deploys WHERE account = ? LIMIT 1",
    );
  }

  /**
   * @example
   * ```ts
   * if (!(await registry.add(account))) console.warn("wallet not recorded");
   * ```
   */
  add(account: string): Promise<boolean> {
    return Promise.resolve(this.addTx(account));
  }

  /**
   * @example
   * ```ts
   * await registry.has("C…"); // false unless the relay deployed it
   * ```
   */
  has(account: string): Promise<boolean> {
    return Promise.resolve(this.hasStmt.get(account) !== undefined);
  }

  /**
   * @example
   * ```ts
   * const c = await registry.claim(account, now, now + 60_000);
   * ```
   */
  claim(account: string, now: number, until: number): Promise<DeployClaim> {
    return Promise.resolve(this.claimTx(account, now, until));
  }

  /**
   * @example
   * ```ts
   * await registry.submitted(account, sent.hash, Date.now() + 60_000);
   * ```
   */
  submitted(account: string, hash: string, until: number): Promise<void> {
    this.submittedStmt.run(hash, until, account);
    return Promise.resolve();
  }

  /**
   * @example
   * ```ts
   * await registry.release(account);
   * ```
   */
  release(account: string): Promise<void> {
    this.releaseStmt.run(account);
    return Promise.resolve();
  }

  /**
   * @example
   * ```ts
   * await registry.settled(account); // still sentByRelay, no longer in flight
   * ```
   */
  settled(account: string): Promise<void> {
    this.settledStmt.run(account);
    return Promise.resolve();
  }

  /**
   * @example
   * ```ts
   * if (await registry.sentByRelay(account)) await registry.add(account);
   * ```
   */
  sentByRelay(account: string): Promise<boolean> {
    return Promise.resolve(this.sentStmt.get(account, account) !== undefined);
  }
}
