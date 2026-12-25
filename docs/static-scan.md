# Static scan of the contracts

Scan of 25 Dec 2026 of `contracts/` (`arrha-policy`, `arrha-factory` and the frozen spike), from
`contracts/Cargo.lock`, 221 crates. **Most of these tools look at dependencies and licences. Scout and
`clippy` read our code, but only for known patterns: neither understands what a hold must do**; that
is the work of the tests
([test-coverage.md](test-coverage.md)) and of an external audit, which has not happened.

## Tools

| Tool               | Version      | Result                                                                                                                                           |
| ------------------ | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `cargo audit`      | 0.23.0       | 2 vulnerabilities, 11 warnings, triaged below. Advisory database `bc59f0e1a`, 24 Dec 2026                                                        |
| `cargo deny`       | 0.22.3       | Passes with `contracts/deny.toml`: 12 advisories ignored by name, five licences allowed, crates.io only                                          |
| `cargo clippy`     | Rust 1.100.1 | Clean with the project's lints: no `unwrap`, `expect` or `panic`, no unchecked arithmetic, no `unsafe`                                           |
| Scout (CoinFabrik) | 0.3.19       | 0 critical, 6 medium and 5 enhancement in the two production contracts; none is a flaw, [each one below](#scout). 4 critical in the frozen spike |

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

First full result: 25 Dec 2026, [run 51694857485](https://github.com/gizdusum/arrha/actions/runs/51694857485),
commit `f53894f`, Scout 0.3.19 in the vendor's image.

| Crate           | Critical | Medium | Minor | Enhancement |
| --------------- | -------- | ------ | ----- | ----------- |
| `arrha-policy`  | 0        | 4      | 0     | 3           |
| `arrha-factory` | 0        | 2      | 0     | 2           |
| `arrha-spike`   | 4        | 1      | 0     | 2           |

Each finding was read against the code the same day. **None in the two production contracts is a flaw,
and no contract code was changed.** This was Arrha's own reading, not an external audit.
"Accepted" means that Scout describes the code correctly and we keep it, for the reason given.

Building that commit with `stellar contract build --locked` gave the two wasm files in
[`deploy/testnet/wasm`](../deploy/testnet/README.md) byte for byte (`356f3302…70d48f`,
`1179ee0f…904ca8`), so the code read here is the code that runs on testnet.

### arrha-policy

| Finding                                                 | Where            | Verdict         | Evidence                                                                                                                                                                                                                                                                                                                                                                       |
| ------------------------------------------------------- | ---------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Medium: vector operation without access control         | `storage.rs:181` | **False alarm** | `kept` is a new list in memory, a copy of the stored one without one id, so it only gets shorter. Reached only from `uninstall`, after `smart_account.require_auth()` (`contract.rs:67`). Tests `uninstall_hold_removes_record`, `stranger_cannot_uninstall`                                                                                                                   |
| Medium: dynamic type in persistent storage              | `storage.rs:206` | **Accepted**    | The list has one key per account and at most 14 ids. `set_hold_ids` is private and has two callers: `remove_hold`, which shortens the list, and `add_hold_id`, which refuses at 14 (`storage.rs:216`). Tests `hold_install_15th_rejected`, `fourteen_concurrent_holds_and_budget`, `fourteen_holds_budget_with_release_wasm`, and the random sequences of `lifecycle_model.rs` |
| Medium: vector operation without access control         | `storage.rs:219` | **False alarm** | The line after the check for 14. Reached only from `install`, after `smart_account.require_auth()` (`contract.rs:57`), and it writes under that same account's key. A stranger can fill only a list of their own; the merchant cannot add to the payer's. Test `stranger_cannot_install`                                                                                       |
| Medium: vector operation without access control         | `storage.rs:228` | **False alarm** | `out` is a list in memory that is returned or summed up, never stored. Anyone may read it through `get_holds` and `held_total`, on purpose; it is as long as the stored list, so at most 14                                                                                                                                                                                    |
| Enhancement: `release` changes storage without an event | `contract.rs:82` | **False alarm** | It publishes `hold_released` (`hold.rs:164`), one function deeper than Scout looks. That is the only place that sets `released`. Test `release_emits_event_and_frees`. See "Can a release be missed" below                                                                                                                                                                     |
| Enhancement: `assert` causes a panic                    | `storage.rs:16`  | **False alarm** | `const _: () = assert!(…)` is worked out by the compiler. If it were false there would be no wasm; nothing of it runs on the network                                                                                                                                                                                                                                           |
| Enhancement: newer Soroban SDK (30.1.0)                 | crate            | **Accepted**    | `soroban-sdk` 28 is what the deployed wallet code and `stellar-accounts` 0.8.0 are built with (`contracts/Cargo.toml`). A new version is a new wasm and a new address: it belongs to the next contract version, see [Plan](#plan)                                                                                                                                              |

Closed holds count towards the 14 until the payer removes their rules, so a payer can fill the list
and then open no new hold until one is removed. That limits only the payer's own account.

That nobody else can write is tested: without the account's authorization `install`, `uninstall` and
`enforce` are refused and everything the policy has stored stays as it was (`stranger_cannot_install`,
`stranger_cannot_uninstall`, `stranger_cannot_enforce`), and without the merchant's `release` is refused
(`release_needs_merchant_auth`). The three `stranger` tests were added after this triage; each fails
when its `require_auth()` is taken out.

**Can a release be missed?** Not for want of an event. The SDK's feed (`packages/sdk/src/feed.ts`) and
the app (`apps/web/src/lib/arrha/chain/reader.ts`) both read `hold_released`. Two other endings have no
event, by design: a hold that expires, because no transaction does that, and the removal of a closed
hold's record by the payer. The public RPC also keeps events for about 7 days only. So a watcher that
was away longer, or that needs expiry, must read the state with `get_hold`.

### arrha-factory

| Finding                                                | Where            | Verdict         | Evidence                                                                                                                                                                                                                                                                          |
| ------------------------------------------------------ | ---------------- | --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Medium: `signers` not validated in `deploy`            | `contract.rs:35` | **Accepted**    | The factory refuses an empty list itself (`contract.rs:36`, test `deploy_without_signers_is_refused`). The rest is refused by the wallet's constructor, and then nothing is recorded (tests in `src/test/signers.rs`). Which code may check a signature is not limited, see below |
| Medium: `signers` not validated in `account_address`   | `contract.rs:64` | **False alarm** | It only works out an address: no storage, no authorization. An address for a list that `deploy` refuses is never used                                                                                                                                                             |
| Enhancement: `deploy` changes storage without an event | `contract.rs:35` | **False alarm** | It publishes `account_deployed` (`contract.rs:50`). Test `deploy_emits_account_deployed`                                                                                                                                                                                          |
| Enhancement: newer Soroban SDK (30.1.0)                | crate            | **Accepted**    | As for `arrha-policy`                                                                                                                                                                                                                                                             |

What `deploy` does with bad signers, tested in `contracts/arrha-factory/src/test/signers.rs` against the
real wallet code in `contracts/fixtures` (`c514d35e…04b9e1`, the deployed one):

| Signers                                       | Result                          |
| --------------------------------------------- | ------------------------------- |
| None                                          | refused, by the factory         |
| The same address twice, or the same key twice | refused, by the wallet          |
| 15 signers                                    | deployed, the wallet's limit    |
| 16 signers                                    | refused, by the wallet          |
| Key data of 256 bytes, of 257 bytes           | deployed, refused by the wallet |
| A verifier that is not a contract             | refused                         |
| A verifier contract that is not ours          | **deployed and vouched for**    |

**A foreign verifier.** `is_arrha_account` says that the wallet runs the pinned code with the guard on
rule 0. It does not say that the owner's signature is checked by good code. A bad verifier puts only its
owner's free balance at risk: the guard still keeps held funds, and a capture needs the merchant's own
signature. The test `known_behaviour_foreign_verifier_is_accepted_and_vouched_for` pins this, so a
change would be noticed. While a wallet is being made its verifier is called before the guard is
installed; in a throwaway trial (not in the repository) it could neither install a policy record for the
wallet nor call the factory again. Arrha's relay
pays only for wallets with exactly one signer, a passkey on the pinned verifier (`WALLET_SIGNER` in
`packages/relay/src/allowlist.ts`).

**Taking or blocking somebody's address.** The address is made from the salt and all signers
(`contract.rs:78`, test `address_is_bound_to_salt_and_signers`), so nobody can put a wallet with other
signers there. Somebody who sees the deployment on its way can send the same one first. That makes the
same wallet, with the same signers and the guard, at their own cost, and the owner's own deployment then
fails (test `deploying_first_for_someone_else_gives_their_wallet`). One effect is outside the contract: the relay did not make that wallet, so its faucet may refuse
it test USDC. This follows from reading the relay's code and was not tried.

### The spike, frozen and not used

`contracts/spike` is the prototype of 17 Dec 2026, kept as evidence for
[spike-results.md](spike-results.md). The app, the relay and the SDK do not use it, and
[testnet.md](testnet.md) says that its old deployments must not be used, for a worse reason than any
finding here. Its code stays as it is.

| Finding                                    | Where        | Verdict                     | Evidence                                                                                                                                                                                  |
| ------------------------------------------ | ------------ | --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Critical: `total += authorized - captured` | `lib.rs:108` | **Accepted**                | Unchecked in the source, but the release build stops on overflow (below). Production: `checked_add` in `storage.rs:239`                                                                   |
| Critical: `balance - amount`               | `lib.rs:170` | **Accepted**                | As above. Production: `checked_sub` in `guard.rs:161`, and a negative amount is refused first                                                                                             |
| Critical: `captured + amount`              | `lib.rs:264` | **Accepted**                | As above. Without the overflow check a huge amount could pass this limit, so here the build setting matters. Production compares with what is left (`hold.rs:128`), which cannot overflow |
| Critical: `captured += amount`             | `lib.rs:267` | **Accepted**                | Runs only after line 264 has passed. Production: `checked_add` in `hold.rs:131`                                                                                                           |
| Medium: dynamic type in persistent storage | `lib.rs:337` | **Real, in the spike only** | Its list has no limit, and `uninstall` never takes an id out. Production has both (`storage.rs:173`, `storage.rs:216`)                                                                    |
| Enhancement: `release` without an event    | `lib.rs:374` | **Real, in the spike only** | It publishes none. Production does                                                                                                                                                        |
| Enhancement: newer Soroban SDK (30.1.0)    | crate        | **Accepted**                | Frozen                                                                                                                                                                                    |

**Which build has the overflow check off?** `contracts/Cargo.toml` line 49 turns it on for the release
profile, which `stellar contract build` uses for every contract. Line 65 turns it off under
`[profile.dev.package.soroban-env-host]`: only in development and test builds, and only for that one
crate, the simulated network the tests run in. Our own crates keep the check there too. No wasm is built
with line 65.

### The run before

The first run on GitHub (51690233676) ended with `Failed to build detector-helper` before it read any
contract: `cargo-platform` 0.3.5, published on 24 Dec 2026, needs a newer Rust than the one Scout is tied
to. The job now installs `dylint-link` 6.3.0 with its own lockfile and tells cargo to choose crates that
Rust 1.92 can build.

## Plan

| What                                                                                                                                                                                                                    | When                                                                                |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| No version is changed now: `soroban-sdk` 28 and `stellar-accounts` 0.8.0 are the ones the deployed wallet code was built with, and another `heapless` would change the deployed wasm for a fault that cannot be reached | decided                                                                             |
| Look again at `heapless`, `crypto-bigint` and `curve25519-dalek` when `soroban-sdk` moves                                                                                                                               | at the next contract version                                                        |
| `cargo deny` every week and when a lockfile changes, with `pnpm audit` for production packages, so that a new advisory is seen without a commit                                                                         | done 25 Dec 2026, `.github/workflows/scans.yml`                                     |
| Scout on Linux: GitHub, Actions, Dependency scans, Run workflow (vendor's image 0.3.19, pinned by digest)                                                                                                               | done 25 Dec 2026, findings above; again when a contract changes and before an audit |
