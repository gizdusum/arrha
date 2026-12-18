/**
 * Fystack settlement routes (`src/lib/fystack/handler.ts`): `GET /api/fystack/wallet`,
 * `GET /api/fystack/settlement?tx=`, `POST /api/fystack/webhook`. Off unless
 * `ARRHA_FYSTACK_MODE` is set (docs/fystack.md); then they answer 404.
 *
 * Settings come from `~/.arrha/fystack.env` (owner's machine, git-ignored) with the process env
 * on top. One route module serves all three, so the webhook and the status reads share one
 * in-memory store.
 */
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { MINUTE_MS, MemoryRateLimitStore, clientIp, hitAll } from "@arrha/relay";
import { FystackClient } from "@/lib/fystack/client";
import { FystackConfigError, parseEnvFile, readFystackConfig } from "@/lib/fystack/config";
import {
  type HandlerDeps,
  SettlementStore,
  handleFystack,
  mockAdapter,
  sandboxAdapter,
} from "@/lib/fystack/handler";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ENV_FILE = join(homedir(), ".arrha", "fystack.env");

const LIMITS = {
  read: { perIp: 120, global: 2_000 },
  webhook: { perIp: 120, global: 600 },
} as const;

type Built = { deps: HandlerDeps | null } | { error: string };

const holder = globalThis as typeof globalThis & { __arrhaFystack?: Built };

function build(): Built {
  let fromFile: Record<string, string> = {};
  try {
    if (existsSync(/* turbopackIgnore: true */ ENV_FILE)) {
      fromFile = parseEnvFile(readFileSync(/* turbopackIgnore: true */ ENV_FILE, "utf8"));
    }
  } catch {
    return { error: "~/.arrha/fystack.env could not be read" };
  }
  try {
    const config = readFystackConfig({ ...fromFile, ...process.env });
    if (config.mode === "off") return { deps: null };
    const adapter =
      config.mode === "mock"
        ? mockAdapter(config)
        : sandboxAdapter(
            config,
            new FystackClient({ apiKey: config.apiKey, apiSecret: config.apiSecret }),
          );
    const limits = new MemoryRateLimitStore(20_000);
    const deps: HandlerDeps = {
      config,
      adapter,
      store: new SettlementStore(),
      now: () => new Date(),
      async limit(kind, req) {
        const l = LIMITS[kind];
        const ip = clientIp(req, config.trustedProxyHops);
        const r = await hitAll(
          limits,
          [
            { key: `fystack:${kind}:global`, limit: l.global, windowMs: MINUTE_MS },
            { key: `fystack:${kind}:ip:${ip}`, limit: l.perIp, windowMs: MINUTE_MS },
          ],
          Date.now(),
        );
        return r.ok;
      },
    };
    return { deps };
  } catch (e) {
    // Config errors name variables, never values.
    return { error: e instanceof FystackConfigError ? e.message : "Fystack settings are invalid" };
  }
}

function deps(): Built {
  holder.__arrhaFystack ??= build();
  return holder.__arrhaFystack;
}

async function serve(req: Request, ctx: { params: Promise<{ action: string }> }) {
  const built = deps();
  if ("error" in built) {
    console.error(`[fystack] settlement is off: ${built.error}`);
    return Response.json({ error: "Fystack settlement is not configured" }, { status: 503 });
  }
  return handleFystack((await ctx.params).action, req, built.deps);
}

export const GET = serve;
export const POST = serve;
