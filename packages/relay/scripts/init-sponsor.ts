// Create a fresh testnet sponsor key, fund it with friendbot and store it in
// ~/.arrha/testnet.env (outside the repo, chmod 600). Prints only the public key.
// Refuses to overwrite an existing ARRHA_SPONSOR_SECRET.
//
// Run: pnpm --filter @arrha/relay sponsor:init
import { Keypair } from "@stellar/stellar-sdk";
import { appendFileSync, chmodSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const dir = join(homedir(), ".arrha");
const file = join(dir, "testnet.env");
mkdirSync(dir, { recursive: true, mode: 0o700 });
if (existsSync(file) && /^ARRHA_SPONSOR_SECRET=/m.test(readFileSync(file, "utf8"))) {
  console.log(`ARRHA_SPONSOR_SECRET already set in ${file}; nothing to do.`);
  process.exit(0);
}
const kp = Keypair.random();
const res = await fetch(`https://friendbot.stellar.org?addr=${kp.publicKey()}`, {
  signal: AbortSignal.timeout(60_000),
});
if (!res.ok) throw new Error(`friendbot failed: ${String(res.status)}`);
appendFileSync(
  file,
  `# Arrha testnet fee sponsor (testnet only, created ${new Date().toISOString()})\n` +
    `ARRHA_SPONSOR_PUBLIC=${kp.publicKey()}\nARRHA_SPONSOR_SECRET=${kp.secret()}\n`,
  { mode: 0o600 },
);
chmodSync(file, 0o600);
console.log(`Sponsor ${kp.publicKey()} funded and stored in ${file}`);
