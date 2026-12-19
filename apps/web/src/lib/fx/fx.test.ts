import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { nativeToScVal, scValToNative, xdr } from "@stellar/stellar-sdk";
import {
  FX_MAX_AGE_S,
  type FxQuote,
  estimateLine,
  fxQuoteSchema,
  isStale,
  toMinorUnits,
} from "./quote.ts";
import {
  FX_RETRY_MS,
  FX_TTL_MS,
  REFLECTOR_TESTNET_FX,
  type FxSettings,
  type Simulate,
  fxSettings,
  makeFxSource,
  parseOracleAnswer,
  readReflector,
} from "./reflector.ts";

const NOW_S = 1_797_668_700;
const usdc = (whole: number): bigint => BigInt(whole) * 10_000_000n;

/** The answer Reflector's testnet FX oracle gave for EUR on 19 Dec 2026. */
const live: FxQuote = {
  currency: "EUR",
  price: "107040000000000",
  decimals: 14,
  timestampS: NOW_S,
  source: "reflector",
};

function priceData(price: bigint, timestamp: number): xdr.ScVal {
  return xdr.ScVal.scvMap([
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("price"),
      val: nativeToScVal(price, { type: "i128" }),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("timestamp"),
      val: nativeToScVal(timestamp, { type: "u64" }),
    }),
  ]);
}
const u32 = (n: number): xdr.ScVal => nativeToScVal(n, { type: "u32" });

const settings: FxSettings = { mode: "reflector", currency: "EUR", oracleId: REFLECTOR_TESTNET_FX };

/** A fake oracle answering with the given price data and counting calls. */
function fakeOracle(answer: () => xdr.ScVal) {
  const calls: string[] = [];
  const simulate: Simulate = (_id, fn) => {
    calls.push(fn);
    return Promise.resolve(fn === "decimals" ? u32(14) : answer());
  };
  return { simulate, calls };
}

describe("fx: scaling", () => {
  it("converts USDC to cents at the oracle price, rounding half up", () => {
    // 200 / 1.0704 = 186.846...
    assert.equal(toMinorUnits(usdc(200), live), 18685n);
    assert.equal(toMinorUnits(usdc(1), { ...live, price: "200000000000000" }), 50n);
    // 0.005 EUR rounds up to a cent.
    assert.equal(toMinorUnits(100_000n, { ...live, price: "100000000000000" }), 1n);
    assert.equal(toMinorUnits(49_999n, { ...live, price: "100000000000000" }), 0n);
  });

  it("handles other decimals and large amounts exactly", () => {
    assert.equal(toMinorUnits(usdc(1_000_000), { ...live, price: "108", decimals: 2 }), 92592593n);
  });

  it("prints a quiet estimate line, labelled by source", () => {
    assert.deepEqual(estimateLine(usdc(200), live), {
      value: "≈ €186.85",
      label: "Reflector, indicative",
    });
    const demo = estimateLine(usdc(200), { ...live, price: "108000000000000", source: "demo" });
    assert.deepEqual(demo, { value: "≈ €185.19", label: "demo rate, not live" });
    assert.equal(
      estimateLine(usdc(1234), { ...live, currency: "GBP", price: "125000000000000" })?.value,
      "≈ £987.20",
    );
  });

  it("shows nothing without a quote or for a zero amount", () => {
    assert.equal(estimateLine(usdc(200), null), null);
    assert.equal(estimateLine(0n, live), null);
  });

  it("the quote schema refuses zero, negative and non-integer prices", () => {
    assert.equal(fxQuoteSchema.safeParse(live).success, true);
    for (const price of ["0", "-1", "1.5", "01", ""])
      assert.equal(fxQuoteSchema.safeParse({ ...live, price }).success, false, price);
    assert.equal(fxQuoteSchema.safeParse({ ...live, currency: "TRY" }).success, false);
  });
});

describe("fx: staleness", () => {
  it("is judged on the server only: the line never reads the browser's clock", () => {
    // A quote the server let through renders the same whatever the client clock says, so a
    // phone running minutes behind or ahead cannot drop the line and break hydration.
    assert.equal(estimateLine.length, 2);
    const realNow = Date.now;
    try {
      for (const skewMs of [-15 * 60_000, -61_000, 0, 61_000, 16 * 60_000, 3_600_000]) {
        Date.now = () => NOW_S * 1000 + skewMs;
        assert.deepEqual(estimateLine(usdc(200), live), {
          value: "≈ €186.85",
          label: "Reflector, indicative",
        });
      }
    } finally {
      Date.now = realNow;
    }
  });

  it("is fresh up to the bound and stale after it", () => {
    assert.equal(isStale(live, NOW_S + FX_MAX_AGE_S), false);
    assert.equal(isStale(live, NOW_S + FX_MAX_AGE_S + 1), true);
  });

  it("treats a price from the future (beyond clock skew) as stale", () => {
    assert.equal(isStale(live, NOW_S - 60), false);
    assert.equal(isStale(live, NOW_S - 61), true);
  });
});

