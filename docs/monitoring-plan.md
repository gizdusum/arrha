# Monitoring plan

What is watched today, what is not, and what must be before anyone's real money is involved. How to
act on an alarm is in [OPERATIONS.md](OPERATIONS.md) and, for a testnet reset, in
[RUNBOOK.md](RUNBOOK.md); this page only says what is measured and why. State of 25 Dec 2026.

## What works today, on testnet

| Signal                                                                         | Alarm when                                                      | Who looks                       | How often       |
| ------------------------------------------------------------------------------ | --------------------------------------------------------------- | ------------------------------- | --------------- |
| Landing page and beta door answer                                              | no answer, four tries                                           | GitHub, `live-check.yml`        | 3 hours         |
| The app's own testnet reads                                                    | failing, or 720 ledgers behind (about an hour)                  | GitHub                          | 3 hours         |
| Testnet itself                                                                 | the RPC does not answer, or the ledger number says it was reset | GitHub                          | 3 hours         |
| Time to live of policy, factory, verifier, USDC and their code                 | under 14 days                                                   | GitHub                          | 3 hours         |
| The sponsor's balance                                                          | under 100,000 test XLM                                          | GitHub                          | 3 hours         |
| The certificate of `arrha.app`                                                 | under 21 days                                                   | GitHub                          | 3 hours         |
| Services, timers, upkeep, refill, disk, backups                                | any of them failed, or the server's report is 90 minutes old    | the server writes, GitHub reads | 15 min, 3 hours |
| Testnet resets announced; the repository gone quiet                            | a date is found; 40 days without a commit                       | GitHub                          | Mondays         |
| Fees against their ceilings                                                    | above 60 %                                                      | a person, `pnpm check:fees`     | each deployment |
| Known advisories in the locked dependencies ([static-scan.md](static-scan.md)) | a new one, production npm high or worse                         | GitHub, `scans.yml`             | weekly          |
| **The holds themselves, H1 to H7 below**                                       | a promise is broken, on two looks a minute apart                | GitHub, `hold-watch.yml`        | 6 hours         |

An alarm is a mail from GitHub to one person. That is enough for a testnet demo and not for money:
a fault can last hours unseen, and nobody is on call. The live check and the hold watch need no
secret and install nothing, so anyone can run them.

The relay writes one JSON line for each refusal, with its reason, to the server's journal. Nobody
counts those lines yet.

## The holds themselves

The live check asks whether the service is up. `scripts/hold-watch` asks whether **the promise
holds**, for every wallet of the current factory. It needs only public chain data, so it runs away
from the server. Built on 25 Dec 2026, for testnet.

| #   | Check                                                                                                 | Threat     | Severity |
| --- | ----------------------------------------------------------------------------------------------------- | ---------- | -------- |
| H1  | For every wallet of the factory: USDC balance at least `held_total`                                   | T3, T4, D6 | Critical |
| H2  | Each `hold_captured` has a USDC `transfer` of the same amount to the same merchant in its transaction | R2, E1     | High     |
| H3  | For every hold: transfers to the merchant at most the amount in `hold_created`, none after its expiry | T1         | Critical |
| H4  | Every wallet has rule 0 with the guard, and no rule that is not a recorded hold                       | T2         | Critical |
| H5  | No `guard_removed` event, ever                                                                        | T2         | Critical |
| H6  | The wasm of policy, factory and wallets is the published one                                          | T5         | Critical |
| H7  | The USDC issuer's flags are unchanged; no wallet with an open hold is frozen                          | D6         | High     |

H1, H3 and H4 are the contract tests' invariants asked of the live ledger. A Critical one that fails
means that a merchant may not be paid: that is a flaw in the contracts until proven otherwise.

- **Present state, judged in full on each run:** H1, H4, H6, H7, and the charged amount in each hold's
  record (H3). Held is counted as the policy counts it: an expired, released or fully charged hold
  holds nothing. Money the issuer clawed back is a warning, not a breach.
- **History, as far back as the RPC keeps events, about 7 days:** H2, H5 and the rest of H3. With a run
  every 6 hours each event is seen about 28 times. Nothing is stored: a gap of more than 7 days in the
  schedule stays unchecked.
- **Not alarmed:** a service that does not answer (a warning in the run). The list of wallets comes
  from stellar.expert; the fallback misses some older wallets
  ([OPERATIONS.md](OPERATIONS.md#the-hold-watch)).
- **Shown:** each fault is planted in recorded testnet answers in the tests. No fault was planted on
  testnet itself.

## What is missing: the service

| #   | Check                                                            | Threat | Severity |
| --- | ---------------------------------------------------------------- | ------ | -------- |
| V1  | The day's fee and faucet budgets at 80 %                         | D1     | High     |
| V2  | Refusals by reason; a jump of `SIMULATION_ERROR` or of any limit | D1, E3 | Medium   |
| V3  | Captures and releases that fail while the hold is open           | D2     | High     |
| V4  | The sponsor account sends something the relay did not log        | I3     | Critical |
| V5  | The domain's expiry and its name servers                         | S5     | High     |
| V7  | Answers of a second RPC differ from the first                    | D5     | Medium   |

## Who is told, and how fast

Proposed for mainnet. None of it exists today.

| Severity | Told by                 | First look   | First step                                                                                                                                     |
| -------- | ----------------------- | ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Critical | phone call, both people | 30 minutes   | Stop **new** wallets and holds at the relay. Captures and releases go on: the merchants' money depends on them. Tell merchants with open holds |
| High     | phone message           | 4 hours      | The matching section of OPERATIONS.md                                                                                                          |
| Medium   | mail                    | the next day | A note, a fix, a test                                                                                                                          |

The contracts have no pause and no administrator, so "stop new holds" covers only what goes through
Arrha's own app and relay. The switch that stops them and lets captures pass is **not built**:
stopping the relay today stops both.

## Order of work

1. **Before a mainnet pilot:** H1 to H7 run on testnet (above); still open for them: faults planted on
   a live network, a history that does not end after 7 days, a second source for the list of wallets,
   and an alarm when they cannot be judged. Then V1, V3 and V4; the switch for new holds; a phone
   alarm; the two people named.
2. **With the pilot:** V2, V5, V7; each written procedure (contract flaw, leaked sponsor key,
   hijacked domain, RPC outage, fee spike) tried once, with the time it took written down.
3. **After it:** a public status page.

Gate 10 of [mainnet-readiness.md](mainnet-readiness.md) stays open until step 1 is done and shown.
