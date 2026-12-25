# Changelog

Notable changes, newest first. Arrha has no tagged releases yet: everything below is on `main`
and runs on Stellar testnet only. Dates are Istanbul time.

## 25 Dec 2026

### Added

- `pnpm testnet:recover` brings the contracts back at the same addresses after a Stellar testnet
  reset, and `--check` says what is missing. Rehearsed on testnet with throwaway keys, not yet used
  after a real reset ([`docs/RUNBOOK.md`](docs/RUNBOOK.md)).
- The testnet deploy data and the exact wasm are in [`deploy/testnet`](deploy/testnet/README.md), and
  a copy of every cited testnet transaction is in [`docs/evidence`](docs/evidence/README.md).
- A [STRIDE threat model](docs/threat-model-stride.md) with a data-flow diagram, a
  [monitoring plan](docs/monitoring-plan.md) and a triaged [static scan](docs/static-scan.md) of the
  contracts.
- Four property tests for the policy, one for each promise of a hold. The contracts did not change.
- The server checks every 15 minutes, without spending, that its fee sponsor could still pay for a new
  wallet (`/api/health`, not open to the internet), and the public alarm reports it when it cannot.
- A weekly scan for known advisories in the contracts' and the server's dependencies, which mails the
  owner ([`docs/OPERATIONS.md`](docs/OPERATIONS.md)).
