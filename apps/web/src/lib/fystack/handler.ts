/**
 * `/api/fystack/<action>`: the merchant desk's settlement wallet and the Fystack deposit webhook.
 * Server only. Everything is injected, so tests need no Fystack account and no network.
 *
 * - `GET wallet`: the Fystack wallet's Stellar deposit address (created and read through the
 *   Fystack API; `scripts/fystack-setup.ts` makes the wallet once).
 * - `GET settlement?tx=<hash>`: whether a signed `deposit.confirmed` for that transaction came in.
 * - `POST webhook`: Fystack's deposit webhook. Rate limited, size limited, signature checked
 *   (fail-closed), counted once per delivery, and only for this wallet, this asset and this
 *   deposit address. Nothing from the request is logged.
 *
 * Settlements never move money here: the desk signs its own USDC payment with its own key
 * (design B in docs/fystack.md); this side only reports what Fystack saw arrive.
 */
import type { FystackConfig } from "./config.ts";
import type { FystackClient } from "./client.ts";
import type { FystackSettlementStatus, FystackWalletInfo } from "./types.ts";
import { depositConfirmed, verifyEd25519, verifyHmac, webhookEnvelope } from "./webhook.ts";
import { MOCK_DEPOSIT_ADDRESS } from "./config.ts";

export type ActiveConfig = Exclude<FystackConfig, { mode: "off" }>;

/** The Fystack side the handler talks to: the real sandbox API or the offline mock. */
export interface FystackAdapter {
  walletInfo(): Promise<FystackWalletInfo>;
  verifySignature(event: unknown, signatureHex: string): Promise<boolean>;
}

const WALLET_TTL_MS = 5 * 60_000;
const KEY_TTL_MS = 10 * 60_000;

/** The sandbox adapter: deposit address and webhook key from the Fystack API, cached. */
export function sandboxAdapter(
  cfg: Extract<ActiveConfig, { mode: "sandbox" }>,
  client: Pick<FystackClient, "depositAddress" | "webhookPublicKey">,
  now: () => number = Date.now,
): FystackAdapter {
  let wallet: { info: FystackWalletInfo; at: number } | null = null;
  let key: { hex: string; at: number } | null = null;
  const fetchKey = async (): Promise<string> => {
    const hex = await client.webhookPublicKey(cfg.workspaceId);
    key = { hex, at: now() };
    return hex;
  };
  return {
    async walletInfo() {
      if (wallet && now() - wallet.at < WALLET_TTL_MS) return wallet.info;
      const a = await client.depositAddress(cfg.walletId, cfg.usdcAssetId);
      if (!/^G[A-Z2-7]{55}$/.test(a.address)) {
        throw new Error("Fystack returned a deposit address that is not a Stellar account");
      }
      const info: FystackWalletInfo = { mode: "sandbox", address: a.address, memo: a.memo };
      wallet = { info, at: now() };
      return info;
    },
    async verifySignature(event, sig) {
      if (cfg.webhookScheme === "hmac") return verifyHmac(cfg.apiSecret, event, sig);
      if (cfg.webhookPublicKey) return verifyEd25519(cfg.webhookPublicKey, event, sig);
      const cached = key && now() - key.at < KEY_TTL_MS ? key : null;
      if (cached && verifyEd25519(cached.hex, event, sig)) return true;
      // A rotated key: read it again (at most once a minute) before refusing.
      if (cached && now() - cached.at < 60_000) return false;
      return verifyEd25519(await fetchKey(), event, sig);
    },
  };
}

/** MOCK: placeholder address, test-only webhook key; no network. */
export function mockAdapter(cfg: Extract<ActiveConfig, { mode: "mock" }>): FystackAdapter {
  return {
    walletInfo: () => Promise.resolve({ mode: "mock", address: MOCK_DEPOSIT_ADDRESS, memo: null }),
    verifySignature: (event, sig) =>
      Promise.resolve(verifyEd25519(cfg.webhookPublicKey, event, sig)),
  };
}

interface Receipt {
  amount: string;
  at: string;
}

/**
 * Deliveries already counted and the deposits they reported. In memory, bounded: the oldest
 * entries go first. Lost on restart (docs/LIMITATIONS.md); Fystack redelivers on failure only.
 */
export class SettlementStore {
  private readonly max: number;
  private readonly events = new Set<string>();
  private readonly byTx = new Map<string, Receipt>();

  constructor(max = 5_000) {
    this.max = max;
  }

  hasEvent(key: string): boolean {
    return this.events.has(key);
  }