describe("fx: oracle answers", () => {
  it("parses decimals and Some(PriceData)", () => {
    assert.deepEqual(
      parseOracleAnswer("EUR", u32(14), priceData(107040000000000n, NOW_S), NOW_S),
      live,
    );
  });

  it("gives null for None, a zero price, bad decimals or an old record", () => {
    assert.equal(parseOracleAnswer("EUR", u32(14), xdr.ScVal.scvVoid(), NOW_S), null);
    assert.equal(parseOracleAnswer("EUR", u32(14), priceData(0n, NOW_S), NOW_S), null);
    assert.equal(parseOracleAnswer("EUR", u32(14), priceData(-5n, NOW_S), NOW_S), null);
    assert.equal(parseOracleAnswer("EUR", u32(99), priceData(1n, NOW_S), NOW_S), null);
    assert.equal(
      parseOracleAnswer("EUR", u32(14), priceData(1n, NOW_S - FX_MAX_AGE_S - 1), NOW_S),
      null,
    );
    assert.equal(
      parseOracleAnswer("EUR", xdr.ScVal.scvSymbol("x"), priceData(1n, NOW_S), NOW_S),
      null,
    );
  });

  it("asks lastprice for Asset::Other(currency)", async () => {
    const seen: string[] = [];
    const simulate: Simulate = (id, fn, args) => {
      assert.equal(id, REFLECTOR_TESTNET_FX);
      if (fn === "lastprice") {
        seen.push(JSON.stringify(args.map((a): unknown => scValToNative(a))));
        return Promise.resolve(priceData(107040000000000n, NOW_S));
      }
      return Promise.resolve(u32(14));
    };
    assert.deepEqual(await readReflector(settings, simulate, () => NOW_S), live);
    assert.deepEqual(seen, ['[["Other","EUR"]]']);
  });

  it("fails soft on an RPC error", async () => {
    const simulate: Simulate = () => Promise.reject(new Error("rpc down"));
    assert.equal(await readReflector(settings, simulate, () => NOW_S), null);
  });

  it("fails soft on a timeout", async () => {
    const simulate: Simulate = () => new Promise(() => undefined);
    const started = Date.now();
    assert.equal(await readReflector(settings, simulate, () => NOW_S, 50), null);
    assert.ok(Date.now() - started < 1_000);
  });
});

describe("fx: cached source", () => {
  it("reuses a good price for the TTL, then reads again", async () => {
    let now = NOW_S * 1000;
    const oracle = fakeOracle(() => priceData(107040000000000n, Math.floor(now / 1000)));
    const get = makeFxSource(settings, oracle.simulate, () => now);
    await Promise.all([get(), get(), get()]);
    assert.equal(oracle.calls.filter((c) => c === "lastprice").length, 1, "one read in flight");
    now += FX_TTL_MS - 1;
    await get();
    assert.equal(oracle.calls.filter((c) => c === "lastprice").length, 1);
    now += 1;
    await get();
    assert.equal(oracle.calls.filter((c) => c === "lastprice").length, 2);
  });

  it("drops a cached price that turned stale before the TTL ran out", async () => {
    let now = NOW_S * 1000;
    // The oracle stopped updating: its record is almost at the bound already.
    const oracle = fakeOracle(() => priceData(107040000000000n, NOW_S - FX_MAX_AGE_S + 10));
    const get = makeFxSource(settings, oracle.simulate, () => now);
    assert.notEqual(await get(), null);
    now += 11_000;
    assert.equal(await get(), null);
  });

  it("retries a failure only after the retry delay", async () => {
    let now = NOW_S * 1000;
    let calls = 0;
    const simulate: Simulate = () => {
      calls += 1;
      return Promise.reject(new Error("rpc down"));
    };
    const get = makeFxSource(settings, simulate, () => now);
    assert.equal(await get(), null);
    const first = calls;
    now += FX_RETRY_MS - 1;
    assert.equal(await get(), null);
    assert.equal(calls, first);
    now += 1;
    await get();
    assert.ok(calls > first);
  });

  it("demo mode returns the fixed, labelled rate without touching the network", async () => {
    const simulate: Simulate = () => Promise.reject(new Error("must not be called"));
    const get = makeFxSource({ ...settings, mode: "demo" }, simulate, () => NOW_S * 1000);
    const quote = await get();
    assert.equal(quote?.source, "demo");
    assert.deepEqual(estimateLine(usdc(200), quote), {
      value: "≈ €185.19",
      label: "demo rate, not live",
    });
  });

  it("off mode returns nothing", async () => {
    const simulate: Simulate = () => Promise.reject(new Error("must not be called"));
    assert.equal(await makeFxSource({ ...settings, mode: "off" }, simulate)(), null);
  });
});

describe("fx: settings", () => {
  it("defaults to EUR on Reflector's testnet FX oracle", () => {
    assert.deepEqual(fxSettings({}), settings);
  });

  it("takes a supported currency and mode from env", () => {
    assert.deepEqual(fxSettings({ ARRHA_FX_CURRENCY: "GBP", ARRHA_FX_MODE: "demo" }), {
      ...settings,
      currency: "GBP",
      mode: "demo",
    });
  });

  it("turns off on an unsupported currency or a bad contract id", () => {
    assert.equal(fxSettings({ ARRHA_FX_CURRENCY: "TRY" }).mode, "off");
    assert.equal(fxSettings({ ARRHA_FX_ORACLE_ID: "nope" }).mode, "off");
    assert.equal(fxSettings({ ARRHA_FX_MODE: "live" }).mode, "off");
  });
});
