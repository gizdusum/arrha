# Arrha

[![CI](https://github.com/gizdusum/arrha/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/gizdusum/arrha/actions/workflows/ci.yml)

Card-style holds for stablecoin payments. Built on Stellar.

Arrha secures payments whose final amount is only known later, without the money leaving the customer's wallet. The merchant or service captures only what was used; the rest is released automatically.

In card terms: the customer approves a hold with a passkey (authorize), the merchant later takes the real amount (capture), and the rest becomes free again when the merchant releases it (void) or, at the latest, when the hold expires. Example: a hotel holds 200 USDC from a guest's passkey wallet at check-in, captures 140 USDC at check-out, and the remaining 60 USDC becomes free again.

Example uses. None of these integrations is built; the demo is the hotel check-in and check-out.

- **Stays and rentals:** hotels, cars, equipment, homes, boats, deposits.
- **Pay as you go:** EV charging, fuel, parking, scooters, coworking.
- **AI agents and APIs:** give an agent "at most 5 USDC for this job"; it captures what it used.
  An example scenario of this runs on testnet: [`scripts/agent-budget`](scripts/agent-budget) (`pnpm agent-budget`). It is an example, not a product feature.
- **Orders:** goods sold by weight, payment captured after stock is confirmed, partial shipments.
- **Services:** hourly consulting, repairs, installation.
- **Reservations:** a restaurant or event no-show guarantee.

> **Status: work in progress.** Built during Stellar Hacks: Full Orbit (14–29 Dec 2026). Stellar testnet only, no real funds. The contracts are tested but **not audited**.

## For judges

Testnet only, no real funds, not audited.

- **Live demo:** https://arrha.app
- **Beta code:** given in each hackathon submission's description, never in this repository
  (unlocks `/merchant` and `/wallet`; each event has its own testnet code, revoked afterwards).
- **The hotel stay in about three minutes:** on `/merchant` press "Set up the front desk", then
  "Create hold request". Open the request link on a phone (or in a second tab), press "Create
  wallet with passkey" and "Approve hold" (Face ID, Touch ID or the device PIN; no wallet app,
  no seed phrase, the testnet fee sponsor pays the fees). Back on the desk the hold shows
  "Verified on chain": capture part of it, then "Release all". Every step links to
  stellar.expert.
- **Fystack (Build Your Bridge sponsored track):** after a capture, "Send to Fystack wallet" on
  the desk pays the captured USDC on to a Fystack sandbox wallet; see "Fystack settlement".
- **Run it yourself:** `pnpm demo` from a clean clone (see "How to run"); no beta code needed
  locally.
- **Proof on chain without running anything:** "Verified on testnet" below, and
  [`docs/testnet.md`](docs/testnet.md).
- **What is not done:** [`docs/LIMITATIONS.md`](docs/LIMITATIONS.md).

## What works today

On Stellar testnet, in one opt-in end-to-end run of the web app on 17 Dec 2026 (`pnpm --filter @arrha/web test:e2e:testnet`; all hashes in [`docs/testnet.md`](docs/testnet.md), "Web app run"):

- A guest creates a passkey wallet in the browser. The fee sponsor deploys it through the Arrha wallet factory, which puts the Arrha guard on it ([tx](https://stellar.expert/explorer/testnet/tx/8e1999567aacd84776e636ac116ad7df08bb735a9e735c8c45c4302137bd2c06)), and the test faucet sends it 50 testnet USDC ([tx](https://stellar.expert/explorer/testnet/tx/c1272cd0ea05f6f3f04d4985e7293b6a2171ecd50f22d352159ec914a8475372)).
- The guest approves a 20 USDC hold with the passkey. The funds stay in the guest's own wallet, held by a rule on it ([tx](https://stellar.expert/explorer/testnet/tx/9dad866cf4c7ff24327c233ed8b8f7c324770ac6b3403414b1e6ef8776297656)).
- While the hold is active, the app refuses a send larger than the free balance, and a 1 USDC send through the wallet goes through ([tx](https://stellar.expert/explorer/testnet/tx/1ba213730d5e1b9a3124e9ebcaf37968d42cfae2aaddb85615348e424d930580)).
- The merchant console checks the hold with `@arrha/sdk` `verifyHold` and captures 5 USDC ([tx](https://stellar.expert/explorer/testnet/tx/49b15bb2fa16e2999338367e8a527287b2c1877007aef7a0425506ff9043eef6)). A capture of 16 USDC, more than the 15 left, is refused by the network.
- The merchant releases the remaining 15 USDC ([tx](https://stellar.expert/explorer/testnet/tx/531e7b8bc42a450cb93610f138e3e55557f381b6ab94523183cb9d807b56a1a1)); the guest ends with 44 USDC and nothing held.
- The fee sponsor pays the fees of the wallet, faucet, hold, send, capture and release transactions. The merchant pays only its own one-time trustline setup, with friendbot testnet XLM.

This is one run on testnet with a virtual passkey, not a product: see Limitations for what is mocked, missing or weak. `pnpm dev` alone runs the app on a mock backend with nothing on chain.

Hold amounts also show a quiet local-currency estimate under the USDC figure, on the guest's approval sheet and the desk's open holds ("≈ €186.85 (Reflector, indicative)"), read server-side from the [Reflector](https://reflector.network) FX oracle on testnet. It is display only: the USDC amount is the one that is signed and captured; the mock backend shows a fixed, labelled demo rate instead.

### Verified on testnet

On 18 Dec 2026 (00:12 to 00:25 Istanbul time) we ran the same flow by hand on
staging.arrha.app with Circle testnet USDC. The payer approved the hold with a real passkey on
an iPhone; the merchant captured and released from the merchant console on a different device.
The devices are our own account of the run: the chain shows the passkey signature and the
signing addresses, not which device made them. Details: [`docs/testnet.md`](docs/testnet.md),
"Real passkey run".

| Step                    | Transaction                                                                                                                    | What it proves                                                                                                                                                                              |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Wallet created          | [`81cea874…75a8`](https://stellar.expert/explorer/testnet/tx/81cea874e44c40fbb4ab69dd9abcc3132b00971aa85d51184e50dd213c2375a8) | `factory.deploy` made wallet `CAE2DW24…CPTW` with one signer; the policy emitted `guard_installed` (rule 0) for Circle USDC.                                                                |
| Faucet drip             | [`1b00abb8…d85c`](https://stellar.expert/explorer/testnet/tx/1b00abb87501284f36962a58933e5e0a846c8b23a524530ba0fa29639150d85c) | 50 USDC moved from the test faucet to the wallet.                                                                                                                                           |
| Hold approved (passkey) | [`f526b817…3b7a`](https://stellar.expert/explorer/testnet/tx/f526b817ae2fce6aed81b12356080efaf29c5966d7236b11940e9b43adee3b7a) | The wallet's own WebAuthn signature (origin `https://staging.arrha.app`, user verified) installed rule 1; `hold_created`: 20 USDC for merchant `GAI2MVH2…5L34`, valid until ledger 6304215. |
| Capture                 | [`84cc6590…23fd`](https://stellar.expert/explorer/testnet/tx/84cc65905e0905269dd8c8035dd633d79b9ca6eea8d9cebb3fc69d08956523fd) | Signed by the merchant's key; `hold_captured`: 5 USDC, 15 left; a 5 USDC `transfer` from the wallet to the merchant.                                                                        |
| Release                 | [`9fab8ae0…d823`](https://stellar.expert/explorer/testnet/tx/9fab8ae0e80b63e9c1e16cb3655259d23cdbba41afa429bd0a5d2054c77dd823) | Signed by the merchant's key; `hold_released`: the remaining 15 USDC are free again in the payer's wallet.                                                                                  |

The relay's fee sponsor paid all five fees (0.86 XLM in total). After the run the merchant
account holds 5 USDC (Horizon).

## The website

The app at arrha.app (`apps/web`) has two worlds (design v4, `docs/design-v4-plan.md`): the
public mission site outside, the beta product inside, and a door between them.

- **Landing** (`/`): the promise beside what looks like an ordinary hotel booking (Hotel Galata,
  a 200 deposit held at check-in), then the story of one stay in five moments, written out. The
  scroll-driven counter scene (the guest's wallet, the hotel, and Arri with the hourglass) is in
  progress and will replace the booking still. Then "the hold, in your hand", a
  keyboard-operable time slider across one hotel stay; four example uses; the rules the contract
  enforces next to the screens that show them; **live testnet records** (the newest Arrha holds,
  captures and releases, read from the policy contract's events); the SDK; the beta and plain
  answers.
- **Public pages** behind the footer, open with the beta gate on: `/how-it-works` (lifecycle, the
  two-device stage, escrow comparison, a real run's transactions), `/safety` (the deployed wasm
  hashes **read live from testnet** and compared with this repository's builds, the rules, who can
  change what, known limits), `/ledger` (recent events with stellar.expert links), `/developers`
  (quickstart, contract interface, events, fee sponsor rules), `/brand`, `/roadmap`, `/privacy`
  and `/terms`.
- **The door** (`/beta`): a stone arch over the night water where Arri, the character, waits. The beta code goes into one ordinary field (never into the URL); only after the server
  accepts it does the seal press and the door open onto the beta home. Without a code it points
  to the waitlist.
- **Inside the beta**: the beta home (`/app`: the guided Hotel Galata scenario with desk and
  wallet side by side or the wallet on a phone by QR, the two roles, this browser's recent holds)
  and the front desk and guest wallet, all in one app shell with its own navigation, the beta
  badge, the testnet note and "Leave the beta". `/app` is gated like `/merchant`.
- **Brand**: the Arrha seal (two piers and the pledge between them) beside the wordmark and as
  the favicon; the seal presses when a passkey approval is confirmed. Arri, a small amber star
  with a gold seal ring, is the character (seven states: peek, greeting, sealing, guarding,
  refusing, releasing, dozing); until its drawing lands the app shows a placeholder in its slot.
  On the public pages Arri travels with the reader in the gutter beside the text and ends every
  page waving at the far left of the footer (decorative, never over text, not on phones). Night and dawn themes (remembered, applied
  before the first paint), a floating top bar and smooth scrolling on the public pages (off
  under reduced motion), a menu sheet on phones, a footer with product, project, support and
  legal links. Display headings in Manrope, self-hosted (SIL OFL 1.1,
  `apps/web/src/fonts/manrope`).

The live reads go through `GET /api/chain/ledger` and `GET /api/chain/contracts`: read only,
cached in the app (a minute and five minutes), failing soft when testnet does not answer. They
spend no fee sponsor or faucet budget.

## Repository layout

```
contracts/      Soroban contracts: arrha-policy (holds and guard), arrha-factory (wallets), spike (frozen)
packages/sdk/   TypeScript merchant SDK: verifyHold, call builders, auth, errors
packages/relay/ Fee sponsor and test faucet, mounted in the web app at /api/relay and /api/faucet
apps/web/       Next.js app: merchant console + guest wallet (Stellar testnet by default, mock offline demo)
apps/holding/   Static holding page for arrha.app: early-access form, privacy notice, one small script
scripts/        Testnet end-to-end scripts and the em dash check
apps/waitlist/  Early-access waitlist service (Node, SQLite) behind nginx on arrha.app
deploy/         systemd unit, nginx snippet and steps for the waitlist on the server
docs/           Design hand-off, spike results, threat model, limitations
docs/scf/       Stellar Community Fund 2027 preparation
```

## How to run

Prerequisites: Node.js 22.18+ (24 recommended, see `.nvmrc`), pnpm 10 (`corepack enable`, or
`npm install -g pnpm@10` where Node ships without corepack) and internet access. No accounts and
no keys to bring. The install needs the network: packages come from the npm registry, and
`better-sqlite3` may download a prebuilt binary from GitHub or, failing that, compile one with
node-gyp (which then needs Python and a C++ toolchain).

From a clean clone, one command installs and starts the app on **Stellar testnet**:

```bash
pnpm demo
```

Then open http://localhost:3100 (use `localhost`, not `127.0.0.1`: a passkey needs a host name).
The merchant console is at `/merchant` and the guest wallet at `/wallet`. They use the deployed
arrha-policy and arrha-factory (see Testnet deployments), Circle testnet USDC and real passkey
wallets, and the app serves its own fee sponsor and test-USDC faucet at `/api/relay` and
`/api/faucet`.

What `pnpm demo` does (`pnpm install --frozen-lockfile`, then
[`packages/relay/scripts/demo.ts`](packages/relay/scripts/demo.ts)):

1. Checks that the testnet RPC answers. If testnet or the RPC is unreachable it stops with a clear
   message and points to the offline demo below.
2. Makes sure a testnet fee sponsor key exists. On the first run it creates one, funds it with
   friendbot and writes it to `~/.arrha/testnet.env` (mode 600, outside the repository) through
   `pnpm --filter @arrha/relay sponsor:init`. Only the public key is printed, never the secret.
   Later runs reuse the key, and fund it again if a testnet reset removed the account.
3. Starts the app (`pnpm dev`, port 3100).

Every other value is public and has a code default: the RPC URL and network passphrase, the policy,
factory and USDC SAC IDs, the smart account wasm hash and the WebAuthn verifier
([`apps/web/src/lib/arrha/config.ts`](apps/web/src/lib/arrha/config.ts),
[`packages/relay/src/config.ts`](packages/relay/src/config.ts)). The same values are listed in
[`apps/web/.env.example`](apps/web/.env.example); copy it to `apps/web/.env.local` only to change
one. The passkey relying party is the page's host name, so `localhost` for local runs; the
staging build sets `arrha.app` ([`deploy/app/build.env`](deploy/app/build.env)). Relay limits and
fee ceilings are listed, names only, in [`.env.example`](.env.example); set them in
`~/.arrha/testnet.env` or the environment.

In the app: on `/merchant`, press **Set up the front desk** (a testnet key made in the browser,
funded by friendbot, with a USDC trustline) and **Create hold request**. Open the link it gives
in another tab, press **Create wallet with passkey** (the faucet then sends the wallet 50 test
USDC) and **Approve hold**. Back on `/merchant`, the hold shows **Verified on chain**: capture
part of it, then **Release all**. Each money action asks for a confirmation first and ends in a
receipt with its stellar.expert transaction link.

The local demo is not gated: `pnpm demo` and `pnpm demo:offline` open `/merchant` and `/wallet`
directly, with no beta code (see Beta access).

### Offline demo (mock backend)

To try it without internet or testnet:

```bash
pnpm demo:offline
```

This runs the same pages on the **mock hold backend**: holds, balances and signatures are
simulated in the browser, nothing touches a chain, no key is needed, and every mocked element
carries a **Mock** badge. Setting `NEXT_PUBLIC_ARRHA_BACKEND=mock` (environment or
`apps/web/.env.local`) does the same for `pnpm dev`. The install itself still needs the npm
registry.

### Tests

The full set CI runs is `pnpm check` (see Quality). Which tests touch the real testnet:

| Runs on                     | Command                                     | What it covers                                                                                                                                                                                   |
| --------------------------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Mock backend (CI)           | `pnpm test:e2e`                             | Playwright smoke and the full hold flow in the browser on the mock backend (first run: `pnpm --filter @arrha/web exec playwright install chromium`).                                             |
| Local test environment (CI) | `pnpm contracts:test`                       | arrha-policy and arrha-factory unit and adversarial tests in the Soroban test environment, not a network.                                                                                        |
| Fakes (CI)                  | `pnpm test`                                 | TypeScript unit tests (sdk, relay, web, waitlist, holding) with a fake network.                                                                                                                  |
| Stellar testnet (manual)    | `pnpm --filter @arrha/web test:e2e:testnet` | [`e2e/hold-flow.testnet.spec.ts`](apps/web/e2e/hold-flow.testnet.spec.ts): passkey wallet (virtual authenticator) through the relay, faucet, hold, send, capture, refused over-capture, release. |
| Stellar testnet (manual)    | `pnpm --filter @arrha/testnet-e2e start`    | [`scripts/testnet-e2e`](scripts/testnet-e2e/testnet-e2e.ts): the deployed arrha-policy (or a fresh deploy of the built wasm) with factory-made wallets and a throwaway test asset.               |
| Stellar testnet (manual)    | `pnpm --filter @arrha/relay test:testnet`   | [`packages/relay/test/testnet.e2e.ts`](packages/relay/test/testnet.e2e.ts): the relay against the deployed contracts.                                                                            |

`pnpm test:e2e` starts three dev servers on ports 3101, 3102 and 3103 (set `E2E_PORT`,
`E2E_FYSTACK_PORT` and `E2E_BETA_PORT` to move them) and compiles every route once before the
first test. A port that is already in use fails the run; set `E2E_REUSE=1` to test a server you
started yourself.

The testnet runs spend testnet fees from the sponsor key and are not part of CI, which has no
key. To check the app `pnpm demo` started, run the testnet spec against it:
`E2E_BASE_URL=http://localhost:3100 pnpm --filter @arrha/web test:e2e:testnet`. The latest
clean-clone run, with its transactions, is in
[`docs/submission-readiness.md`](docs/submission-readiness.md).

### Beta access (hosted demo)

The hosted demo is a testnet beta behind a beta access gate: `/merchant`, `/wallet` and the
relay and faucet APIs ask for a beta code (`ARRHA-` and six characters) and then keep a signed
cookie for 30 days. Every holder gets their own code with its own label (each hackathon's
judges, friends, Stellar ecosystem testers), so one code can be revoked without touching the
others. Judges find a code in the submission they are reviewing; no code is ever published
here. A request link shared from an
unlocked desk opens the wallet for that one request without a code, for at most 48 hours and
within a small relay and faucet budget for that link.

The gate is access control for a testnet beta, not what protects funds: every hold is still
approved by the payer's passkey and enforced on chain. Usage is recorded per label only:
first unlock, last seen, and counts of unlocks, desks set up, hold requests, guest wallets,
approvals, captures and releases; no IP addresses, wallet addresses or names. The owner reads
it over ssh (`apps/web/scripts/beta-usage.mjs`). It is off unless a deployment sets
`ARRHA_BETA_GATE=on`, so local runs (`pnpm demo`, `pnpm demo:offline`) and CI need no code.
Setup, code generation and revocation: [`deploy/app/README.md`](deploy/app/README.md), "Beta
access gate". What it does not cover: [`docs/LIMITATIONS.md`](docs/LIMITATIONS.md).

### Holding page and waitlist

The arrha.app holding page and its early-access waitlist: `pnpm --filter @arrha/holding build:site` builds the static site into `apps/holding/dist/` (privacy contact `hello@arrha.app`, overridable with `ARRHA_PRIVACY_CONTACT`); `ARRHA_WAITLIST_DB=./waitlist.db ARRHA_WAITLIST_PORT=8790 pnpm --filter @arrha/waitlist start` runs the service on `127.0.0.1`. Server setup is in `deploy/README.md`.

## Merchant integration

A merchant server needs four calls from `@arrha/sdk`: `verifyHold` before trusting a hold,
`buildCapture` and `buildRelease` with `authorizeForRule` for the merchant's key, and
`decodeArrhaError` for failures. The [SDK quickstart](packages/sdk/README.md#quickstart) walks
through them with the testnet IDs, submitting through the relay or directly; its code is a
typechecked file, [`packages/sdk/examples/merchant-quickstart.ts`](packages/sdk/examples/merchant-quickstart.ts),
that CI compares with the page. The protocol behind the calls: [`docs/scf/hold-protocol-spec.md`](docs/scf/hold-protocol-spec.md).

## Fystack settlement

For the Build Your Bridge sponsored track, the merchant desk can send captured USDC on to a
[Fystack](https://fystack.io) custody wallet. The hold policy pays captures only to the hold's
merchant key, so this is a second, ordinary USDC payment from the desk's own balance, signed by
the desk key; guest funds are never touched. Fystack's signed `deposit.confirmed` webhook then
marks it **Received in Fystack wallet** on the desk. The deposit address is read through the
Fystack API on the server; the webhook is signature checked (fail-closed), idempotent and rate
limited.

Stellar testnet and the Fystack sandbox only, off by default (`ARRHA_FYSTACK_MODE`,
`NEXT_PUBLIC_ARRHA_FYSTACK`); a mock adapter runs it in CI with no Fystack account. The
runtime needs only a read-only (Viewer) Fystack key.

Proof on staging, 19 Dec 2026 (Istanbul): the desk's **Send to Fystack wallet** paid 0.5 testnet
USDC to the Fystack wallet's deposit address in tx
[`2d26be3c…42469013`](https://stellar.expert/explorer/testnet/tx/2d26be3cdafc391a545b931295d68fa4293826fa4955f26820799ba242469013),
and 14 seconds later Fystack delivered its signed **Deposit Confirmed** webhook to staging's
`/api/fystack/webhook`. The app verified the Ed25519 signature and answered 200, and the desk
showed **Received in Fystack wallet** (`/api/fystack/settlement` returned `received: true`). The
payment can be checked on chain; the webhook receipt is kept only in the server's memory and is
lost on a restart.
Design, settings and both sandbox runs: [`docs/fystack.md`](docs/fystack.md).

## Quality

Every change to `main` passes the merge gates in [`docs/ENGINEERING.md`](docs/ENGINEERING.md).
CI ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) runs them on every push and pull
request; run the same set locally with one command:

```bash
pnpm check   # Prettier + rustfmt, ESLint, clippy -D warnings, typecheck, unit tests, contract tests, wasm build, web build, e2e
```

- TypeScript: `typescript-eslint` strict and type-checked rules plus Next.js rules, zero
  warnings, Prettier ([`eslint.config.mjs`](eslint.config.mjs)).
- Rust: `rustfmt`, and a clippy lint set that bans `unwrap`, `expect`, `panic!` and unchecked
  arithmetic in contract code ([`contracts/Cargo.toml`](contracts/Cargo.toml)).
- Current findings and who owns them: [`docs/quality-report.md`](docs/quality-report.md).

## Testnet deployments

Built from this repository's `main`; the deployed wasm matches a fresh `pnpm contracts:build`
byte for byte (checked 17 Dec 2026). On 19 Dec 2026 both contracts were live on testnet with
these wasm hashes, and every transaction hash in this README and `docs/testnet.md` was found on
Horizon testnet. Details, older deployments and every transaction:
[`docs/testnet.md`](docs/testnet.md).

| Contract      | ID                                                         | Wasm hash (sha256)                                                 |
| ------------- | ---------------------------------------------------------- | ------------------------------------------------------------------ |
| arrha-policy  | `CAU4OLZJSSMM2CQ55OTIOE5Z7NS2BEGOFGQUA3WKAD4Z6S4DKAQII3FY` | `48bd842781e83b6dc3432f0023dbbaf02b4b8ec8f0167de95c9aac441ad08cda` |
| arrha-factory | `CCDOAQUIJYZTAODTW3LU5ZKNOLPXPMQPMSFNJKKG5SGIZAWFZ5GVRH5B` | `1179ee0f17667be798cb00841c3a04a1e4ae9a647638edf5ac2370b5c7904ca8` |

External dependency, not ours: Circle testnet USDC, Stellar Asset Contract
`CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA` (issuer
`GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5`). Read only, for the display estimate:
Reflector's testnet FX oracle `CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W` (base USD,
14 decimals, 5-minute resolution). Sample transactions are linked under
"What works today" (automated web app run) and "Verified on testnet" (real passkey run), and in
[`docs/submission-readiness.md`](docs/submission-readiness.md) (clean-clone run).

Do not use `contracts/spike` or its testnet deployments: they were the week-one feasibility
spike, their guard does not check the payer's signature, and nothing in the app uses them
([`docs/testnet.md`](docs/testnet.md)).

Tests on `main` (19 Dec 2026): 157 contract tests (arrha-policy 116, arrha-factory 11, spike
30), 695 TypeScript unit tests (relay 244, web 273, sdk 146, waitlist 21, holding 11) and 75
Playwright e2e tests on the mock backend (the beta gate included) and the Fystack mock adapter,
plus opt-in testnet runs.

## Limitations

See [`docs/LIMITATIONS.md`](docs/LIMITATIONS.md).

## License

Built on Stellar. Not affiliated with or endorsed by the Stellar Development Foundation.

Apache-2.0. See [`LICENSE`](LICENSE). Third-party material and its licenses: [`NOTICE`](NOTICE).
