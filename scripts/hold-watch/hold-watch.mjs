#!/usr/bin/env node
/**
 * Does the promise hold? For every wallet of the Arrha factory on testnet: is the held money there,
 * is the guard on, was each charge paid, within its amount and in time (checks H1 to H7 in
 * docs/monitoring-plan.md). Read only: public data, no secret, no install step, nothing sent.
 *
 *   node scripts/hold-watch/hold-watch.mjs                 all wallets
 *   node scripts/hold-watch/hold-watch.mjs --quick         one look, no second one before an alarm
 *   node scripts/hold-watch/hold-watch.mjs --wallet C...   this account, in the factory's record or not
 *     --token C...                                         its holds are in this token, not in USDC
 *   node scripts/hold-watch/hold-watch.mjs --test-alarm    fails on purpose, to test the mail
 *
 * .github/workflows/hold-watch.yml runs it every 6 hours. The present state is judged in full. The
 * events are judged as far back as the RPC keeps them, about 7 days, so each one is seen many times
 * before it is gone; nothing is stored between runs. An alarm needs two bad looks a minute apart.
 * A service that does not answer is a warning here: live-check.mjs is what mails about that.
 *
 * Exit 1 when something needs a person; the reason names a section of docs/OPERATIONS.md.
 */
import { appendFileSync, readFileSync } from "node:fs";
import process from "node:process";
import { setTimeout as sleep } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { LEDGER_FLOOR } from "../live-check/live-check.mjs";
import { heldTotal, judgeCode, judgeEvents, judgeIssuer, judgeWallet, money } from "./judge.mjs";
import { Testnet, Unreachable } from "./read.mjs";
import { addr, sym } from "./xdr.mjs";

const DOC = "https://github.com/gizdusum/arrha/blob/main/docs/OPERATIONS.md";
const RETRY_MS = 60_000;

/** Section of docs/OPERATIONS.md for each alarm (the test checks that they exist). */
export const SECTIONS = {
  H1: "H1: a wallet has less than it holds",
  H2: "H2: a charge without its payment",
  H3: "H3: a hold was charged too much or too late",
  H4: "H4: a wallet's rules are not what they must be",
  H5: "H5: a wallet lost its guard",
  H6: "H6: the code on testnet is not ours",
  H7: "H7: the USDC issuer changed something",
  unread: "The hold watch could not judge",
  test: "Testing the hold watch",
};

const file = (path) => JSON.parse(readFileSync(new URL(`../../${path}`, import.meta.url), "utf8"));

/** The public ids of the live deployment (deploy/testnet/deployment.json). */
export function deployment() {
  const d = file("deploy/testnet/deployment.json");
  return {
    passphrase: d.network.passphrase,
    sponsor: d.sponsors.live,
    policy: d.policy.contract,
    factory: d.factory.contract,
    token: d.usdc.contract,
    issuer: d.usdc.issuer,
    walletWasm: d.walletWasm.sha256,
    shared: {
      policy: { contract: d.policy.contract, wasm: d.policy.wasmSha256 },
      factory: { contract: d.factory.contract, wasm: d.factory.wasmSha256 },
      "passkey verifier": { contract: d.verifier.contract, wasm: d.verifier.wasmSha256 },
    },
  };
}

const policyEvent = (e) => ({
  name: e.topic[1],
  account: e.topic[2],
  merchant: e.topic[3],
  body: e.body,
  ledger: e.ledger,
  tx: e.tx,
});
/** The amount is the whole body, or a field of it when the recipient is muxed. */
const amountOf = (body) => (typeof body === "bigint" ? body : body.amount);

