/**
 * Loaded with `--import` before scripts/ttl-extend.ts: a testnet on which no contract exists.
 * HORIZON_STATUS is what Horizon answers about the policy's deploy transaction (404: a reset).
 */
import { rpc, xdr } from "@stellar/stellar-sdk";

const archival = xdr.LedgerEntryData.configSetting(
  xdr.ConfigSettingEntry.configSettingStateArchival(
    new xdr.StateArchivalSettings({
      ...{ maxEntryTtl: 3_110_400, minTemporaryTtl: 17_280, minPersistentTtl: 120_960 },
      ...{ persistentRentRateDenominator: 1n, tempRentRateDenominator: 1n },
      ...{ maxEntriesToArchive: 1, liveSorobanStateSizeWindowSampleSize: 1 },
      ...{ liveSorobanStateSizeWindowSamplePeriod: 1, evictionScanSize: 1 },
      startingEvictionScanLevel: 1,
    }),
  ),
);

rpc.Server.prototype.getLatestLedger = () =>
  Promise.resolve({ sequence: 1000 } as rpc.Api.GetLatestLedgerResponse);
rpc.Server.prototype.getLedgerEntries = (key: xdr.LedgerKey) =>
  Promise.resolve({
    latestLedger: 1000,
    entries: key.type === "configSetting" ? [{ key, val: archival }] : [],
  });
globalThis.fetch = () =>
  Promise.resolve(new Response("{}", { status: Number(process.env.HORIZON_STATUS) }));
