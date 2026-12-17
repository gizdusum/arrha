/**
 * The HTTP side: `POST /api/waitlist` with a form body, answered with a 303 redirect back to the
 * page (`/?joined=1#joined` or `/?error=<code>#error-<code>`), so the page needs no script.
 *
 * Privacy: a repeat email, a honeypot hit and a new sign-up all get the same answer, so the
 * endpoint cannot tell anyone whether an address is on the list. Logs never carry the email.
 */
import type { IncomingMessage, ServerResponse } from "node:http";
import { MAX_BODY_BYTES } from "./config.ts";
import type { RateLimiter } from "./rate-limit.ts";
import type { WaitlistStore } from "./store.ts";
import { readForm } from "./validate.ts";

export type LogFields = Record<string, string | number | boolean>;
export type Logger = (fields: LogFields) => void;

export interface AppDeps {
  store: Pick<WaitlistStore, "add">;
  limiter: RateLimiter;
  consentVersion: string;
  log: Logger;
  now?: () => Date;
}

export const PATH = "/api/waitlist";
export const JOINED = "/?joined=1#joined";
export type ErrorCode = "email" | "consent" | "rate" | "invalid" | "server";
export const errorLocation = (code: ErrorCode) => `/?error=${code}#error-${code}`;

export function createApp(d: AppDeps) {
  const now = d.now ?? (() => new Date());
  return (req: IncomingMessage, res: ServerResponse): void => {
    const path = (req.url ?? "").split("?")[0];
    if (path !== PATH) {
      plain(res, 404, "Not found");
      return;
    }
    if (req.method !== "POST") {
      res.setHeader("Allow", "POST");
      plain(res, 405, "Method not allowed");
      return;
    }
    const type = (req.headers["content-type"] ?? "").split(";")[0]?.trim().toLowerCase();
    if (type !== "application/x-www-form-urlencoded") {
      done(res, d.log, "invalid", errorLocation("invalid"));
      return;
    }
    const declared = Number(req.headers["content-length"] ?? "0");
    if (declared > MAX_BODY_BYTES) {
      done(res, d.log, "too_large", errorLocation("invalid"), true);
      return;
    }

    const chunks: Buffer[] = [];
    let size = 0;
    let over = false;
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY_BYTES) {
        if (!over) done(res, d.log, "too_large", errorLocation("invalid"), true);
        over = true;
        return;
      }
      chunks.push(c);
    });
    req.on("error", () => {
      if (!res.headersSent) done(res, d.log, "aborted", errorLocation("server"));
    });
    req.on("end", () => {
      if (over) return;
      try {
        handle(Buffer.concat(chunks).toString("utf8"), clientIp(req), res);
      } catch (e) {
        d.log({
          event: "signup",
          outcome: "error",
          error: e instanceof Error ? e.name : "unknown",
        });
        if (!res.headersSent) redirect(res, errorLocation("server"));
      }
    });
  };

  function handle(body: string, ip: string, res: ServerResponse): void {
    const limited = d.limiter.take(ip, now().getTime());
    if (limited !== "ok") {
      done(res, d.log, `rate_${limited}`, errorLocation("rate"));
      return;
    }
    const form = readForm(body);
    switch (form.kind) {
      case "honeypot": {
        done(res, d.log, "honeypot", JOINED);
        return;
      }
      case "invalid-email": {
        done(res, d.log, "invalid_email", errorLocation("email"));
        return;
      }
      case "no-consent": {
        done(res, d.log, "no_consent", errorLocation("consent"));
        return;
      }
      case "ok": {
        const r = d.store.add(form.email, d.consentVersion, now());
        done(res, d.log, r, JOINED);
        return;
      }
    }
  }
}

/**
 * The client's address, for rate limiting only (never stored or logged). The service listens on
 * 127.0.0.1, so only nginx reaches it; nginx sets X-Real-IP. Anything else counts as one client.
 */
function clientIp(req: IncomingMessage): string {
  const socket = req.socket.remoteAddress ?? "";
  const loopback = socket === "127.0.0.1" || socket === "::1" || socket === "::ffff:127.0.0.1";
  const real = req.headers["x-real-ip"];
  return loopback && typeof real === "string" && real.length > 0 && real.length <= 64
    ? real
    : socket;
}

function done(
  res: ServerResponse,
  log: Logger,
  outcome: string,
  location: string,
  close = false,
): void {
  log({ event: "signup", outcome });
  if (close) res.setHeader("Connection", "close");
  redirect(res, location);
}

function redirect(res: ServerResponse, location: string): void {
  res.statusCode = 303;
  res.setHeader("Location", location);
  res.setHeader("Cache-Control", "no-store");
  res.end();
}

function plain(res: ServerResponse, status: number, text: string): void {
  res.statusCode = status;
  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.end(text);
}

/** One JSON line per event on stdout (journald). Fields are fixed codes, never form input. */
export const jsonLog: Logger = (fields) => {
  process.stdout.write(
    JSON.stringify({ at: "arrha-waitlist", time: new Date().toISOString(), ...fields }) + "\n",
  );
};
