/**
 * Entry point for hold operations in the browser. Pages import from here only.
 *
 * This module stays light: the smart-account backend, and with it the Stellar SDK, is loaded
 * through `import()` and only when `NEXT_PUBLIC_ARRHA_BACKEND` selects it, so the offline demo
 * never downloads it. The mock backend is small (no dependencies) and stays a static import, so
 * the offline demo has its backend on the first client render, as before. Chain clients (relay,
 * reader) live in `./chain/instances.ts`; import that module with `import()` as well.
 */
import { config } from "./config.ts";
import { MockHoldBackend, type MockLoss } from "./mock-backend.ts";
import type { HoldBackend } from "./types.ts";

export * from "./types.ts";
export { formatMoney, formatUsdc, parseTyped, parseUsdc } from "./amount.ts";
export { closedAt } from "./closed-at.ts";
export { HOLD_TOKEN } from "./config.ts";
/** Holds an account can store at once; closed ones count until their rule is removed. */
export { MAX_HOLDS_PER_ACCOUNT } from "@arrha/sdk/constants";

let instance: HoldBackend | null = null;
let failure: Error | null = null;
let loading: Promise<HoldBackend> | null = null;
const listeners = new Set<() => void>();

/**
 * MOCK: an action answers at once, unless this browser asks for a wait ("arrha.mock-latency", in
 * ms). The e2e tests use it to look at what the page shows while a real network would work.
 */
const mockLatency = () => mockWait("arrha.mock-latency");
/** MOCK: the same for the lists the pages read ("arrha.mock-read-latency"). */
const mockReadLatency = () => mockWait("arrha.mock-read-latency");

function mockWait(key: string): Promise<void> {
  const ms = Number(window.localStorage.getItem(key));
  return ms > 0 ? new Promise((done) => window.setTimeout(done, ms)) : Promise.resolve();
}

/**
 * MOCK: the next action's answer gets lost if this browser asks for it ("arrha.mock-lost"): the
 * action lands that many ms later, or "never"; "4000 partial" lands a charge without the release
 * after it, and "4000 partial <hash>" also tells the page the charge's hash; "no-release" answers
 * the charge and leaves its release unconfirmed; "beaten" refuses a charge after another tab made
 * an equal one. The e2e tests look at what the page says meanwhile, also after a reload.
 */
function mockLostAnswer(): MockLoss | null {
  const v = window.localStorage.getItem("arrha.mock-lost");
  window.localStorage.removeItem("arrha.mock-lost");
  if (v === null) return null;
  if (v === "beaten") return { ms: null, beaten: true };
  if (v === "no-release") return { ms: null, noRelease: true };
  const [ms = "", partial, hash] = v.split(" ");
  return {
    ms: ms === "never" ? null : Number(ms),
    partial: partial === "partial",
    ...(hash === undefined ? {} : { hash }),
  };
}

function createMockBackend(): HoldBackend {
  const mock = new MockHoldBackend(
    window.localStorage,
    undefined,
    mockLatency,
    mockLostAnswer,
    mockReadLatency,
  );
  // Keep merchant and guest tabs in sync.
  window.addEventListener("storage", (e) => {
    if (e.key?.startsWith("arrha.mock-backend")) mock.reload();
  });
  return mock;
}

async function createChainBackend(): Promise<HoldBackend> {
  const { createSmartAccountBackend } = await import("./chain/instances.ts");
  return createSmartAccountBackend();
}

/** Client-only. Creates (mock) or loads (smart-account) the configured backend once per tab. */
export function loadHoldBackend(): Promise<HoldBackend> {
  if (typeof window === "undefined") throw new Error("loadHoldBackend() is client-only");
  if (loading) return loading;
  if (config.backend === "mock") {
    instance = createMockBackend();
    loading = Promise.resolve(instance);
    return loading;
  }
  loading = createChainBackend().then(
    (backend) => {
      instance = backend;
      listeners.forEach((l) => l());
      return backend;
    },
    (e: unknown) => {
      failure = e instanceof Error ? e : new Error(String(e));
      listeners.forEach((l) => l());
      throw e;
    },
  );
  return loading;
}

/**
 * The loaded backend, or null while it loads. Throws if loading failed (a misconfigured
 * build), so the page's error boundary shows it instead of a page that never fills in.
 */
export function peekHoldBackend(): HoldBackend | null {
  if (failure) throw failure;
  return instance;
}

/** Starts loading the backend and calls `listener` once it is ready (or failed). */
export function subscribeHoldBackend(listener: () => void): () => void {
  listeners.add(listener);
  loadHoldBackend().catch(() => undefined);
  return () => {
    listeners.delete(listener);
  };
}

// Create the mock, or start fetching the smart-account backend, as soon as this module runs in the
// browser: before React hydrates, so the first client render has the mock and the chain code
// download overlaps hydration.
if (typeof window !== "undefined") loadHoldBackend().catch(() => undefined);