/** The wallets to judge: the explorer's list and the deployments in the window, all on record. */
async function findWallets(net, d, recent, warnings) {
  let listed = [];
  let source = "stellar.expert";
  let why = null;
  try {
    listed = await net.walletsFromExplorer(d.factory);
    const known = new Set(listed);
    const missing = recent.filter((a) => !known.has(a)).length;
    if (listed.length === 0) why = "its list is empty";
    // A wallet made a moment ago may not be there yet; `recent` has it anyway.
    else if (missing > 3) why = `its list lacks ${missing} wallets of this week`;
  } catch (e) {
    why = e.message;
  }
  if (why !== null) {
    source = "the live sponsor's transactions on Horizon";
    warnings.push(
      `stellar.expert's list of wallets cannot be used (${why}); wallets older than a week that ` +
        "another account paid for may be missing",
    );
    listed.push(...(await net.walletsFromSponsor(d.factory, d.sponsor, d.passphrase)));
  }
  return { accounts: await net.onRecord(d.factory, [...new Set([...listed, ...recent])]), source };
}

/** The transfers in the ledgers of the captures, from the token's own events. */
async function paymentsFor(net, token, captures) {
  const payers = new Map();
  for (const c of captures) {
    if (!payers.has(c.ledger)) payers.set(c.ledger, new Set());
    payers.get(c.ledger).add(c.account);
  }
  const out = [];
  for (const [ledger, accounts] of payers) {
    const list = [...accounts];
    // A filter takes five topic patterns.
    for (let i = 0; i < list.length; i += 5) {
      const topics = list.slice(i, i + 5).map((a) => [sym("transfer"), addr(a), null, null]);
      out.push(...(await net.events([token], topics, ledger, ledger)));
    }
  }
  return out.map((e) => ({
    tx: e.tx,
    from: e.topic[1],
    to: e.topic[2],
    amount: amountOf(e.body),
  }));
}

/** One look at everything. Throws `Unreachable` when a service it cannot do without is silent. */
export async function look(net, d, only = []) {
  const warnings = [];
  const facts = [];
  const { from, to } = await net.window();
  const names = Object.keys(d.shared);
  const codes = await net.wasmOf(names.map((n) => d.shared[n].contract));
  const found = Object.fromEntries(names.map((n, i) => [n, codes[i]]));
  if (to < LEDGER_FLOOR && (found.policy === null || found.factory === null)) {
    warnings.push(`testnet was reset (ledger ${to}) and Arrha is not back: there are no holds`);
    return { findings: [], warnings, facts };
  }
  const findings = judgeCode(found, Object.fromEntries(names.map((n) => [n, d.shared[n].wasm])));
  facts.push(`code: ${names.length} shared contracts compared`);

  const all = await net.events([d.policy, d.factory], null, from, to);
  const events = all.filter((e) => e.topic[0] === "arrha").map(policyEvent);
  const recent = events.filter((e) => e.name === "account_deployed").map((e) => e.account);
  const list =
    only.length > 0
      ? { accounts: only, source: "the command line" }
      : await findWallets(net, d, recent, warnings);
  const wallets = await net.wallets(list.accounts, d.policy, d.token);
  facts.push(`wallets: ${wallets.size}, listed by ${list.source}`);
  if (wallets.size === 0) {
    // Right after a reset there are none yet; at any other time the lists are wrong.
    if (to >= LEDGER_FLOOR) throw new Error("no wallet of the factory was found");
    warnings.push("no wallet of the factory was found");
  }

  let held = 0n;
  let open = 0;
  let stored = 0;
  for (const w of wallets.values()) {
    if ((w.balance?.amount ?? 0n) < heldTotal(w) && w.balance?.clawback === true) {
      const taken = await net.events(
        [d.token],
        [[sym("clawback"), addr(w.account), null]],
        from,
        to,
      );
      w.clawedBack = taken.reduce((sum, e) => sum + amountOf(e.body), 0n);
    }
    const r = judgeWallet(w, d);
    findings.push(...r.findings);
    warnings.push(...r.warnings);
    held += r.held;
    stored += w.holds.size;
    if (r.held > 0n) open++;
  }
  facts.push(`holds: ${stored} on record, ${money(held)} held now in ${open} wallets`);

  const captures = events.filter((e) => e.name === "hold_captured" && wallets.has(e.account));
  const payments = await paymentsFor(net, d.token, captures);
  const past = judgeEvents(events, payments, wallets);
  findings.push(...past.findings);
  const days = ((to - from) / 17_280).toFixed(1);
  facts.push(
    `events: ${events.filter((e) => wallets.has(e.account)).length} of these wallets in ${days} days, ` +
      `${past.captures} charges matched against payments` +
      (past.partly > 0 ? `, ${past.partly} without a known expiry` : ""),
  );

  if (d.issuer) {
    try {
      findings.push(...judgeIssuer(await net.issuerFlags(d.issuer)));
      facts.push("issuer: settings compared");
    } catch (e) {
      // 404: after a reset Circle's account comes back days later (docs/RUNBOOK.md).
      if (!(e instanceof Unreachable) && e.status !== 404) throw e;
      warnings.push(`the USDC issuer's settings were not checked (${e.message})`);
    }
  }
  return { findings, warnings, facts };
}

