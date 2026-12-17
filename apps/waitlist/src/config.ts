/**
 * Settings from the environment. Defaults match the deployment in `deploy/`: bound to
 * 127.0.0.1:8790 behind nginx, data in /srv/arrha/waitlist.
 */
import { z } from "zod";

const Env = z.object({
  ARRHA_WAITLIST_HOST: z.string().default("127.0.0.1"),
  ARRHA_WAITLIST_PORT: z.coerce.number().int().min(1).max(65535).default(8790),
  ARRHA_WAITLIST_DB: z.string().min(1).default("/srv/arrha/waitlist/waitlist.db"),
  /** Bumped whenever the privacy notice changes in substance; stored with each sign-up. */
  ARRHA_WAITLIST_CONSENT_VERSION: z.string().min(1).max(32).default("2026-12-17"),
  /** Sign-up attempts per client IP per window. */
  ARRHA_WAITLIST_IP_LIMIT: z.coerce.number().int().min(1).default(5),
  ARRHA_WAITLIST_IP_WINDOW_SECONDS: z.coerce.number().int().min(1).default(600),
  /** Sign-up attempts per hour from everyone together. */
  ARRHA_WAITLIST_GLOBAL_HOURLY: z.coerce.number().int().min(1).default(300),
});

export interface Config {
  host: string;
  port: number;
  dbPath: string;
  consentVersion: string;
  ipLimit: number;
  ipWindowMs: number;
  globalHourly: number;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const e = Env.parse(env);
  return {
    host: e.ARRHA_WAITLIST_HOST,
    port: e.ARRHA_WAITLIST_PORT,
    dbPath: e.ARRHA_WAITLIST_DB,
    consentVersion: e.ARRHA_WAITLIST_CONSENT_VERSION,
    ipLimit: e.ARRHA_WAITLIST_IP_LIMIT,
    ipWindowMs: e.ARRHA_WAITLIST_IP_WINDOW_SECONDS * 1000,
    globalHourly: e.ARRHA_WAITLIST_GLOBAL_HOURLY,
  };
}

/** Request bodies larger than this are refused (nginx caps at 2 KB before us). */
export const MAX_BODY_BYTES = 2048;
