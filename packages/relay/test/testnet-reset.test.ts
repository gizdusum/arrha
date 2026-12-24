/**
 * Guards for a testnet reset (docs/sealed-fixes.md): the refill funds a sponsor that no longer
 * exists, and the TTL upkeep says that testnet was reset, with its own exit code. No network.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { afterEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { Keypair, Networks } from "@stellar/stellar-sdk";
import { refill } from "../../../deploy/app/sponsor-refill.mjs";
import {
  DEFAULT_MAX_XLM,
  DEFAULT_POLICY_DAYS,
  RESET_EXIT_CODE,
  testnetWasReset,
} from "../scripts/testnet-reset.ts";

const helper = (path: string) => new URL(path, import.meta.url).href;
const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
/** Answers every request from `answer`, and records the addresses asked for. */
function stubFetch(answer: (url: URL) => Response): string[] {
  const asked: string[] = [];
  globalThis.fetch = (input) => {
    const url = new URL(input instanceof Request ? input.url : input);
    asked.push(url.href);
    return Promise.resolve(answer(url));
  };
  return asked;
}

describe("sealed: the sponsor refill after a testnet reset", () => {
  const sponsor = Keypair.random().publicKey();
  const account = (xlm: string) =>
    json({ sequence: "1", balances: [{ asset_type: "native", balance: xlm }] });

  it("a sponsor that does not exist (404) is funded by Friendbot", async () => {
    let funded = false;
    const asked = stubFetch((url) => {
      if (url.host === "friendbot.stellar.org") {
        assert.equal(url.searchParams.get("addr"), sponsor);
        funded = true;
        return json({});
      }
      if (url.pathname === `/accounts/${sponsor}`)
        return funded ? account("250000.0") : json({ status: 404 }, 404);
      return json({ network_passphrase: Networks.TESTNET });
    });
    assert.equal(await refill(sponsor), 0);
    assert.equal(asked.filter((u) => u.includes("friendbot")).length, 1);
  });

  it("an outage (503) is not taken for a missing account", async () => {
    const asked = stubFetch((url) =>
      url.pathname.startsWith("/accounts/")
        ? json({}, 503)
        : json({ network_passphrase: Networks.TESTNET }),
    );
    await assert.rejects(refill(sponsor), /answered 503/);
    assert.ok(!asked.some((u) => u.includes("friendbot")));
  });

  it("nothing is asked of Friendbot on another network", async () => {
    const asked = stubFetch(() => json({ network_passphrase: Networks.PUBLIC }));
    await assert.rejects(refill(sponsor), /not testnet/);
    assert.equal(asked.length, 1);
  });
});

describe("sealed: the TTL upkeep after a testnet reset", () => {
  it("only a missing deploy transaction is a reset; an outage is an error", async () => {
    stubFetch(() => json({}));
    assert.equal(await testnetWasReset("https://h.example"), false);
    stubFetch(() => json({}, 404));
    assert.equal(await testnetWasReset("https://h.example"), true);
    stubFetch(() => json({}, 503));
    await assert.rejects(testnetWasReset("https://h.example"), /cannot tell/);
  });

  it("keeps the policy about 180 days ahead and may spend 100 XLM on it", () => {
    assert.equal(DEFAULT_POLICY_DAYS, 180);
    assert.equal(DEFAULT_MAX_XLM, 100);
  });

  /** Runs the real script against a testnet where no contract exists. */
  function run(horizonStatus: number) {
    return spawnSync(
      process.execPath,
      [
        ...["--experimental-strip-types", "--no-warnings"],
        ...["--import", helper("./helpers/no-contracts.ts")],
        ...[fileURLToPath(helper("../scripts/ttl-extend.ts")), "--send"],
      ],
      {
        encoding: "utf8",
        env: {
          PATH: process.env.PATH,
          HOME: "/nonexistent",
          HORIZON_STATUS: String(horizonStatus),
          ARRHA_SPONSOR_SECRET: Keypair.random().secret(),
        },
      },
    );
  }

  it("the script says that testnet was reset, and exits 3", () => {
    const r = run(404);
    assert.match(r.stderr, /^ttl-extend: testnet was reset, run testnet:recover/);
    assert.equal(r.status, RESET_EXIT_CODE);
  });

  it("a missing contract without a reset stays an ordinary failure", () => {
    const r = run(200);
    assert.match(r.stderr, /no contract instance/);
    assert.equal(r.status, 1);
  });
});
