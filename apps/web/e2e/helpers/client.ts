/**
 * One client address per test, for the servers that rate limit per address (the beta gate's
 * unlock tries, the Fystack routes' read limit, the relay).
 *
 * Those servers run with ARRHA_TRUSTED_PROXY_HOPS=1, as staging does behind nginx, and each
 * test sends its own X-Forwarded-For. Without this every test came from the same address and
 * shared one bucket: the tests passed one at a time but a repeated or longer run spent the
 * limits (the 10th unlock in 10 minutes, 120 Fystack reads a minute) and failed with 429.
 * The limits themselves are unchanged; each test is simply its own visitor.
 */
import { createHash } from "node:crypto";
import { type TestInfo, test as base } from "@playwright/test";

/** A private address (10.x.y.z) unique to this test run, its repeat and its retry. */
export function clientAddress(info: TestInfo, salt = ""): string {
  const key = [info.testId, info.repeatEachIndex, info.retry, salt].join("|");
  const [a = 0, b = 0, c = 0] = createHash("sha256").update(key).digest();
  return `10.${String(a)}.${String(b)}.${String(c)}`;
}

/** Headers for a context a test opens itself (another device, another visitor). */
export function clientHeaders(info: TestInfo, salt: string): Record<string, string> {
  return { "x-forwarded-for": clientAddress(info, salt) };
}

/** `test` whose page, context and request fixtures all come from this test's own address. */
export const test = base.extend({
  extraHTTPHeaders: async ({ extraHTTPHeaders }, provide, testInfo) => {
    await provide({ ...extraHTTPHeaders, "x-forwarded-for": clientAddress(testInfo) });
  },
});

export { expect } from "@playwright/test";
