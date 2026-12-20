/**
 * Beta usage, counted per code holder's label (lib/beta/gate.ts `labelOf`) and nothing finer:
 * when the label first unlocked, when it was last seen, and how many unlocks, phone hand-offs (the /app QR), desks, hold
 * requests, guest wallets, approvals, captures and releases it led to. Guest-side events count
 * under the label of the desk whose link the guest opened (a guest pass carries that code's
 * key id). No addresses, IPs, wallet or request ids are kept: request ids only as a short hash,
 * to count a request once however often its link is made.
 *
 * Stored as one small JSON file (`ARRHA_BETA_USAGE_FILE`, default `beta-usage.json` next to
 * `ARRHA_RELAY_DB`; nothing is recorded with neither). Every change is a synchronous
 * read-modify-write with an atomic rename, so the proxy and the route modules of one Node
 * process never interleave inside a write, and a crash leaves the old file or the new one.
 * Recording never fails a request: a problem is logged once and the event is dropped.
 *
 * Server only (node:fs).
 */
import { createHash } from "node:crypto";
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

export const USAGE_EVENTS = [
  "unlocks",
  "handoffs",
  "desks",
  "requests",
  "wallets",
  "approvals",
  "captures",
  "releases",
] as const;
export type UsageEvent = (typeof USAGE_EVENTS)[number];

export interface LabelUsage {
  firstUnlock: string | null;
  lastSeen: string | null;
  counts: Record<UsageEvent, number>;
  /** Short hashes of the request ids already counted, newest last (bounded). */
  requests: string[];
}

export interface UsageData {
  version: 1;
  labels: Record<string, LabelUsage>;
}

/** Request hashes kept per label to count each request once. */
export const MAX_REQUESTS_PER_LABEL = 1000;
/** A label's last-seen time is written at most this often per process. */
export const TOUCH_EVERY_MS = 5 * 60 * 1000;

export function emptyUsage(): UsageData {
  return { version: 1, labels: {} };
}

function emptyLabel(): LabelUsage {
  const counts = Object.fromEntries(USAGE_EVENTS.map((e) => [e, 0])) as Record<UsageEvent, number>;
  return { firstUnlock: null, lastSeen: null, counts, requests: [] };
}

/** A parsed file made safe: unknown fields dropped, missing ones filled in. Null if not ours. */
export function parseUsage(text: string): UsageData | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as { version?: unknown; labels?: unknown };
  if (r.version !== 1 || typeof r.labels !== "object" || r.labels === null) return null;
  const out = emptyUsage();
  for (const [label, v] of Object.entries(r.labels as Record<string, unknown>)) {
    if (typeof v !== "object" || v === null) continue;
    const u = v as Partial<Record<keyof LabelUsage, unknown>>;
    const l = emptyLabel();
    if (typeof u.firstUnlock === "string") l.firstUnlock = u.firstUnlock;
    if (typeof u.lastSeen === "string") l.lastSeen = u.lastSeen;
    const counts = (typeof u.counts === "object" && u.counts !== null ? u.counts : {}) as Record<
      string,
      unknown
    >;
    for (const e of USAGE_EVENTS) {
      const n = counts[e];
      if (typeof n === "number" && Number.isSafeInteger(n) && n >= 0) l.counts[e] = n;
    }
    if (Array.isArray(u.requests)) {
      l.requests = u.requests
        .filter((x): x is string => typeof x === "string")
        .slice(-MAX_REQUESTS_PER_LABEL);
    }
    out.labels[label] = l;
  }
  return out;
}

/** The short hash a request id is remembered by. */
export function requestKey(requestId: string): string {
  return createHash("sha256").update(`arrha-beta-usage|${requestId}`).digest("hex").slice(0, 16);
}

/**
 * Applies one event to `data` in place. `requestId` (for `requests`) counts each request once.
 * Returns whether anything changed.
 */
export function applyEvent(
  data: UsageData,
  label: string,
  event: UsageEvent,
  nowIso: string,
  requestId?: string,
): boolean {
  const l = (data.labels[label] ??= emptyLabel());
  l.lastSeen = nowIso;
  if (event === "requests" && requestId !== undefined) {
    const key = requestKey(requestId);
    if (l.requests.includes(key)) return true;
    l.requests.push(key);
    if (l.requests.length > MAX_REQUESTS_PER_LABEL)
      l.requests.splice(0, l.requests.length - MAX_REQUESTS_PER_LABEL);
  }
  l.counts[event] += 1;
  if (event === "unlocks" && l.firstUnlock === null) l.firstUnlock = nowIso;
  return true;
}

