# Arrha documentation

Arrha brings card-style holds (authorize, capture, release, expiry) to USDC on Stellar testnet.
Start with the [README](../README.md); this page lists everything else.

## Understand it

| Document                                                 | What it covers                                                         |
| -------------------------------------------------------- | ---------------------------------------------------------------------- |
| [Hold Protocol specification](scf/hold-protocol-spec.md) | Roles, lifecycle, contract interface, events and the merchant's checks |
| [Threat model](threat-model.md)                          | Assets, actors, invariants and the tests that prove each one           |
| [STRIDE threat model](threat-model-stride.md)            | Data flow, trust boundaries and every threat with its state            |
| [Limitations](LIMITATIONS.md)                            | Everything unfinished, mocked or known to be weak                      |
| [Spike results](spike-results.md)                        | The week-one experiments that led to the policy design                 |

## Check it

| Document                                        | What it covers                                                         |
| ----------------------------------------------- | ---------------------------------------------------------------------- |
| [Testnet deployment](testnet.md)                | Contract IDs, wasm hashes, every recorded run and its transactions     |
| [Evidence kept](evidence/README.md)             | A copy of every cited testnet transaction, for when testnet is reset   |
| [Adversarial test coverage](test-coverage.md)   | Each required attack case mapped to the exact tests                    |
| [Mainnet readiness](mainnet-readiness.md)       | Not ready: the gates before any mainnet deployment, each with evidence |
| [Static scan](static-scan.md)                   | What the scanning tools say about the contracts, triaged               |
| [Submission readiness](submission-readiness.md) | A clean-clone run of "How to run" and the pre-public sweep             |
| [Quality report](quality-report.md)             | The state of every merge gate                                          |
| [Scroll performance](performance.md)            | Frame-time measurements of the public site                             |

## Build with it

| Document                                  | What it covers                                                       |
| ----------------------------------------- | -------------------------------------------------------------------- |
| [Merchant SDK](../packages/sdk/README.md) | Quickstart: `verifyHold`, capture, release, errors                   |
| [Relay](../packages/relay/README.md)      | The fail-closed fee sponsor and test faucet, its limits and refusals |
| [Contracts](../contracts/README.md)       | Building and testing `arrha-policy` and `arrha-factory`              |
| [Web app](../apps/web/README.md)          | The Next.js app: landing, front desk, guest wallet                   |
| [Fystack settlement](fystack.md)          | Sending captured USDC on to a Fystack custody wallet (sandbox)       |
| [Engineering standards](ENGINEERING.md)   | Project rules, merge gates and coding standards                      |

## Run and operate it

| Document                                         | What it covers                                         |
| ------------------------------------------------ | ------------------------------------------------------ |
| [Deployment](../DEPLOYMENT.md)                   | Testnet contracts and how the hosted app is deployed   |
| [Runbook](RUNBOOK.md)                            | Testnet reset, rent spike, empty sponsor: what to do   |
| [App deployment steps](../deploy/app/README.md)  | Server setup, releases, the beta access gate, rollback |
| [Operations](OPERATIONS.md)                      | The alarm mail, backups, certificates, disk, reboot    |
| [Monitoring plan](monitoring-plan.md)            | What is watched today and what must be before mainnet  |
| [Holding page and waitlist](../deploy/README.md) | The arrha.app holding page and early-access waitlist   |
| [Holding page](../apps/holding/README.md)        | Building the static holding page                       |

## Brand and submissions

| Document                                                         | What it covers                                         |
| ---------------------------------------------------------------- | ------------------------------------------------------ |
| [Brand: Bosphorus night](brand.md)                               | Name, colours, type, Arri and wording rules            |
| [Demo video](demo-video.md)                                      | Plan and tooling for the submission video              |
| [Build Your Bridge submission](submissions/build-your-bridge.md) | The text as submitted on 20 Dec 2026, kept as a record |

Project-wide files: [Security](../SECURITY.md) · [Roadmap](../ROADMAP.md) ·
[Changelog](../CHANGELOG.md) · [License](../LICENSE).
