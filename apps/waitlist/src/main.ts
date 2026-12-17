/** Starts the waitlist service (see deploy/arrha-waitlist.service). */
import { createServer } from "node:http";
import { createApp, jsonLog } from "./app.ts";
import { loadConfig } from "./config.ts";
import { RateLimiter } from "./rate-limit.ts";
import { WaitlistStore } from "./store.ts";

const config = loadConfig();
const store = new WaitlistStore(config.dbPath);
const app = createApp({
  store,
  limiter: new RateLimiter(config),
  consentVersion: config.consentVersion,
  log: jsonLog,
});

const server = createServer({ requestTimeout: 10_000, headersTimeout: 5_000 }, app);
server.maxHeadersCount = 50;
server.listen(config.port, config.host, () => {
  jsonLog({ event: "listening", host: config.host, port: config.port });
});

function stop(): void {
  server.close(() => {
    store.close();
    process.exit(0);
  });
}
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
