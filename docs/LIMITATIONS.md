# Limitations

Everything unfinished, mocked or known to be weak is listed here. Updated as the build progresses.

## Current state (17 Dec 2026)

- The production policy `contracts/arrha-policy` is implemented, tested (107 tests: 57 unit, 42 integration and 8 batch tests against the real Smart Account Kit 0.11.1 account wasm) and deployed on testnet (`docs/testnet.md`). The SDK and the web app do not use it yet (see below).
- The testnet end-to-end run (`scripts/testnet-e2e`) uses a throwaway test asset `ARRT`, not Circle's testnet USDC: the USDC faucet needs a browser. It uses G-address `Delegated` signers in place of the passkey.
- `contracts/spike` is throwaway prototype code kept as evidence. Its testnet deployment has a known flaw (the guard does not check the payer's signature) and must not be used.
- Testnet only. No mainnet deployment, no real funds, **no audit**.

## Contract (`contracts/arrha-policy`)

- **Spending is `execute`-only while anything is held.** On a direct `token.transfer` the token is already on the call stack, so the guard cannot read the balance (contract re-entry). The guard therefore rejects every direct `transfer` / `burn` from the account while any hold is active; the wallet must spend through the account's `execute(token, "transfer", …)`. With nothing held, direct transfers work.
- **`approve` is always disabled** on Arrha wallets, even with nothing held.
- **The guard is installed only at wallet creation, and it is permanent.** Arrha wallets get the guard as a constructor policy on rule 0. The policy cannot see the account's other rules or past allowances, so a guard added later to an existing account would not know about an unguarded rule or allowance created earlier. The policy refuses a guard on any rule but 0. A merchant (or the SDK on its behalf) must check that the account runs the kit wasm (`c514d35e…b9e1`) and has the guard on rule 0 before trusting a hold; this check is not built yet. The guard rule and the guard policy cannot be removed, and the account cannot be upgraded.
- **Hold records are not proof on their own.** `install` trusts the rule the account passes in, so any contract that authorizes itself can create hold records, `hold_created` events and a `held_total` in the policy. The policy now refuses a guard on any rule but 0, but a merchant must still check the account and its rules on chain before trusting a hold (four steps in `docs/threat-model.md`, "What a merchant must check"). The SDK does not do this yet.
- **Same-ledger spends are counted conservatively.** All contexts of an auth entry are checked before any of them runs, so the guard keeps a per-ledger sum of the spends it approved and subtracts it from the balance. A second transaction of the same account in the same ledger also sees spends approved for the first, even if the first failed later; it may be rejected (`BelowHeld`, `InsufficientFunds`) and succeed in the next ledger (about 5 s later). In particular, **a spend followed by a new hold in the same ledger can fail**: spend 400 with nothing held, then a 300 hold with 600 left gives `InsufficientFunds`, because the 400 is still counted as pending (test `spend_then_hold_in_two_transactions_of_one_ledger_is_rejected`). Clients must retry a rejected spend or hold once in the next ledger before reporting it as a real failure, and should not submit two spends or holds of one account in the same ledger.
- **Issuer clawback and freeze.** The token issuer (Circle for USDC) can claw back or freeze the account's balance; Arrha cannot prevent that. After a clawback, `balance` can drop below `held_total` and a merchant capture may fail.
- **Every signer of the payer's rule must sign.** The guard requires all signers of the default rule, like an OZ rule without policies. A wallet with two passkeys on the default rule therefore needs both for every payer action. 1-of-n devices would need a threshold design; not built.
- **New holds only against the free balance**, in the guarded token, at most 31 days, at most 14 stored per account (expired or released holds count until the payer removes the rule).
- **Closed hold rules can only be deleted**, not edited. Renaming any rule is allowed.
- **Storage TTL.** Hold and guard entries are extended to 33 days on each read or write; a hold entry always outlives its hold (max 31 days). The guard entry does not live as long as the account: an account idle for longer than 33 days has its guard entry archived; it is restored automatically (with a fee) on the next transaction that touches it.
- **Auth rejections are opaque on chain.** A policy panic inside `__check_auth` reaches the client as `Error(Auth, InvalidAction)`; the specific `ArrhaError` is only visible in diagnostic events. Install errors keep their code.
- **Rule ids** come from the account's counter; the policy keys holds by `(account, rule_id)` and deletes the entry when the rule is removed.

## Web app (`apps/web`)

The app is shaped around the policy design (`HoldBackend` in `apps/web/src/lib/arrha/types.ts` maps each method to the real call), but runs on a mock. Every item below is marked in the UI with a purple dashed **Mock** badge.

- **Hold backend is a mock.** `MockHoldBackend` (`apps/web/src/lib/arrha/mock-backend.ts`) keeps holds in memory and in the browser's `localStorage`. Nothing is sent to Stellar: no `add_context_rule`, no merchant `transfer`, no `policy.release`. It enforces the same rules as the policy (no over-capture including the sum of partials, no capture after expiry, only the hold's merchant can capture or release, approval and payer spends cannot dip into held funds, zero amounts rejected), but nothing enforces them on chain.
- **Rule ids are invented.** The mock assigns context rule ids 1, 2, 3… per account; no rule exists on chain.
- **Holds are only visible in one browser.** The merchant's share link works only in another tab of the same browser, because the mock stores state locally.
- **Balances are invented.** Each wallet starts with 500 test USDC in the mock. Total is not `token.balance`, held is not `policy.held_total`. The token id is a placeholder (`mock:USDC`) until `NEXT_PUBLIC_USDC_SAC_ID` is set.
- **Nothing is signed.** Approval, capture, release and payer sends are recorded without a passkey or merchant signature. The passkey paths (`addHoldRule` via `kit.rules.add` + `signAndSubmitAdmin`, `executeTransfer` via `kit.executeAndSubmit`, `signAuthEntry`) are written against smart-account-kit 0.11.1 but have never run. The policy install-param encoding (`Hold { amount, merchant, token }`, `Guard { token }`) follows the spike and must be checked against the production contract.
- **"Send USDC" is a mock.** It shows the guard rule (held funds cannot be sent) but submits nothing.
- **Demo wallet.** "Try with a demo wallet" makes up a random C-address. It cannot sign anything.
- **Demo merchant.** The merchant console uses a fixed placeholder merchant address and a mock merchant signer. There is no merchant sign-in.
- **Mock guest sees every open request** in the browser, not only the one the link points to.
- **Passkey wallet creation is disabled** until the testnet fee sponsor and the Arrha policy contract exist. smart-account-kit 0.11.1 refuses to deploy a wallet from its shared default deployer; it needs a relayer (`NEXT_PUBLIC_RELAYER_URL`) or a private deployer key, which must never be shipped to the browser. New wallets get the guard as a constructor policy, so the policy id (`NEXT_PUBLIC_ARRHA_POLICY_ID`) is required too. Connecting an existing passkey wallet is wired but untested on a real device.
- **No real-device passkey test yet.** Passkey flows are covered only by the Playwright virtual authenticator helper, and the testnet passkey test is opt-in.

