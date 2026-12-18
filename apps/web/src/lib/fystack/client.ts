/**
 * A small client for the Fystack REST API (https://docs.fystack.io/authentication), sandbox
 * only. Requests are signed with the API key's HMAC secret:
 *
 *   canonical  = "method=GET&path=/api/v1/...&timestamp=<unix s>&body=<exact JSON or empty>"
 *   ACCESS-SIGN = base64(hex(HMAC-SHA256(secret, canonical)))
 *
 * The path is the decoded URL path without the query string, as `@fystack/sdk` signs it. The
 * official SDK (0.2.0) is not used: it has no Stellar address type yet and pulls in EVM and
 * Solana libraries the app does not need.
 *
 * Errors carry Fystack's HTTP status and message, never the request headers or the secret.
 */
import { createHmac } from "node:crypto";
import { z } from "zod";

/** Fystack's testnet sandbox. Production Fystack (api.fystack.io) is deliberately absent. */
export const FYSTACK_SANDBOX_API = "https://api.enterprise-sandbox.fystack.io/api/v1";

export class FystackApiError extends Error {
  override name = "FystackApiError";
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** `ACCESS-SIGN` for one request. */
export function accessSign(
  secret: string,
  method: string,
  path: string,
  timestamp: string,
  body: string,
): string {
  const canonical = `method=${method}&path=${path}&timestamp=${timestamp}&body=${body}`;
  const hex = createHmac("sha256", secret).update(canonical, "utf8").digest("hex");
  return Buffer.from(hex, "utf8").toString("base64");
}

const envelope = z.object({
  success: z.boolean().optional(),
  message: z.string().optional(),
  data: z.unknown().optional(),
});

const depositAddress = z.object({
  address: z.string().min(1),
  // Not in the docs for Stellar yet; passed through if Fystack sends one.
  memo: z.string().max(28).nullish(),
});

const walletRow = z.looseObject({
  id: z.string(),
  name: z.string().optional(),
  wallet_type: z.string().optional(),
  wallet_purpose: z.string().optional(),
});
const createdWallet = z.object({ wallet_id: z.string(), status: z.string() });
const webhookKey = z.object({ public_key: z.string().regex(/^[0-9a-fA-F]{64}$/) });
const assetRow = z.looseObject({
  id: z.string(),
  symbol: z.string().optional(),
  name: z.string().optional(),
  address: z.string().nullish(),
  network: z.looseObject({ name: z.string().optional(), code: z.string().optional() }).nullish(),
  network_id: z.string().optional(),
});

export interface FystackCredentials {
  apiKey: string;
  apiSecret: string;
}

export class FystackClient {
  private readonly creds: FystackCredentials;
  private readonly fetchFn: typeof fetch;
  private readonly now: () => number;
  private readonly base: string;
  private readonly sleep: (ms: number) => Promise<void>;
  /** Last second each signed request (method, path, body) was signed for. */
  private readonly lastSigned = new Map<string, number>();

  constructor(
    creds: FystackCredentials,
    opts: {
      fetch?: typeof fetch;
      now?: () => number;
      base?: string;
      sleep?: (ms: number) => Promise<void>;
    } = {},
  ) {
    this.creds = creds;
    this.fetchFn = opts.fetch ?? fetch;
    this.now = opts.now ?? Date.now;
    this.base = opts.base ?? FYSTACK_SANDBOX_API;
    this.sleep = opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }

  /**
   * The second to sign for. Fystack refuses a signature it has seen ("Request signature already
   * used"), and the same method, path (without the query) and body in the same second sign the
   * same. So each such request gets a second of its own, waiting for it when needed. The second
   * is reserved before waiting, so concurrent calls queue up instead of colliding.
   */
  private async signingSecond(key: string): Promise<number> {
    const now = Math.floor(this.now() / 1000);
    const last = this.lastSigned.get(key);
    const sec = last !== undefined && last >= now ? last + 1 : now;
    if (this.lastSigned.size > 1_000) this.lastSigned.clear();
    this.lastSigned.set(key, sec);
    const wait = sec * 1000 - this.now();
    if (wait > 0) await this.sleep(wait);
    return sec;
  }

