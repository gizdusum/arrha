/**
 * Browser client for the Arrha relay (`/api/relay`, `/api/faucet`). The relay pays the fee for
 * allowlisted Arrha calls only; everything else is refused with a stable `reason`
 * (packages/relay/src/errors.ts). Responses are parsed with Zod before use.
 *
 * Do not import `@arrha/relay` here: it reads server secrets through node:fs.
 */
import { z } from "zod";
import { fill, msg } from "../../i18n/translate.ts";

const RelayOkSchema = z.object({
  success: z.literal(true),
  data: z.object({
    hash: z.string().nullable().optional(),
    // SUCCESS: confirmed by the relay. PENDING: sent, not confirmed yet; the caller must confirm.
    // Wallet creation only: EXISTS, the factory already deployed this wallet (nothing was sent);
    // IN_FLIGHT, the relay's earlier deployment of it may still land (nothing was sent).
    status: z.enum(["SUCCESS", "PENDING", "EXISTS", "IN_FLIGHT"]),
    action: z.string().optional(),
    account: z.string().optional(),
    registered: z.boolean().optional(),
  }),
});
const RelayErrSchema = z.object({
  success: z.literal(false),
  error: z.string(),
  code: z.string().optional(),
  reason: z.string().optional(),
});
const RelayResponseSchema = z.union([RelayOkSchema, RelayErrSchema]);
const FaucetOkSchema = z.object({
  success: z.literal(true),
  data: z.object({ hash: z.string(), amount: z.union([z.string(), z.number()]) }),
});
const FaucetResponseSchema = z.union([FaucetOkSchema, RelayErrSchema]);

/** The relay refused or failed a request. `reason` is stable; `message` is for people. */
export class RelayRefusal extends Error {
  readonly reason: string;
  readonly code: string;
  constructor(message: string, reason: string, code: string) {
    // The reason goes in the message too, so logs and the retry rule can see it.
    super(`${message} (${reason})`);
    this.name = "RelayRefusal";
    this.reason = reason;
    this.code = code;
  }
}

export interface RelayResult {
  hash: string;
  /** PENDING means sent but not confirmed: confirm on chain before relying on it. */
  status: "SUCCESS" | "PENDING";
  registered?: boolean;
}

export type WalletDeployResult =
  | { status: "EXISTS"; account: string; registered: boolean }
  | { status: "IN_FLIGHT"; account: string }
  | { status: "SUCCESS" | "PENDING"; hash: string; account: string; registered: boolean };

/**
 * The relay answers within about 55 s and nginx cuts at 60 s, so silence past this is a lost
 * answer (`NETWORK`): it may have been sent, and the page looks on chain.
 */
const ANSWER_TIMEOUT_MS = 75_000;

async function post(url: string, body: unknown): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(ANSWER_TIMEOUT_MS),
    });
  } catch {
    throw new RelayRefusal(msg("Could not reach the fee sponsor"), "NETWORK", "NETWORK");
  }
  try {
    return (await res.json()) as unknown;
  } catch {
    throw new RelayRefusal(
      fill(msg("The fee sponsor answered {status}"), { status: res.status }),
      "BAD_RESPONSE",
      "INTERNAL",
    );
  }
}

export class RelayClient {
  private readonly relayUrl: string;
  private readonly faucetUrl: string;

  constructor(relayUrl: string, faucetUrl: string) {
    this.relayUrl = relayUrl;
    this.faucetUrl = faucetUrl;
  }

  private async send(func: string, auth: string[]) {
    const parsed = RelayResponseSchema.safeParse(await post(this.relayUrl, { func, auth }));
    if (!parsed.success)
      throw new RelayRefusal(msg("Unexpected fee sponsor answer"), "BAD_RESPONSE", "INTERNAL");
    const r = parsed.data;
    if (!r.success) throw new RelayRefusal(r.error, r.reason ?? "UNKNOWN", r.code ?? "UNKNOWN");
    return r.data;
  }

  /** Submits a host function (base64) with its signed auth entries (base64 each). */
  async submit(func: string, auth: string[]): Promise<RelayResult> {
    const d = await this.send(func, auth);
    if (d.status === "EXISTS" || d.status === "IN_FLIGHT" || typeof d.hash !== "string")
      throw new RelayRefusal(msg("Unexpected fee sponsor answer"), "BAD_RESPONSE", "INTERNAL");
    return {
      hash: d.hash,
      status: d.status,
      ...(d.registered === undefined ? {} : { registered: d.registered }),
    };
  }

  /**
   * Submits `factory.deploy(salt, signers)` (base64 host function, no auth entries). `EXISTS`
   * means the factory already deployed this exact wallet and nothing was sent: as good as done;
   * `registered` says whether the relay's faucet will serve it. `IN_FLIGHT` means the relay's
   * earlier deployment of it may still land: wait like `PENDING`, then ask again.
   */
  async deployWallet(func: string): Promise<WalletDeployResult> {
    const d = await this.send(func, []);
    if (d.account === undefined)
      throw new RelayRefusal(msg("Unexpected fee sponsor answer"), "BAD_RESPONSE", "INTERNAL");
    if (d.status === "EXISTS")
      return { status: "EXISTS", account: d.account, registered: d.registered ?? false };
    if (d.status === "IN_FLIGHT") return { status: "IN_FLIGHT", account: d.account };
    if (typeof d.hash !== "string")
      throw new RelayRefusal(msg("Unexpected fee sponsor answer"), "BAD_RESPONSE", "INTERNAL");
    return {
      status: d.status,
      hash: d.hash,
      account: d.account,
      registered: d.registered ?? false,
    };
  }

  /** Asks the faucet for test USDC for a wallet this relay deployed. */
  async drip(address: string): Promise<{ hash: string }> {
    const parsed = FaucetResponseSchema.safeParse(await post(this.faucetUrl, { address }));
    if (!parsed.success)
      throw new RelayRefusal(msg("Unexpected faucet answer"), "BAD_RESPONSE", "INTERNAL");
    const r = parsed.data;
    if (!r.success) throw new RelayRefusal(r.error, r.reason ?? "UNKNOWN", r.code ?? "UNKNOWN");
    return { hash: r.data.hash };
  }
}
