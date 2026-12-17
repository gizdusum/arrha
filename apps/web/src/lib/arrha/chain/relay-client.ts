/**
 * Browser client for the Arrha relay (`/api/relay`, `/api/faucet`). The relay pays the fee for
 * allowlisted Arrha calls only; everything else is refused with a stable `reason`
 * (packages/relay/src/errors.ts). Responses are parsed with Zod before use.
 *
 * Do not import `@arrha/relay` here: it reads server secrets through node:fs.
 */
import { z } from "zod";

const RelayOkSchema = z.object({
  success: z.literal(true),
  data: z.object({
    hash: z.string(),
    // SUCCESS: confirmed by the relay. PENDING: sent, not confirmed yet; the caller must confirm.
    status: z.enum(["SUCCESS", "PENDING"]),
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

async function post(url: string, body: unknown): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new RelayRefusal("Could not reach the fee sponsor", "NETWORK", "NETWORK");
  }
  try {
    return (await res.json()) as unknown;
  } catch {
    throw new RelayRefusal(`The fee sponsor answered ${res.status}`, "BAD_RESPONSE", "INTERNAL");
  }
}

export class RelayClient {
  private readonly relayUrl: string;
  private readonly faucetUrl: string;

  constructor(relayUrl: string, faucetUrl: string) {
    this.relayUrl = relayUrl;
    this.faucetUrl = faucetUrl;
  }

  /** Submits a host function (base64) with its signed auth entries (base64 each). */
  async submit(func: string, auth: string[]): Promise<RelayResult> {
    const parsed = RelayResponseSchema.safeParse(await post(this.relayUrl, { func, auth }));
    if (!parsed.success)
      throw new RelayRefusal("Unexpected fee sponsor answer", "BAD_RESPONSE", "INTERNAL");
    const r = parsed.data;
    if (!r.success) throw new RelayRefusal(r.error, r.reason ?? "UNKNOWN", r.code ?? "UNKNOWN");
    return {
      hash: r.data.hash,
      status: r.data.status,
      ...(r.data.registered === undefined ? {} : { registered: r.data.registered }),
    };
  }

  /** Asks the faucet for test USDC for a wallet this relay deployed. */
  async drip(address: string): Promise<{ hash: string }> {
    const parsed = FaucetResponseSchema.safeParse(await post(this.faucetUrl, { address }));
    if (!parsed.success)
      throw new RelayRefusal("Unexpected faucet answer", "BAD_RESPONSE", "INTERNAL");
    const r = parsed.data;
    if (!r.success) throw new RelayRefusal(r.error, r.reason ?? "UNKNOWN", r.code ?? "UNKNOWN");
    return { hash: r.data.hash };
  }
}