  /** One signed request; returns the `data` field of Fystack's answer. */
  async request(method: "GET" | "POST", pathAndQuery: string, body?: unknown): Promise<unknown> {
    const url = new URL(this.base + pathAndQuery);
    // Serialized once: the signed bytes are the sent bytes.
    const bodyText = body === undefined ? "" : JSON.stringify(body);
    const path = decodeURIComponent(url.pathname);
    const ts = String(await this.signingSecond(`${method} ${path} ${bodyText}`));
    const res = await this.fetchFn(url, {
      method,
      headers: {
        "content-type": "application/json",
        "ACCESS-API-KEY": this.creds.apiKey,
        "ACCESS-TIMESTAMP": ts,
        "ACCESS-SIGN": accessSign(this.creds.apiSecret, method, path, ts, bodyText),
      },
      ...(body === undefined ? {} : { body: bodyText }),
      signal: AbortSignal.timeout(15_000),
    });
    let json: unknown = null;
    try {
      json = await res.json();
    } catch {
      // Not JSON: reported by status below.
    }
    const parsed = envelope.safeParse(json);
    if (!res.ok || !parsed.success || parsed.data.success === false) {
      const msg = parsed.success ? (parsed.data.message ?? "") : "";
      throw new FystackApiError(
        res.status,
        `Fystack ${method} ${url.pathname} answered ${res.status}${msg ? `: ${msg.slice(0, 200)}` : ""}`,
      );
    }
    return parsed.data.data;
  }

  /** Deposit address of `walletId` on the network of `assetId` (Stellar testnet USDC). */
  async depositAddress(
    walletId: string,
    assetId: string,
  ): Promise<{ address: string; memo: string | null }> {
    const data = depositAddress.parse(
      await this.request(
        "GET",
        `/wallets/${encodeURIComponent(walletId)}/deposit-address?asset_id=${encodeURIComponent(assetId)}`,
      ),
    );
    return { address: data.address, memo: data.memo ?? null };
  }

  /** The workspace's wallets (read only). */
  async listWallets(
    workspaceId: string,
  ): Promise<{ id: string; name: string; type: string; purpose: string }[]> {
    const data = await this.request(
      "GET",
      `/workspaces/${encodeURIComponent(workspaceId)}/wallets`,
    );
    const rows = Array.isArray(data) ? data : [];
    return rows.flatMap((r) => {
      const p = walletRow.safeParse(r);
      return p.success
        ? [
            {
              id: p.data.id,
              name: p.data.name ?? "",
              type: p.data.wallet_type ?? "",
              purpose: p.data.wallet_purpose ?? "",
            },
          ]
        : [];
    });
  }

  /** A new wallet (needs a key with write access; the desk never calls this). "standard" is ready at once; MPC wallets take 7 to 15 s. */
  async createWallet(name: string): Promise<{ walletId: string; status: string }> {
    const data = createdWallet.parse(
      await this.request("POST", "/wallets", {
        name,
        wallet_type: "standard",
        wallet_purpose: "general",
      }),
    );
    return { walletId: data.wallet_id, status: data.status };
  }

  /** Ed25519 key (hex) that signs this workspace's webhooks. */
  async webhookPublicKey(workspaceId: string): Promise<string> {
    const data = webhookKey.parse(
      await this.request(
        "GET",
        `/workspaces/${encodeURIComponent(workspaceId)}/webhook-verification-key`,
      ),
    );
    return data.public_key.toLowerCase();
  }

  /** Assets whose name or symbol matches `search` (to find Stellar testnet USDC's asset id). */
  async searchAssets(search: string): Promise<z.infer<typeof assetRow>[]> {
    const data = await this.request(
      "GET",
      `/assets?search=${encodeURIComponent(search)}&limit=100`,
    );
    const rows = Array.isArray(data)
      ? data
      : (z.object({ items: z.array(z.unknown()) }).safeParse(data).data?.items ?? []);
    return rows.flatMap((r) => {
      const p = assetRow.safeParse(r);
      return p.success ? [p.data] : [];
    });
  }
}
