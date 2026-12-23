# Deployment

Arrha runs on **Stellar testnet only**. There is no mainnet deployment and no real funds. The
contracts are not audited.

## Contracts on testnet

Built from this repository and deployed on 24 Dec 2026, after the audit 4 fix (F1: one signature can
no longer add a hold and strip the policy from its rule). The deployed policy wasm is a fresh
`pnpm contracts:build` of this branch; both contracts were fetched back from testnet and their sha256
compared, 24 Dec 2026.

| Contract        | ID                                                         | Wasm hash (sha256)                                                 | Size (bytes) |
| --------------- | ---------------------------------------------------------- | ------------------------------------------------------------------ | -----------: |
| `arrha-policy`  | `CDO56TTNYVURFM4VZB2ASQHKHXYGGVUC7LNPSCNRNFPZMLH54XTHST3V` | `356f330280768deff5765fecad3775b27e6323b421d3b583e78e893c7770d48f` |       27 423 |
| `arrha-factory` | `CAZIOK6IKD7X6CAIHIDUGI5DLCW44ZKKRNIRI2Q3UVRCC7O4M54UPJID` | `1179ee0f17667be798cb00841c3a04a1e4ae9a647638edf5ac2370b5c7904ca8` |        5 696 |

- **Policy:** upload tx `9c4f9f1d…a32f`, deploy tx `b77e452a…0d88`. One deployment serves every
  Arrha wallet; entries are keyed by account.
- **Factory:** the factory wasm did not change (uploaded 17 Dec, tx `573637bd…8eef`); a new
  instance was deployed for the new policy, deploy tx `04befd3e…7a47`. Its wallet wasm, policy and
  token are fixed at construction: Smart Account Kit 0.11.1 account wasm
  `c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1`, the policy above, and
  Circle testnet USDC.
- **Toolchain:** Rust 1.100.1, `wasm32v1-none`, Stellar CLI 30.0.1, soroban-sdk 28.0.0,
  stellar-accounts 0.8.0.
- Neither contract has an admin or an upgrade entry point.

Full transaction hashes, superseded deployments (which must not be used) and the worst-case CPU
budget: [`docs/testnet.md`](docs/testnet.md).

**Superseded on 24 Dec 2026:** policy `CAZ3BY4S…KTPCO` (wasm `e0005409…db50`) and factory
`CAAXCL6R…AEA4`, deployed 21 Dec. They have a Critical flaw (audit 4, F1): with one signature a payer
could plant an unguarded rule and later spend money held for another merchant, even after the
merchant had verified the hold. They must not be used. The contracts cannot be upgraded, so every
wallet from that factory keeps the flaw and a guest makes a new wallet.

**Superseded on 21 Dec 2026:** policy `CAU4OLZJ…II3FY` (wasm `48bd8427…8cda`) and factory
`CCDOAQUI…RH5B`, deployed 17 Dec. They have the F1 flaw and must not be used. Wallets made by the
old factory keep the old policy on their rule 0 and are not Arrha wallets for the new factory
(`verifyHold` gives `NOT_FACTORY_ACCOUNT`): a guest makes a new wallet.

### External contracts (not ours)

| What                               | ID                                                         |
| ---------------------------------- | ---------------------------------------------------------- |
| Circle testnet USDC (SAC)          | `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA` |
| USDC issuer                        | `GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5` |
| WebAuthn verifier (testnet)        | `CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F` |
| Reflector FX oracle (display only) | `CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W` |

### Rebuild and compare

```bash
pnpm contracts:build
sha256sum contracts/target/wasm32v1-none/release/arrha_policy.wasm contracts/target/wasm32v1-none/release/arrha_factory.wasm
```

The live hashes can also be read from testnet on the app's `/safety` page, which compares them
with this repository's builds.

## The hosted app

| Host                | What                                                                                  |
| ------------------- | ------------------------------------------------------------------------------------- |
| `arrha.app`         | The public site and the testnet beta (front desk and guest wallet behind a beta code) |
| `staging.arrha.app` | The same app for testing, behind HTTP basic auth                                      |

The app is one Node service (Next.js standalone build) with the fee sponsor and test faucet
mounted at `/api/relay` and `/api/faucet`, behind nginx on a single Linux server. Everything
Arrha uses on that server is its own: an `arrha` system user, files under `/srv/arrha` and
`/etc/arrha`, a service bound to localhost, and nginx names prefixed `arrha`.

How a release goes out:

1. **Build on the server.** `deploy/app/build.sh` builds one release folder named after its
   commit, with the public build settings from [`deploy/app/build.env`](deploy/app/build.env)
   (all `NEXT_PUBLIC_*` values, public by design).
2. **Switch.** A symlink points at the new release and systemd restarts the service
   ([`deploy/app/arrha-app.service`](deploy/app/arrha-app.service), hardened). The previous
   release stays on disk for a rollback.
3. **Check.** [`deploy/app/smoke.sh`](deploy/app/smoke.sh) checks that pages load and that the
   relay and faucet are configured. It spends nothing.
4. **Upkeep.** A daily systemd timer extends the TTL of the two contracts, with a hard cap on what
   one run may spend ([`deploy/app/arrha-ttl-extend.timer`](deploy/app/arrha-ttl-extend.timer)).

Run-time settings live only on the server, in a root-owned file outside the repository:
the testnet sponsor secret, relay limits and fee ceilings, the beta gate's signing key and its
codes, and the Fystack sandbox keys. [`deploy/app/app.env.example`](deploy/app/app.env.example)
lists every name with no value that matters. The sponsor is a testnet key made for the server
and funded with friendbot; it is never reused elsewhere.

Step-by-step instructions, including nginx, certificates, the beta access gate, updates,
rollback and removal: [`deploy/app/README.md`](deploy/app/README.md). The holding page and
waitlist: [`deploy/README.md`](deploy/README.md).

## Local

`pnpm demo` runs the same app on your machine against the same testnet contracts, with its own
sponsor key in `~/.arrha/testnet.env` (see the README's "How to run").
