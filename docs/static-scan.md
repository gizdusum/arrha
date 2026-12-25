# Static scan of the contracts

Scan of 25 Dec 2026 of `contracts/` (`arrha-policy`, `arrha-factory` and the frozen spike), from
`contracts/Cargo.lock`, 221 crates. **These tools look at dependencies and licences. None of them
looks for flaws in Arrha's own logic**; that is the work of the tests
([test-coverage.md](test-coverage.md)) and of an external audit, which has not happened.

## Tools

| Tool               | Version      | Result                                                                                                                     |
| ------------------ | ------------ | -------------------------------------------------------------------------------------------------------------------------- |
| `cargo audit`      | 0.23.0       | 2 vulnerabilities, 11 warnings, triaged below. Advisory database `bc59f0e1a`, 24 Dec 2026                                  |
| `cargo deny`       | 0.22.3       | Passes with `contracts/deny.toml`: 12 advisories ignored by name, five licences allowed, crates.io only                    |
| `cargo clippy`     | Rust 1.100.1 | Clean with the project's lints: no `unwrap`, `expect` or `panic`, no unchecked arithmetic, no `unsafe`                     |
| Scout (CoinFabrik) | 0.3.19       | **No result yet.** It stopped before it looked at the contracts, on the development Mac and on GitHub, [see below](#scout) |

```bash
cargo install --locked cargo-audit cargo-deny
cd contracts
cargo audit
cargo deny --locked check
cargo clippy --all-targets --locked -- -D warnings
```

`cargo audit` ends with an error because of the two entries below. That is expected until the Soroban
test host moves on.

## Findings

The question asked of each: is it in the contract that runs on the network? The answer comes from
`cargo tree --target wasm32v1-none -e normal,no-proc-macro` for the two production crates.

| Advisory                                                             | Crate                    | In the wasm's dependencies? | Judgement                                                                                                                                                                                                                                           |
| -------------------------------------------------------------------- | ------------------------ | --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| RUSTSEC-2026-0387, timing differences                                | `crypto-bigint` 0.5.5    | No                          | Comes with `soroban-env-host`, which only runs the tests. No secret is handled there. **Not affected**                                                                                                                                              |
| RUSTSEC-2026-0620, wrong results with AVX-512                        | `curve25519-dalek` 4.1.3 | No                          | As above; also only on processors with AVX-512. **Not affected**                                                                                                                                                                                    |
| RUSTSEC-2026-0574, 0575, 0576, 0578, 0579, 0580, 0581, 0582, unsound | `heapless` 0.8.0         | **Yes**                     | Comes with `stellar-strkey` (under `soroban-sdk`) and `serde-json-core` (under OpenZeppelin's `stellar-accounts`). The faults are in its linked list, queues, maps and memory pools. Both crates use only its `String` and `Vec`. **Not reachable** |
| RUSTSEC-2026-0577, unsound                                           | `heapless` 0.8.0         | **Yes**                     | One of its cases is a `Vec` iterator, but it needs an element whose `Drop` panics. Here the elements are bytes, and a panic ends the contract call. **Not reachable**                                                                               |
| RUSTSEC-2026-0543, unmaintained                                      | `chrono` 0.4.46          | No                          | In the lockfile as an optional part of `serde_with`; not built at all. **Not affected**                                                                                                                                                             |
| RUSTSEC-2024-0436, unmaintained                                      | `paste` 1.0.15           | No                          | A macro used while building the test host. **Accepted**                                                                                                                                                                                             |

"Not reachable" for `heapless` rests on reading how the two crates use it, not on a proof about the
compiled wasm.

## Scout

The first run on GitHub (25 Dec 2026, run 51690233676) ended after a minute with
`Failed to build detector-helper`. It says nothing about Arrha's contracts: Scout had not read them.

Scout installs `dylint-link` at every start without a version or a lockfile, with the Rust 1.92 nightly
it is tied to. The image hides the error. The same step on the development Mac shows it:

```text
rustc 1.92.0-nightly is not supported by the following package:
  cargo-platform@0.3.5 requires rustc 1.97
```

`cargo-platform` 0.3.5 was published on 24 Dec 2026, after the image. The job now installs
`dylint-link` 6.3.0 with its own lockfile and tells cargo to choose crates that Rust 1.92 can build,
which the next tool Scout builds (the Dylint driver) needs too. Both steps fail without the correction
and pass with it on the Mac; the whole image has not been run with it. If that run fails for another
reason, Scout stays an open point for the audit, and no copy of it is maintained here.

## Plan

| What                                                                                                                                                                                                                    | When                                                                                 |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| No version is changed now: `soroban-sdk` 28 and `stellar-accounts` 0.8.0 are the ones the deployed wallet code was built with, and another `heapless` would change the deployed wasm for a fault that cannot be reached | decided                                                                              |
| Look again at `heapless`, `crypto-bigint` and `curve25519-dalek` when `soroban-sdk` moves                                                                                                                               | at the next contract version                                                         |
| `cargo deny` every week and when a lockfile changes, with `pnpm audit` for production packages, so that a new advisory is seen without a commit                                                                         | done 25 Dec 2026, `.github/workflows/scans.yml`                                      |
| Scout on Linux, findings added here: GitHub, Actions, Dependency scans, Run workflow (vendor's image 0.3.19, pinned by digest)                                                                                          | open: corrected after the first run, not run again yet; before an audit is asked for |