  record(eventKey: string, txHash: string, r: Receipt): void {
    this.events.add(eventKey);
    if (!this.byTx.has(txHash)) this.byTx.set(txHash, r);
    for (const set of [this.events, this.byTx] as const) {
      while (set.size > this.max) {
        const first = set.keys().next().value;
        if (first === undefined) break;
        set.delete(first);
      }
    }
  }

  get(txHash: string): Receipt | null {
    return this.byTx.get(txHash) ?? null;
  }
}

export interface HandlerDeps {
  config: ActiveConfig;
  adapter: FystackAdapter;
  store: SettlementStore;
  /** True if this request may go on; counted per client and globally. */
  limit(kind: "read" | "webhook", req: Request): Promise<boolean>;
  now(): Date;
}

/** Largest webhook body accepted. Fystack's deposit events are about 1 KB. */
export const MAX_WEBHOOK_BYTES = 64 * 1024;

const TX = /^[0-9a-f]{64}$/;

function json(body: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return Response.json(body, {
    status,
    headers: { "cache-control": "no-store", ...extra },
  });
}

const notFound = () => json({ error: "Not found" }, 404);

/**
 * One request to `/api/fystack/<action>`. `deps` is null when Fystack settlement is off: every
 * action is then a 404, as if the routes did not exist.
 */
export async function handleFystack(
  action: string,
  req: Request,
  deps: HandlerDeps | null,
): Promise<Response> {
  if (!deps) return notFound();
  const route = `${req.method} ${action}`;
  switch (route) {
    case "GET wallet":
    case "GET settlement":
      if (!(await deps.limit("read", req))) return json({ error: "Too many requests" }, 429);
      return route === "GET wallet" ? wallet(deps) : settlement(req, deps);
    case "POST webhook":
      if (!(await deps.limit("webhook", req))) return json({ error: "Too many requests" }, 429);
      return webhook(req, deps);
    default:
      return ["wallet", "settlement", "webhook"].includes(action)
        ? json({ error: "Method not allowed" }, 405)
        : notFound();
  }
}

async function wallet(deps: HandlerDeps): Promise<Response> {
  try {
    return json(await deps.adapter.walletInfo());
  } catch {
    return json({ error: "The Fystack wallet could not be read. Try again shortly." }, 502);
  }
}

function settlement(req: Request, deps: HandlerDeps): Response {
  const tx = new URL(req.url).searchParams.get("tx")?.toLowerCase() ?? "";
  if (!TX.test(tx)) return json({ error: "tx must be a transaction hash" }, 400);
  const r = deps.store.get(tx);
  const body: FystackSettlementStatus = r
    ? { received: true, amount: r.amount, at: r.at }
    : { received: false };
  return json(body);
}

async function webhook(req: Request, deps: HandlerDeps): Promise<Response> {
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (declared > MAX_WEBHOOK_BYTES) return json({ error: "Too large" }, 413);
  const text = await req.text();
  if (Buffer.byteLength(text, "utf8") > MAX_WEBHOOK_BYTES) {
    return json({ error: "Too large" }, 413);
  }
  const sig = req.headers.get("x-webhook-signature")?.trim() ?? "";
  if (!sig) return json({ error: "Unsigned" }, 401);

  let event: unknown;
  try {
    event = JSON.parse(text);
  } catch {
    return json({ error: "Not JSON" }, 400);
  }
  let valid: boolean;
  try {
    valid = await deps.adapter.verifySignature(event, sig);
  } catch {
    // The verification key could not be read: refuse, Fystack retries later.
    return json({ error: "Cannot verify now" }, 503);
  }
  if (!valid) return json({ error: "Bad signature" }, 401);

  const env = webhookEnvelope.safeParse(event);
  if (!env.success) return json({ error: "Not a Fystack event" }, 400);
  // Signed, but not what the desk follows: acknowledged so Fystack does not retry.
  if (env.data.event !== "deposit.confirmed") return json({ ok: true, ignored: "event" });

  const p = depositConfirmed.safeParse(env.data.payload);
  if (!p.success) return json({ error: "Malformed deposit" }, 400);
  const d = p.data;
  const eventKey = `deposit:${d.idempotency_key ?? d.id}`;
  if (deps.store.hasEvent(eventKey)) return json({ ok: true, duplicate: true });

  if (d.wallet_id !== deps.config.walletId || d.asset_id !== deps.config.usdcAssetId) {
    return json({ ok: true, ignored: "other wallet or asset" });
  }
  let info: FystackWalletInfo;
  try {
    info = await deps.adapter.walletInfo();
  } catch {
    return json({ error: "Cannot check the deposit address now" }, 503);
  }
  if (d.to_address !== info.address) return json({ ok: true, ignored: "other address" });

  deps.store.record(eventKey, d.tx_hash, { amount: d.amount, at: deps.now().toISOString() });
  return json({ ok: true });
}