/** Looks again before it calls something wrong; a silent service ends in a warning. */
export async function watch(net, d, only, waits) {
  for (let i = 0; ; i++) {
    let result;
    try {
      result = await look(net, d, only);
    } catch (e) {
      const silent = e instanceof Unreachable;
      result = silent
        ? { findings: [], warnings: [`not judged: ${e.message}`], facts: [] }
        : { findings: [{ check: "unread", text: e.message }], warnings: [], facts: [] };
      if (silent) return result;
    }
    if (result.findings.length === 0 || i >= waits.length) return result;
    await sleep(waits[i]);
  }
}

const anchor = (title) =>
  title
    .toLowerCase()
    .replace(/[^a-z0-9 -]/g, "")
    .replaceAll(" ", "-");

/** One line per check: the first three cases and how many more there are. */
export function report(findings) {
  const groups = Map.groupBy(findings, (f) => f.check);
  return [...groups]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([check, list]) => {
      const texts = [...new Set(list.map((f) => f.text))];
      const more = texts.length > 3 ? `; and ${texts.length - 3} more` : "";
      const title = SECTIONS[check];
      return {
        reason: `${check}: ${texts.slice(0, 3).join("; ")}${more}`,
        title,
        link: `${DOC}#${anchor(title)}`,
      };
    });
}

function print({ findings, warnings, facts }) {
  const alarms = report(findings);
  for (const f of facts) console.log(`ok    ${f}`);
  for (const w of warnings) console.log(`WARN  ${w}`);
  for (const f of findings) console.log(`ALARM ${f.check}: ${f.text}`);
  if (process.env.GITHUB_ACTIONS === "true") {
    for (const a of alarms)
      console.log(`::error title=Arrha hold watch::${a.reason}. Read: ${a.title}`);
    for (const w of warnings) console.log(`::warning title=Arrha hold watch::${w}`);
  } else {
    for (const a of alarms) console.log(`-> ${a.reason}. Read docs/OPERATIONS.md, "${a.title}"`);
  }
  if (alarms.length === 0 && facts.length > 0) console.log("The promise holds.");
  if (process.env.GITHUB_STEP_SUMMARY) {
    const lines = [
      "### Arrha hold watch\n",
      ...(alarms.length > 0
        ? alarms.map((a) => `**${a.reason}**. What to do: [${a.title}](${a.link})\n`)
        : [facts.length > 0 ? "The promise holds.\n" : "Nothing was judged.\n"]),
      ...warnings.map((w) => `- Warning: ${w}`),
      ...facts.map((f) => `- ${f}`),
    ];
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${lines.join("\n")}\n`);
  }
  process.exitCode = alarms.length > 0 ? 1 : 0;
}

async function main(args) {
  const values = (flag) => args.flatMap((a, i) => (a === flag ? [args[i + 1]] : []));
  if (args.includes("--test-alarm")) {
    const text = "this is a test of the alarm; nothing is wrong";
    print({ findings: [{ check: "test", text }], warnings: [], facts: [] });
    return;
  }
  const d = deployment();
  const [token] = values("--token");
  if (token) Object.assign(d, { token, issuer: null });
  const quick = args.includes("--quick");
  const net = new Testnet(quick ? { waits: [1_000] } : {});
  print(await watch(net, d, values("--wallet"), quick ? [] : [RETRY_MS]));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main(process.argv.slice(2));
}
