#!/usr/bin/env node
/**
 * Is the live Arrha testnet service well? Public data only: no secret, no login, no dependency.
 * .github/workflows/live-check.yml runs it every 3 hours; a failing run makes GitHub mail the
 * repository owner. Each check is tried 4 times over about 4 minutes before it counts as failed.
 *
 *   node scripts/live-check/live-check.mjs            all checks
 *   node scripts/live-check/live-check.mjs --quick    one try each, for a look by hand
 *   node scripts/live-check/live-check.mjs --weekly   announced testnet resets, repository activity
 *   node scripts/live-check/live-check.mjs --test-alarm   fails on purpose, to test the mail
 *
 * Exit 1 when something needs a person; the reason names a section of docs/OPERATIONS.md.
 */
import { Buffer } from "node:buffer";
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import process from "node:process";
import { setTimeout as sleep } from "node:timers/promises";
import { connect } from "node:tls";
import { pathToFileURL } from "node:url";

export const SITE = "https://arrha.app";
const RPC = "https://soroban-testnet.stellar.org";
const HORIZON = "https://horizon-testnet.stellar.org";
const NETWORKS_PAGE = "https://developers.stellar.org/docs/networks";
const DOC = "https://github.com/gizdusum/arrha/blob/main/docs/OPERATIONS.md";

// Public testnet ids (deploy/app/build.env, docs/testnet.md). live-check.test.mjs fails when
// they no longer match build.env.
export const CONTRACTS = {
  policy: "CDO56TTNYVURFM4VZB2ASQHKHXYGGVUC7LNPSCNRNFPZMLH54XTHST3V",
  factory: "CAZIOK6IKD7X6CAIHIDUGI5DLCW44ZKKRNIRI2Q3UVRCC7O4M54UPJID",
  verifier: "CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F",
  USDC: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
};
export const WALLET_WASM = "c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1";
const SPONSOR = "GAEVWSXKHOPGTNRFDXFBSTRB7IZOIO7KNZHVXWQ4HHRDN44I3TSR5PHG";

const LEDGERS_PER_DAY = 17_280;
const TTL_DAYS = 14;
const CERT_DAYS = 21; // certbot renews at 30 days left
const SPONSOR_XLM = 100_000; // the server refills it below 200,000
const STATUS_MINUTES = 90; // written every 15 minutes
/**
 * Testnet was past this ledger on 25 Dec 2026. A reset starts again from 1, so a lower number means
 * that there was one; it stays lower for about a year, also after Arrha is back (docs/RUNBOOK.md).
 */
export const LEDGER_FLOOR = 6_400_000;
const QUIET_DAYS = 40; // GitHub stops schedules after 60 days without repository activity

/** Section of docs/OPERATIONS.md for each kind of alarm (the test checks that they exist). */
export const SECTIONS = {
  site: "The site or the app does not answer",
  chain: "The app's testnet reads stand still",
  rpc: "Testnet itself does not answer",
  reset: "Testnet was reset",
  ttl: "A contract is close to archival",
  sponsor: "The sponsor is low",
  cert: "The certificate was not renewed",
  status: "The server's status file reports a problem",
  announced: "A testnet reset is announced",
  quiet: "GitHub is about to stop the alarm",
  test: "Testing the alarm",
};

/** An alarm: one plain line and the section to read. Any other error counts for its check. */
export class Alarm extends Error {
  constructor(section, message) {
    super(message);
    this.section = section;
  }
}

// --- Ledger keys, by hand: only two shapes are needed, so no SDK and no install step. -----------

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** A C... address to its 32 bytes. A typo changes the key, and the check then says "missing". */
export function contractBytes(id) {
  let bits = "";
  for (const c of id) bits += Math.max(0, B32.indexOf(c)).toString(2).padStart(5, "0");
  return Buffer.from((bits.match(/.{8}/g) ?? []).map((x) => parseInt(x, 2))).subarray(1, 33);
}

const u32 = (...n) => {
  const b = Buffer.alloc(4 * n.length);
  n.forEach((v, i) => b.writeUInt32BE(v, 4 * i));
  return b;
};

/** LedgerKey of a contract's instance: CONTRACT_DATA, contract address, instance key, persistent. */
export const instanceKey = (id) =>
  Buffer.concat([u32(6, 1), contractBytes(id), u32(20, 1)]).toString("base64");
/** LedgerKey of a wasm: CONTRACT_CODE and its hash. */
export const codeKey = (hash) =>
  Buffer.concat([u32(7), Buffer.from(hash, "hex")]).toString("base64");