## Fee sponsor and faucet (`packages/relay`)

- **Not mounted yet.** `handleRelay` / `handleFaucet` exist as library handlers; the web app does not serve them yet, so `NEXT_PUBLIC_RELAYER_URL` still has nothing to point at.
- **Only wallet creation and the faucet have run on testnet.** The opt-in test uses the production policy (`CBSNMFRG…OC3Z`): a sponsored wallet deployment and a verified faucet drip pass there. The relay's checks for hold / spend / capture / release / remove calls have only run against a fake network so far; they get their first real run when the web app is wired to the relay.
- **Fee ceiling is 0.25 XLM by default**, set from one measurement (a wallet deployment cost 0.143 XLM on 17 Dec 2026). A testnet fee surge above that makes the relay refuse with `FEE_OVER_CEILING` until it passes or `ARRHA_FEE_CEILING_STROOPS` is raised. The ceiling is per transaction, not a budget: the sponsor's total spend is bounded only by the rate limits.
- **Encodings follow the spike and the production contract's source as of 17 Dec**: install params `Hold{amount, merchant, token}` / `Guard{token}` as `Vec[Symbol, Map]`, the account's `AuthPayload` as `{context_rule_ids, signers}`, and `get_hold` returning a `Hold` map. If the contract or the kit changes these, the allowlist denies (fail closed) until it is updated.
- **Rate limits and the faucet's once-per-wallet record are in memory.** They reset when the process restarts and are not shared between server instances. The store is an interface (`RateLimitStore`) so a persistent one can replace it.
- **Client IP comes from `X-Forwarded-For` / `X-Real-IP`.** That is only trustworthy behind our own proxy; otherwise per-IP limits can be dodged (per-wallet and global limits still apply). No session or captcha check.
- **Only passkey wallets from the kit's shared deployer** are sponsored. Wallets with a G-address (`Delegated`) signer, a custom deployer, or several signers are refused by design.
- **Capture checks the hold by rule id, not the remaining amount or expiry.** The policy contract enforces amount and expiry in simulation; the relay only makes sure the call is a capture by the hold's own merchant on an Arrha hold.
- **Faucet buys testnet USDC on the testnet DEX** (XLM → Circle testnet USDC, direct order book, `sendMax` capped). If the testnet order book is empty or the testnet is reset, the faucet answers 503 until liquidity returns; refill the sponsor with friendbot after a reset (`pnpm --filter @arrha/relay sponsor:init` with a fresh file).
- **Sponsor key** is a friendbot-funded testnet key in `~/.arrha/testnet.env` on the owner's machine. Hosting needs its own copy in the server env.
