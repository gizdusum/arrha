# apps/web

Next.js 16 app (App Router, TypeScript) with two personas. Built on Stellar. Testnet only.

- **Merchant console** (`/merchant`): hotel front desk. Request a hold (amount, how long), share a link or QR, list open holds, capture a partial amount (optionally releasing the rest) or release everything.
- **Guest wallet** (`/wallet`): passkey smart account on testnet, available / held / total USDC, hold requests with Approve and Decline, active holds (with rule id), send USDC (cannot touch held funds), history.

## Run

```bash
pnpm demo           # from the repo root: install, check testnet, create the sponsor key once, start http://localhost:3100
pnpm demo:offline   # the same pages on the mock backend: no internet, no key, nothing on chain
```

By default the app runs on Stellar testnet (`NEXT_PUBLIC_ARRHA_BACKEND=smart-account`): every public value (policy, factory, USDC SAC, relay path) has a code default in `src/lib/arrha/config.ts`, also listed in `.env.example`. This app serves the relay (`packages/relay`) at `/api/relay` and `/api/faucet`, and the server reads the sponsor key from `~/.arrha/testnet.env` (written by `pnpm demo` on first run). The guest creates a passkey wallet (deployed through the relay, with the Arrha guard on rule 0) and gets 50 test USDC from the faucet. The merchant console makes a testnet merchant key in the browser tab (kept in `sessionStorage`, gone when the tab closes) and sets it up (friendbot + USDC trustline). `NEXT_PUBLIC_ARRHA_BACKEND=mock` selects the offline mock backend.

**Phone test.** A passkey belongs to a host. Serve the app over HTTPS on a host the phone can reach (for example a tunnel), and set `NEXT_PUBLIC_WEBAUTHN_RP_ID` to that host (or leave it empty to use the page's host).

## Tests

```bash
pnpm --filter @arrha/web test              # unit tests (node:test): mock rules, policy encoding, verification, backend mapping
pnpm --filter @arrha/web test:e2e          # Playwright smoke + full mock flow (first run: pnpm exec playwright install chromium)
pnpm --filter @arrha/web test:e2e:testnet  # manual: the whole flow on Stellar testnet through the real relay (E2E_BASE_URL=http://localhost:3100 to use a running pnpm demo)
```

`e2e/helpers/webauthn.ts` adds a virtual WebAuthn authenticator (Chromium CDP). `e2e/hold-flow.testnet.spec.ts` (run only by `playwright.testnet.config.ts`) creates a passkey wallet through the relay, gets faucet USDC, approves a 20 USDC hold, sends 1 USDC through `execute`, captures 5, has a 16 USDC over-capture refused by the network and releases the rest.

The policy install params are checked against the deployed contract's own spec: `scripts/extract-policy-spec.mjs` writes `src/lib/arrha/chain/policy-spec.ts` from the built `arrha_policy.wasm`, and `encoding.test.ts` compares our encoding with the spec's.

## Structure

```
src/lib/arrha/          The only door to holds
  types.ts              HoldBackend interface, HoldRecord, PayerSigner
  mock-backend.ts       MockHoldBackend (in memory + localStorage)   ← MOCK, offline demo
  chain/                SmartAccountHoldBackend on testnet:
    smart-account-backend.ts  the backend: requests, listing, composes the modules below
    payer-ops.ts              approve (at most once per request) and spend via execute
    merchant-ops.ts           verify, capture, release; logged only once the chain shows it
    chain-session.ts          confirm sent transactions; cached ledger clock
    ledger-time.ts            expiry in slow ledgers, so a hold ends by the time shown
    local-store.ts            requests and merchant scan in localStorage, merged across tabs
    records.ts                HoldRecords from requests and on-chain holds
    merchant-scan.ts          the merchant's holds from hold_created events
    errors.ts                 ChainError with stable codes
    encoding.ts               rule names (contract encodings come from @arrha/sdk)
    reader.ts                 read-only chain access (simulation, events, ledgers, tx status)
    verify.ts                 @arrha/sdk verifyHold with the app's factory, merchant messages
    merchant.ts               capture / release via SDK builders + authorizeForRule, merchant setup
    relay-client.ts           /api/relay and /api/faucet client
    send.ts                   relay submission with the SDK's withNextLedgerRetry; explains refusals
    requests.ts               hold request <-> share link
  index.ts              getHoldBackend(): picks the backend from NEXT_PUBLIC_ARRHA_BACKEND
  react.ts              useHoldBackend / useHolds / useBalances
  xdr.ts                base64 auth-entry parser (handles V2 address credentials)
  amount.ts, config.ts  USDC 7-decimal helpers, zod-validated public config
src/lib/passkey/        factory wallets (relay-sent factory.deploy), kit 0.11.1 passkey signing, client only
src/lib/merchant/       merchant identity (mock placeholder, or testnet demo key)
src/app/api/[endpoint]/ /api/relay and /api/faucet (packages/relay, Node runtime)
src/app/merchant/       merchant console
src/app/wallet/         guest wallet
src/components/arri/    Arri, the mascot (hand-drawn SVG rig, <Arri state size />), and CounterScene,
                        the landing's scroll story; preview at /design-system/arri (dev only)
```

Pages never call the chain directly. The spike chose the non-custodial policy design (`docs/spike-results.md`); `HoldBackend` documents the real call behind each method:

| Method                                              | On chain                                                                                                                                            |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `approveHold`                                       | payer passkey signs `buildHoldRule`: `add_context_rule(CallContract(token), name, valid_until, [Delegated(merchant)], {policy: Hold{…}})`           |
| `capture`                                           | merchant verifies the hold, then signs `token.transfer(account → merchant, amount)` with `contextRuleIds: [ruleId]`; `final` then releases the rest |
| `release`                                           | merchant: `policy.release(account, ruleId)`                                                                                                         |
| `getBalances`                                       | `token.balance(account)`; held = `policy.held_total(account)`                                                                                       |
| `payerTransfer`                                     | payer passkey signs `buildSpend`: `execute(token, "transfer", …)`, never a direct transfer; no `approve`                                            |
| `createHoldRequest`, `cancelRequest`, `declineHold` | off-chain                                                                                                                                           |

New wallets get the policy's guard role as a constructor policy on the default rule. `SmartAccountHoldBackend` implements this table; `getHoldBackend()` returns it when `NEXT_PUBLIC_ARRHA_BACKEND=smart-account`. Every submission goes through the relay, which pays the fee.

Boundary rule: XDR crosses module boundaries as base64 strings only (`PayerSigner.signAuthEntry(b64) → b64`), because stellar-sdk can load twice in a Next.js bundle and break `instanceof`.

## What is mocked

With the mock backend (the default), every mocked path shows an orchid dashed **Mock** badge in the UI. On the smart-account backend the demo merchant key in the browser is the main shortcut. See `docs/LIMITATIONS.md` for the full list.
