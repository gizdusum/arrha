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
import { MemoryRateLimitStore, clientIp } from "@arrha/relay";
import { FystackClient } from "@/lib/fystack/client";
import { fystackSettings, parseEnvFile } from "@/lib/fystack/config";
import {
  type HandlerDeps,
  SettlementStore,
  createLimits,
  handleFystack,
  mockAdapter,
  sandboxAdapter,
} from "@/lib/fystack/handler";
import { msg } from "@/lib/i18n/translate.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ENV_FILE = join(homedir(), ".arrha", "fystack.env");
/** A broken setup is tried again after this long, not kept until restart. */
const RETRY_BROKEN_MS = 30_000;

type Built = { deps: HandlerDeps | null } | { error: string };

const holder = globalThis as typeof globalThis & {
  __arrhaFystack?: { built: Built; at: number };
};

function build(): Built {
  let file: Record<string, string> | null = {};
  try {
    if (existsSync(/* turbopackIgnore: true */ ENV_FILE)) {
      file = parseEnvFile(readFileSync(/* turbopackIgnore: true */ ENV_FILE, "utf8"));
    }
  } catch {
    file = null;
  }
  const settings = fystackSettings(file, process.env);
  if (settings.kind === "off") return { deps: null };
  if (settings.kind === "error") return { error: settings.message };
  const config = settings.config;
  if (config.mode === "off") return { deps: null };
  const adapter =
    config.mode === "mock"
      ? mockAdapter(config)
      : sandboxAdapter(
          config,
          new FystackClient({ apiKey: config.apiKey, apiSecret: config.apiSecret }),
        );
  return {
    deps: {
      config,
      adapter,
      store: new SettlementStore(),
      now: () => new Date(),
      limits: createLimits(new MemoryRateLimitStore(20_000), (req) =>
        clientIp(req, config.trustedProxyHops),
      ),
    },
  };
}

function deps(): Built {
  const now = Date.now();
  const cached = holder.__arrhaFystack;
  if (cached && (!("error" in cached.built) || now - cached.at < RETRY_BROKEN_MS)) {
    return cached.built;
  }
  const built = build();
  holder.__arrhaFystack = { built, at: now };
  if ("error" in built) console.error(`[fystack] settlement is unavailable: ${built.error}`);
  return built;
}

async function serve(req: Request, ctx: { params: Promise<{ action: string }> }) {
  const built = deps();
  if ("error" in built) {
    return Response.json({ error: msg("Fystack settlement is not configured") }, { status: 503 });
  }
  return handleFystack((await ctx.params).action, req, built.deps);
}

export const GET = serve;
export const POST = serve;