/** Sets a label's last-seen time (a label not yet in the file is added with zero counts). */
export function applyTouch(data: UsageData, label: string, nowIso: string): void {
  (data.labels[label] ??= emptyLabel()).lastSeen = nowIso;
}

/** One file of usage. All I/O is synchronous on purpose (see the module comment). */
export class UsageStore {
  readonly path: string;

  constructor(path: string) {
    this.path = path;
  }

  /** The current data; empty if the file does not exist yet. Throws if it is not ours. */
  read(): UsageData {
    let text: string;
    try {
      text = readFileSync(this.path, "utf8");
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return emptyUsage();
      throw e;
    }
    const data = parseUsage(text);
    // Never overwrite a file we cannot read: the owner may want what is in it.
    if (data === null) throw new Error("the usage file is not a beta usage file");
    return data;
  }

  update(change: (data: UsageData) => void): void {
    const data = this.read();
    change(data);
    const tmp = join(dirname(this.path), `.beta-usage.${String(process.pid)}.tmp`);
    writeFileSync(tmp, `${JSON.stringify(data, null, 1)}\n`, { mode: 0o600 });
    renameSync(tmp, this.path);
  }

  record(label: string, event: UsageEvent, nowMs: number, requestId?: string): void {
    this.update((d) => applyEvent(d, label, event, new Date(nowMs).toISOString(), requestId));
  }

  touch(label: string, nowMs: number): void {
    this.update((d) => {
      applyTouch(d, label, new Date(nowMs).toISOString());
    });
  }
}

/** Where usage is kept, or null when it is not recorded (no file and no relay database set). */
export function usagePath(env: Readonly<Record<string, string | undefined>>): string | null {
  const explicit = env.ARRHA_BETA_USAGE_FILE?.trim();
  if (explicit) return explicit;
  const db = env.ARRHA_RELAY_DB?.trim();
  return db ? join(dirname(db), "beta-usage.json") : null;
}

const warned = new Set<string>();
function warnOnce(why: string): void {
  if (warned.has(why)) return;
  warned.add(why);
  console.warn(`[arrha] beta usage not recorded: ${why}`);
}

function store(): UsageStore | null {
  const path = usagePath(process.env);
  return path === null ? null : new UsageStore(path);
}

/** Records one event for a label; never throws. */
export function recordUsage(label: string, event: UsageEvent, requestId?: string): void {
  const s = store();
  if (s === null) return;
  try {
    s.record(label, event, Date.now(), requestId);
    lastTouch.set(label, Date.now());
  } catch (e) {
    warnOnce(e instanceof Error ? e.message : "unknown error");
  }
}

const lastTouch = new Map<string, number>();

/** Marks a label as seen now, at most every {@link TOUCH_EVERY_MS} per process; never throws. */
export function touchUsage(label: string): void {
  const now = Date.now();
  if (now - (lastTouch.get(label) ?? 0) < TOUCH_EVERY_MS) return;
  lastTouch.set(label, now);
  const s = store();
  if (s === null) return;
  try {
    s.touch(label, now);
  } catch (e) {
    warnOnce(e instanceof Error ? e.message : "unknown error");
  }
}

/** The relay action a sponsored call reported, as a usage event (others are not counted). */
export function relayActionEvent(action: unknown): UsageEvent | null {
  switch (action) {
    case "createWallet":
      return "wallets";
    case "addHold":
      return "approvals";
    case "capture":
      return "captures";
    case "release":
      return "releases";
    default:
      return null;
  }
}

/** The usage table as the owner reads it: one row per label, without the request hashes. */
export function usageReport(
  data: UsageData,
): ({ label: string; firstUnlock: string | null; lastSeen: string | null } & Record<
  UsageEvent,
  number
>)[] {
  return Object.entries(data.labels)
    .map(([label, l]) => ({ label, firstUnlock: l.firstUnlock, lastSeen: l.lastSeen, ...l.counts }))
    .sort((a, b) => a.label.localeCompare(b.label));
}
