# apps/web

Next.js 16 app (App Router, TypeScript) with two personas. Built on Stellar. Testnet only.

- **Merchant console** (`/merchant`): hotel front desk. Request a hold (amount, how long), share a link or QR, list open holds, capture a partial amount (optionally releasing the rest) or release everything.
- **Guest wallet** (`/wallet`): passkey smart account on testnet, available / held / total USDC, hold requests with Approve and Decline, active holds, history.

## Run

```bash
pnpm install
pnpm dev            # from the repo root: http://localhost:3100
```

Optional: copy `.env.example` to `.env.local`. All values are public testnet values; defaults work without it.

## Tests

```bash
pnpm --filter @arrha/web test       # unit tests (node:test): mock backend rules, XDR parser
pnpm --filter @arrha/web test:e2e   # Playwright smoke + full mock flow (first run: pnpm exec playwright install chromium)
```

`e2e/helpers/webauthn.ts` adds a virtual WebAuthn authenticator (Chromium CDP) for passkey tests. `e2e/passkey-testnet.spec.ts` creates a real smart account on testnet; it is skipped unless `E2E_TESTNET=1` and `NEXT_PUBLIC_RELAYER_URL` are set.

## Structure

```
src/lib/arrha/          The only door to holds
  types.ts              HoldBackend interface, HoldRecord, PayerSigner
  mock-backend.ts       MockHoldBackend (in memory + localStorage)   ← MOCK
  index.ts              getHoldBackend(): picks the backend from NEXT_PUBLIC_ARRHA_BACKEND
  react.ts              useHoldBackend / useHolds / useBalances
  xdr.ts                base64 auth-entry parser (handles V2 address credentials)
  amount.ts, config.ts  USDC 7-decimal helpers, zod-validated public config
src/lib/passkey/        smart-account-kit 0.11.1, dynamic import, client only
src/app/merchant/       merchant console
src/app/wallet/         guest wallet
```

Pages never call the chain directly. When the spike picks a design (smart-account policies or escrow), it ships as one more `HoldBackend` implementation and `getHoldBackend()` returns it; no page changes.

Boundary rule: XDR crosses module boundaries as base64 strings only (`PayerSigner.signAuthEntry(b64) → b64`), because stellar-sdk can load twice in a Next.js bundle and break `instanceof`.

## What is mocked

Every mocked path shows a purple dashed **Mock** badge in the UI. See `docs/LIMITATIONS.md` for the full list.