- A public watch over the holds themselves, every 6 hours on testnet: is the held money there, is every
  guard on, was each charge of the last 7 days paid, within its amount and in time
  ([`docs/OPERATIONS.md`](docs/OPERATIONS.md#the-hold-watch)).

### Security

- The fee sponsor no longer pays for captures and releases signed by a contract (`C…`) merchant,
  whose own code could use up its XLM. `ARRHA_RELAY_CONTRACT_SIGNERS=on` allows them.
- A client over its limit of refused requests causes no network lookup, and requests of the same
  second share one ledger read.
- `axios` 1.22.0 and `minimatch` 11.0.13 replace versions with known advisories.

### Fixed

- The message of a decline that failed follows a change of language.
- A final charge no longer stops half way. Its release is tried again by itself for up to 25 seconds, and
  if the network still has not confirmed it, the desk offers "Release $60 to the guest" at once. A charge
  is never repeated. After a lost answer the rest is released by itself only when that very charge is
  proven on chain, never because another tab charged as much.
- The fee sponsor asks a broken or slow read or simulation again (never a send), logs which step failed,
  and says within seconds when a transaction can never land because another process used its number.
- A charge keeps its receipt when another tab's charge gets in before its release, and links only its own
  transaction.
- The fee sponsor and the faucet give all their checks 25 seconds together, so slow network reads end in a
  plain refusal instead of a cut connection. A wallet whose creation failed can be tried again at once.
- A new wallet somebody else deployed a moment earlier stays known to the relay, so the faucet serves it.
- "The network did not answer" before anything was sent is a plain refusal, not a two-minute wait.
- The first tap on Max or Send counts when the address is wrong; the error used to move the button away.
- The quay in the pages' heads is a soft shade in the light theme, not a white block.
- In the light theme the landing's Arri covers no letter on a phone and his reflection no longer cuts the slogan.
- The step numbers of How it works can be read in the light theme.
- The guided demo's demo-only box keeps its top line under the charge question.
- The empty front desk says that a desk opened in another tab stays in that tab.
- The desk's "Details" and "Name shown to the guest" are underlined, so they look like something to open.
- An error in Send and an amount the page filled in follow a change of language.
- The home page says "Expired" for a request nobody answered in time; it said "Waiting for the guest".
- While the final charge runs, the desk no longer offers the hotel the rest that is on its way back to the guest.
- One tap on × puts the guest's receipt away after an approval; it took two.
- The public alarm stops once Arrha is back after a testnet reset, a reset no longer hides trouble with
  the site, the certificate or the server, and one failed night of the TTL job sends no mail.
- When the network's answer to a sent transaction is lost, the fee sponsor follows it by its hash and
  says it is pending. It no longer forgets a wallet it made, which the faucet then refused for good,
  and cannot pay for the same rule removal twice.
- A Stellar server that takes a request and never answers no longer holds up everyone: the fee sponsor
  gives each call 10 seconds and each request about 40 seconds of its single queue at most. The SDK's
  RPC clients give up after 30 seconds (`timeoutMs`), the pages' after 20.
- The wallet asks for the same wallet once more after every kind of lost answer, instead of calling
  it failed, which could lead to a second wallet.
- Public statements checked against the code and the chain: the safety page says the reviews were
  internal and that Circle's USDC can be frozen but has clawback off today; the developers page lists
  all seven checks of `verifyHold` and starts with `ArrhaMerchant`; the SDK's examples use the port
  `pnpm demo` serves (3100); test counts, devices tried and testnet fees are current in the documents.
- After a testnet reset the fee sponsor's account is funded again by itself, and the daily rent
  upkeep says that testnet was reset. It keeps the policy about 180 days ahead, not 30, and may
  spend 100 test XLM a run, not 5.
- After a testnet reset an old test wallet gets the "new test wallet" card, a front desk says that
  its holds are gone and finds new approvals again, and creating a wallet before the contracts are
  back gives the reason in plain words.
- A send that never reached the network says so after a reload, once that is certain, instead of ending
  in silence.
- The guided demo's Charge button sits right under the amount on phones, above the keyboard; a double tap
  or a second Enter never charges.
- Send's errors are in sight on a phone held sideways: the keyboard closes when the form has one.
- The beta home shows a hold approved on another phone as held, and keeps approved and charged holds listed.
- Links to arrha.app show a picture and the page's own title, in both languages; a sitemap, `robots.txt` and a
  web manifest are there, and the app stays out of search engines.
- On phones, the picture on the "How it works" page leaves together with the last step's words.
- The guided demo's waiting desk reads the network less often after the first minute.
- Right after signing in on a phone, the first tap on "Decline" or "Review and approve" always counts: the
  buttons no longer appear at one place and jump a moment later.
- The site's Menu opens at once on a slow connection, before the page's scripts have arrived.
- The guest wallet no longer nests a proof link's block inside a paragraph (React's hydration error).
- A charge no longer stops at the first unreliable read of the network: the check before it looks again for
  a few seconds. The SDK's merchant client does the same.
- After a testnet reset the beta home no longer lists old holds as held, and a network answer without a ledger
  number is never taken for a reset.
- `pnpm demo` tops up its own testnet fee sponsor when it runs low, so a machine that ran the demo many
  times can still give a new guest 250 test USDC.

## 24 Dec 2026

### Security

- **A Critical flaw in the policy of 21 Dec is fixed, and the contracts are deployed again on
  testnet** (audit 4, F1). With one signature a payer could add a hold and strip the policy from its
  rule, and later spend money held for another merchant, even after the merchant had verified the
  hold. It was found in our own review, on testnet, with no real funds. The new policy
  `CDO56TTN…HST3V` refuses the attack, shown on testnet too. The old policy and factory must not be
  used, and guests make a new test wallet ([`DEPLOYMENT.md`](DEPLOYMENT.md)).
- At most one signer removal per ledger, so one signature can no longer lock a wallet for good.

### Added

- `ArrhaMerchant` in the SDK: holds by the merchant's own booking id, with retries that do not
  capture twice, and an event feed. Run once on testnet.
- Random contract tests against a small model, the list of what mainnet would need
  ([`docs/mainnet-readiness.md`](docs/mainnet-readiness.md)), and the attack in the testnet script.

### Fixed

- The fee sponsor and the faucet keep a fee or an allowance reserved when the network's answer is
  lost.
- The web app accepts no network passphrase but testnet's.
- The comparison with escrow on "How it works" is fairer to escrow.
- Found by a phone test of the live site: a request that ran out says it is closed, with its date;
  `/wallet?lang=tr` is no longer called a broken link; the steps and the desk card on "How it works",
  the landing without motion and the ledger's links are whole on phones; the pause no longer floats
  over the text there (it is at the top of the page and in the menu); small links are 44 px targets.
- Found by an Android test of the live site: charges, releases and expiries have their own time and
  proof, and a guest who comes back the day after sees what was charged and what came back; when an
  answer is lost on the way, the app says the payment may have been sent, checks the chain and lets
  nothing be sent twice; Android's back closes an open dialog; the approval sheet shows its errors
  over the buttons and all its terms on a phone held sideways.
- Found by a second Android test: the guided demo could charge twice after a lost answer. Now a
  charge or release goes out only if the hold is still as the screen showed it, a request cannot be
  declined or withdrawn while an approval may still land, and the wait survives a reload on every
  screen. The demo also ends a request nobody answered.
- Found by a second retest: a question or a note on the desk goes once its hold has moved on, a send
  that lands after a reload shows its receipt, and the demo waits for its first read of the hold
  before it says where it stands.
- Found by the final Android check: the guided demo's desk now sees an approval made on a second
  phone, or one whose answer was lost, also after a reload; a demo reload no longer flashes its start
  screen; a hold given back after a cancelled request says so.
- The first line of a page keeps clear of the pause control on a phone, however wide its font is.
- The error under Send's amount stays above the phone's keyboard, and the sky fills the screen while
  Android's address bar folds.
- Two merchants with the same name are told apart by address; Send checks the amount first; the
  tables on `/developers` fit a phone.
- Found by an iPhone test with Face ID: after an approval the buttons answer at once, where they are
  drawn; when other holds keep the money, the approval sheet says how much, until when, and what to
  do; the header is whole at Safari's 125% and 150% text; deleting a beta code keeps its prefix;
  Arri's top point and the scene words are drawn clean; a demo reload without its scripts no longer
  stays blank.
- Found by the retest: the picture beside "Approve, hold, release." stays through the three steps on
  phones; the desk's step names are whole in Turkish, and the held-money notice is whole on small
  screens in a wider font too.
- The menu no longer shuts itself when it is tapped while the page is still starting; a dialog opened
  right after another one closed stays open, and back still closes it.

## 23 Dec 2026

### Changed

- The slogan is now "Secure the promise, not the money." The money stays in the payer's own wallet;
  what is secured is the approved limit.
- The landing speaks of any payment whose final amount comes later (a stay, a rental, a charging
  session, a basket sold by weight). The working demo is still a hotel stay, and the page says so.
- Five full-screen scenes, "One night", open straight out of the landing's first story and close
  into its finale, with no empty screen in between and a calm pace: a hard flick moves about one scene.
- The landing's beta section is the application to the closed beta, on local copies too.

## 20 Dec 2026

### Added

- A second real passkey run on an iPhone: a 20 USDC hold approved with Face ID on staging,
  14 captured and 6 released on chain (README, "On-chain evidence").
- Labelled beta codes, one per holder, with per-label usage counts and revocation.
- A simpler beta flow: a big QR on the desk, a Request to Done progress bar, and the chosen hold
  length carried into the request.
- Public repository files: `SECURITY.md`, `ROADMAP.md`, `DEPLOYMENT.md`, this changelog, issue
  and pull request templates, a documentation index and product screenshots.

### Changed

- The landing opens with the slogan "Pay the real amount." and the line "Approve a limit once.
  Pay only for what you use.", a glass Arri entrance and a night sea backdrop.
- Smooth scrolling on the public site without per-frame restyles of the whole page.
- The README is rewritten for the public repository.

### Fixed

- The hold length chosen on the desk now reaches the request (it was sent as one night).

## 19 Dec 2026

### Added

- Fystack settlement for the Build Your Bridge sponsored track: the desk sends captured USDC on
  to a Fystack custody wallet, confirmed by Fystack's signed webhook. Fail-closed, idempotent,
  never pays twice.
- A server-side beta access gate for deployed builds, with codes in the `ARRHA-XXXXXX` format.
- A display-only local-currency estimate under hold amounts, read from the Reflector FX oracle.
- Live chain reads on the public site: recent holds, captures and releases, and the deployed
  wasm hashes compared with this repository's builds.
- Design v4: the public site and the beta app as two worlds, night and dawn themes, public pages
  (`/how-it-works`, `/safety`, `/ledger`, `/developers`, `/roadmap`), the `/beta` door, and
  Arri, the character.

## 18 Dec 2026

### Added

- The first real passkey run: a wallet, a 20 USDC hold approved with Face ID on an iPhone, a
  capture and a release, all on testnet.
- `pnpm demo` runs on Stellar testnet by default; the mock backend became `pnpm demo:offline`.
- A clean-clone run of "How to run", recorded with its transactions.
- Opening a passkey's wallet on another device from the passkey alone.
- The agent budget example scenario on testnet (`pnpm agent-budget`).
- The guest can remove closed holds; the wallet lists its own sends.
- A daily TTL upkeep timer for the shared contracts on staging.

### Changed

- The merchant console became a front desk, and the guest wallet was redesigned around the
  approval sheet.
- Relay fee ceilings sized from measured testnet fees.

## 17 Dec 2026

### Added

- A feasibility spike on testnet: holding funds through smart-account policies instead of an
  escrow contract ([`docs/spike-results.md`](docs/spike-results.md)). Go for the policy design.
- `arrha-policy`: holds and the guard as one Soroban policy, with unit, integration (real Smart
  Account Kit account wasm) and adversarial tests, deployed on testnet.
- `arrha-factory`: deploys wallets with the guard installed and vouches for them.
- `@arrha/sdk`: `verifyHold`, capture and release builders, auth helpers, typed errors and a
  next-ledger retry, with API docs and an opt-in testnet test.
- The relay: a fail-closed fee sponsor and test-USDC faucet with typed refusals, fee ceilings and
  rate limits.
- The web app on the smart-account backend: front desk and passkey guest wallet on testnet.
- The holding page and early-access waitlist for arrha.app, and staging deployment files.
- Engineering standards, merge gates and CI; the Hold Protocol draft specification.

### Security

- Three policy deployments were superseded on the way to the current one; one of them could let
  several spends in one auth entry dip into held funds and must not be used
  ([`docs/testnet.md`](docs/testnet.md)).
- The week-one spike contracts are marked unsafe: their guard does not check the payer's
  signature.
