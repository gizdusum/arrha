import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp, type LogFields } from "../src/app.ts";
import { RateLimiter, type Limits } from "../src/rate-limit.ts";
import { WaitlistStore } from "../src/store.ts";

export interface Harness {
  url: string;
  store: WaitlistStore;
  dbPath: string;
  logs: LogFields[];
  post(
    body: string,
    headers?: Record<string, string>,
  ): Promise<{ status: number; location: string | null }>;
  close(): Promise<void>;
}

export const NOW = new Date("2026-12-18T10:00:00.000Z");

export async function start(limits: Partial<Limits> = {}): Promise<Harness> {
  const dir = mkdtempSync(join(tmpdir(), "arrha-waitlist-"));
  const dbPath = join(dir, "waitlist.db");
  const store = new WaitlistStore(dbPath);
  const logs: LogFields[] = [];
  const app = createApp({
    store,
    limiter: new RateLimiter({ ipLimit: 100, ipWindowMs: 600_000, globalHourly: 1000, ...limits }),
    consentVersion: "test-1",
    log: (f) => logs.push(f),
    now: () => NOW,
  });
  const server: Server = createServer(app);
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/waitlist`;
  return {
    url,
    store,
    dbPath,
    logs,
    async post(body, headers = {}) {
      const res = await fetch(url, {
        method: "POST",
        redirect: "manual",
        headers: { "content-type": "application/x-www-form-urlencoded", ...headers },
        body,
      });
      await res.arrayBuffer();
      return { status: res.status, location: res.headers.get("location") };
    },
    async close() {
      await new Promise<void>((r) => server.close(() => r()));
      store.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

export const form = (fields: Record<string, string>) => new URLSearchParams(fields).toString();