/** The wasm hash in an instance entry; null for a built-in contract such as the USDC SAC. */
export function wasmHash(entryXdr) {
  const b = Buffer.from(entryXdr, "base64");
  // type, ext, address type, 32 bytes, key, durability, then the value: instance (19), executable.
  if (b.length < 60 || b.readUInt32BE(0) !== 6 || b.readUInt32BE(52) !== 19) {
    throw new Error("unexpected contract instance entry");
  }
  return b.readUInt32BE(56) === 0 ? b.subarray(60, 92).toString("hex") : null;
}

// --- Reading ------------------------------------------------------------------------------------

async function get(url, init) {
  const r = await fetch(url, { redirect: "follow", ...init, signal: AbortSignal.timeout(20_000) });
  if (!r.ok) throw new Error(`${url} answered ${r.status}`);
  return r;
}

async function rpc(method, params) {
  try {
    const r = await get(RPC, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
    const { result, error } = await r.json();
    if (!result) throw new Error(error?.message ?? "no result");
    return result;
  } catch (e) {
    throw new Alarm("rpc", `the public testnet RPC does not answer (${e.message})`);
  }
}

const latestLedger = async () => (await rpc("getLatestLedger")).sequence;

/** @param missing names of the Arrha contracts that testnet does not have */
export function judgeReset(latest, missing) {
  if (latest >= LEDGER_FLOOR) return `testnet is at ledger ${latest}`;
  if (missing.length > 0) {
    throw new Alarm("reset", `testnet was reset (ledger ${latest}): no ${missing.join(", no ")}`);
  }
  return `testnet was reset and Arrha is back (ledger ${latest})`;
}

/** @param entries name and last live ledger, null when the entry is gone */
export function judgeTtl(entries, latest) {
  const days = (e) => (e.liveUntil === null ? -1 : (e.liveUntil - latest) / LEDGERS_PER_DAY);
  const lowest = [...entries].sort((a, b) => days(a) - days(b));
  // After a reset only Circle can bring its USDC contract back, in days: worth a line, not a mail
  // every 3 hours.
  const waiting = (e) => e.name === "USDC" && e.liveUntil === null && latest < LEDGER_FLOOR;
  const bad = lowest.filter((e) => days(e) < TTL_DAYS && !waiting(e));
  const text = (e) =>
    `${e.name} ${e.liveUntil === null || days(e) < 0 ? "archived or missing" : `${days(e).toFixed(1)} days`}`;
  if (bad.length > 0) throw new Alarm("ttl", `little or no TTL left: ${bad.map(text).join(", ")}`);
  if (lowest.some(waiting)) return "WARNING: Circle's test USDC is not back after the reset yet";
  return `lowest TTL: ${text(lowest[0])} (${entries.length} entries read)`;
}

/** @param body what /ops/status.json answered */
export function judgeStatus(body, now) {
  const age = (now - Date.parse(body?.time)) / 60_000;
  if (!Number.isFinite(age) || typeof body.checks !== "object" || body.checks === null) {
    throw new Alarm("status", "the server's status file cannot be read");
  }
  if (age > STATUS_MINUTES) {
    throw new Alarm("status", `the server's status file is ${Math.round(age)} minutes old`);
  }
  const bad = Object.entries(body.checks).filter(([, ok]) => ok !== true);
  if (bad.length > 0 || body.ok !== true) {
    throw new Alarm("status", `the server reports: ${bad.map(([k]) => k).join(", ") || "not ok"}`);
  }
  const seen = Object.keys(body.checks).join(", ");
  if (!("relay" in body.checks)) {
    return `WARNING: all well (${seen}), but the installed app cannot tell whether its fee sponsor works`;
  }
  return `the server reports all well (${seen})`;
}

/** @param body what /api/chain/contracts answered; the app keeps an answer for 5 minutes */
export function judgeChain(body, latest) {
  if (body?.ok !== true) throw new Alarm("chain", "the app cannot read testnet");
  const behind = latest - body.latestLedger;
  if (!(behind < 720))
    throw new Alarm("chain", `the app's testnet reads are ${behind} ledgers old`);
  return `the app reads testnet (${Math.max(0, behind)} ledgers behind)`;
}

function certificateDays(host) {
  // Only the date is read here, also of a certificate that has already run out; the `site` check
  // is the one that refuses a bad certificate.
  const options = { host, port: 443, servername: host, timeout: 20_000, rejectUnauthorized: false };
  return new Promise((resolve, reject) => {
    const socket = connect(options, () => {
      const until = Date.parse(socket.getPeerCertificate().valid_to);
      socket.end();
      resolve((until - Date.now()) / 86_400_000);
    });
    socket.on("timeout", () => socket.destroy(new Error("TLS timeout")));
    socket.on("error", reject);
  });
}

const checks = {
  site: async () => {
    for (const path of ["/", "/beta"]) await get(`${SITE}${path}`);
    return "the landing and the beta door answer";
  },
  chain: async () => {
    const latest = await latestLedger();
    return judgeChain(await (await get(`${SITE}/api/chain/contracts`)).json(), latest);
  },
  reset: async () => {
    const latest = await latestLedger();
    if (latest >= LEDGER_FLOOR) return judgeReset(latest, []);
    const names = ["policy", "factory"];
    const { entries } = await rpc("getLedgerEntries", {
      keys: names.map((n) => instanceKey(CONTRACTS[n])),
    });
    const found = new Set((entries ?? []).map((e) => e.key));
    return judgeReset(
      latest,
      names.filter((n) => !found.has(instanceKey(CONTRACTS[n]))),
    );
  },
  ttl: async () => {
    const latest = await latestLedger();
    const names = new Map(Object.entries(CONTRACTS).map(([n, id]) => [instanceKey(id), n]));
    const read = async (keys) => {
      const { entries } = await rpc("getLedgerEntries", { keys });
      return new Map((entries ?? []).map((e) => [e.key, e]));
    };
    const found = await read([...names.keys()]);
    const list = [];
    const codes = new Map([[codeKey(WALLET_WASM), "wallet code"]]);
    for (const [key, name] of names) {
      const e = found.get(key);
      list.push({ name, liveUntil: e?.liveUntilLedgerSeq ?? null });
      const hash = e && wasmHash(e.xdr);
      if (hash) codes.set(codeKey(hash), `${name} code`);
    }
    const foundCodes = await read([...codes.keys()]);
    for (const [key, name] of codes) {
      list.push({ name, liveUntil: foundCodes.get(key)?.liveUntilLedgerSeq ?? null });
    }
    return judgeTtl(list, latest);
  },
  sponsor: async () => {
    let account;
    try {
      account = await (await get(`${HORIZON}/accounts/${SPONSOR}`)).json();
    } catch (e) {
      // 404 means the account is gone (a reset); anything else is Horizon's own trouble.
      throw new Alarm(e.message.endsWith("404") ? "sponsor" : "rpc", e.message);
    }
    const xlm = Number(account.balances.find((b) => b.asset_type === "native")?.balance ?? 0);
    if (!(xlm >= SPONSOR_XLM)) {
      throw new Alarm(
        "sponsor",
        `the sponsor has ${Math.floor(xlm)} test XLM, under ${SPONSOR_XLM}`,
      );
    }
    return `the sponsor has ${Math.floor(xlm)} test XLM`;
  },
  cert: async () => {
    const days = await certificateDays(new URL(SITE).host);
    if (!(days >= CERT_DAYS)) {
      throw new Alarm("cert", `the certificate has ${days.toFixed(0)} days left`);
    }
    return `the certificate has ${days.toFixed(0)} days left`;
  },
  status: async () => judgeStatus(await (await get(`${SITE}/ops/status.json`)).json(), Date.now()),
};

// --- Weekly -------------------------------------------------------------------------------------

const MONTHS =
  "January|February|March|April|May|June|July|August|September|October|November|December";

/**
 * What the networks page says about resets: `dates` are the days still to come that stand in a
 * sentence about a reset, `none` is true when it says that none is planned or announced.
 */
export function readResets(html, now) {
  const text = html
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<\/(p|li|td|tr|h\d|div)>/gi, ". ")
    .replace(/<[^>]*>/g, "")
    .replace(/&[a-z#0-9]+;/gi, " ")
    .replace(/\s+/g, " ");
  const about = text.split(/(?<=[.!?])\s+/).filter((s) => /\bresets?\b/i.test(s));
  const day = new RegExp(
    `(?:${MONTHS})\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+20\\d\\d|\\d{1,2}\\s+(?:${MONTHS})\\s+20\\d\\d|20\\d\\d-\\d\\d-\\d\\d`,
    "gi",
  );
  const dates = about
    .flatMap((s) => s.match(day) ?? [])
    .map((d) => Date.parse(`${d.replace(/(\d)(?:st|nd|rd|th)/i, "$1")} UTC`))
    .filter((t) => Number.isFinite(t) && t > now - 86_400_000)
    .map((t) => new Date(t).toISOString().slice(0, 10));
  const none = about.some((s) => /no (more )?resets|not (yet )?been announced/i.test(s));
  return { dates: [...new Set(dates)].sort(), none };
}

const weekly = {
  announced: async () => {
    let found;
    try {
      found = readResets(await (await get(NETWORKS_PAGE)).text(), Date.now());
    } catch (e) {
      return `WARNING: the networks page could not be read (${e.message}); look by hand: ${NETWORKS_PAGE}`;
    }
    if (found.dates.length > 0) {
      throw new Alarm("announced", `a testnet reset is announced for ${found.dates.join(", ")}`);
    }
    return found.none
      ? "no testnet reset is announced"
      : `WARNING: the networks page changed and could not be understood; look by hand: ${NETWORKS_PAGE}`;
  },
  quiet: () => {
    const time = execFileSync("git", ["log", "-1", "--format=%ct"], { encoding: "utf8" });
    const days = Math.floor((Date.now() / 1000 - Number(time)) / 86_400);
    if (days >= QUIET_DAYS) {
      throw new Alarm("quiet", `no commit for ${days} days; GitHub stops this alarm at 60`);
    }
    return `last commit ${days} days ago`;
  },
};

// --- Running ------------------------------------------------------------------------------------

/** Tries `check` until it passes; the last failure counts. */
export async function attempt(name, check, waits) {
  for (let i = 0; ; i++) {
    try {
      return { name, ok: true, text: await check() };
    } catch (e) {
      if (i < waits.length) {
        await sleep(waits[i]);
        continue;
      }
      const why = e.cause?.code ? `${e.message} (${e.cause.code})` : e.message;
      // No answer at all from arrha.app is one problem, whichever check met it.
      const silent = ["chain", "cert", "status"].includes(name) && !/answered \d/.test(e.message);
      const section = e instanceof Alarm ? e.section : silent ? "site" : name;
      return { name, ok: false, text: why, section };
    }
  }
}

const anchor = (title) =>
  title
    .toLowerCase()
    .replace(/[^a-z0-9 -]/g, "")
    .replaceAll(" ", "-");

/** What a reset explains by itself: missing contracts, an empty sponsor, reads that fail. */
const RESET_EXPLAINS = ["ttl", "sponsor", "chain"];

/** One line per section; a reset hides what it explains, and nothing else. */
export function report(results) {
  const failed = results.filter((r) => !r.ok);
  const reset = failed.some((r) => r.section === "reset");
  const own = failed.filter((r) => !reset || !RESET_EXPLAINS.includes(r.section));
  const seen = new Map(own.map((r) => [r.section, r]));
  return [...seen.values()].map((r) => ({
    reason: r.text,
    title: SECTIONS[r.section],
    link: `${DOC}#${anchor(SECTIONS[r.section])}`,
  }));
}

async function main(args) {
  if (args.includes("--test-alarm")) {
    checks.test = () => {
      throw new Alarm("test", "this is a test of the alarm; nothing is wrong");
    };
  }
  const list = Object.entries(args.includes("--weekly") ? weekly : checks);
  const waits = args.includes("--quick") ? [] : [15_000, 60_000, 150_000];
  const results = await Promise.all(
    list.map(([name, check]) => attempt(name, check, name === "test" ? [] : waits)),
  );
  const alarms = report(results);
  for (const r of results) console.log(`${r.ok ? "ok   " : "ALARM"} ${r.name}: ${r.text}`);

  const inActions = process.env.GITHUB_ACTIONS === "true";
  for (const a of alarms) {
    if (inActions) console.log(`::error title=Arrha live check::${a.reason}. Read: ${a.title}`);
    else console.log(`-> ${a.reason}. Read docs/OPERATIONS.md, "${a.title}"`);
  }
  if (inActions) {
    for (const r of results.filter((x) => x.ok && x.text.startsWith("WARNING"))) {
      console.log(`::warning title=Arrha live check::${r.text}`);
    }
  }
  if (process.env.GITHUB_STEP_SUMMARY) {
    const head = alarms.map((a) => `**${a.reason}**. What to do: [${a.title}](${a.link})\n`);
    const rows = results.map((r) => `| ${r.ok ? "ok" : "**alarm**"} | ${r.name} | ${r.text} |`);
    const table = ["| | Check | Result |", "| --- | --- | --- |", ...rows].join("\n");
    const top = alarms.length > 0 ? head.join("\n") : "All well.\n";
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Arrha live check\n\n${top}\n${table}\n`);
  }
  process.exitCode = alarms.length > 0 ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main(process.argv.slice(2));
}
