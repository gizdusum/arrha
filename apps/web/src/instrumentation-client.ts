/**
 * Runs in the browser before any app code (Next.js `instrumentation-client`).
 *
 * zod v4 compiles fast parsers with `new Function` when it can, and probes for that with
 * `Function("")`. The site's CSP has no 'unsafe-eval' (src/lib/csp.ts), so the probe was refused
 * and every page that parses with zod logged a CSP violation, though zod then fell back. Telling
 * zod up front not to try keeps the console clean; parsing works the same.
 */
import { config } from "zod";

config({ jitless: true });
