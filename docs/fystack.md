# Fystack settlement (Build Your Bridge)

The merchant desk can move captured USDC on to a [Fystack](https://fystack.io) custody wallet,
and shows when Fystack reports the deposit. Stellar testnet and the Fystack sandbox only. Off by
default: with the flag off nothing in the app changes.

## Design: a second payment after the capture

The hold policy pays every capture to the hold's merchant: `capture` checks
`from == account && to == hold.merchant` (`contracts/arrha-policy/src/hold.rs`), and
`hold.merchant` is the rule's only `Delegated` signer, the desk key. A capture therefore cannot
pay a Fystack address directly, and changing that would need a contract change and a new
deployment, which is out of scope for this integration.

So the desk does it in two steps:

1. **Capture** as before: guest wallet to the desk account, signed by the desk key, under the
   hold rule.
2. **Send to Fystack wallet**: a plain Stellar USDC payment from the desk account to the
   Fystack wallet's deposit address, signed by the desk key, fee paid by the desk account. It
   can only move the desk's own balance. Guest funds stay in the guest's wallet under the hold
   rule and are never touched; nothing is automatic, the merchant presses the button.

The payment is never paid twice by a retry. It is signed with ledger bounds (it can land only
in the next 12 ledgers, about 60 s), recorded in the desk as pending with its hash before it is
sent, and followed by hash until its outcome is certain: confirmed, failed, or expired (never
included, so no USDC moved). A lost answer or a slow ledger leaves it pending, "Status unknown",
and **Send** stays off until it resolves, also after a reload (`apps/web/src/lib/arrha/chain/payment.ts`).
Several desk tabs share one record: "check pending, record pending, submit" runs under a cross-tab
lock (`navigator.locks`, or a short localStorage lease where that is missing), the guard reads
storage again right before signing, saves merge instead of overwrite, and other tabs update on the
`storage` event. If the browser refuses storage, **Send** stays off with a clear message, since the
reload protection would be lost. Signing and sending each give up after 15 s (a hung RPC
cannot hold the lock; a timeout while sending counts as a lost answer and stays pending), a tab
waiting for the lock gives up after 15 s too, the localStorage lease is renewed while held, and a
payment's state only moves forward, so a tab closed mid-send never undoes another tab's result.

A payment whose outcome is "unknown" (the RPC no longer keeps the ledgers it could have landed in)
may still have landed, so it blocks a new send too. The desk shows its transaction link and two
ways out. **Check again** resolves it only on proof from the chain: found ("confirmed" or
"failed"), or the desk account's sequence number still below the payment's own after its last
ledger, so it can never land ("expired"). Or the merchant ticks "I checked this transaction and it
did not land. If it did, a new payment pays the Fystack wallet twice." and presses **Allow a new
payment**; that acknowledgement is stored with the record. The tick belongs to one transaction and is cleared by
**Check again**; the re-check and the acknowledgement are written under the same cross-tab lock.

A stored list that does not parse, or holds any record the desk did not write, fails closed too:
it may hide an unresolved payment, so **Send** is off, the value is never overwritten, and a copy
is kept under `arrha.fystack-settlements.v2.unreadable`. Only after the merchant ticks that they
checked the desk's recent payments does **Keep it aside and start a new list** clear it (after the
copy is written and read back).

Then Fystack sees the deposit and calls the webhook; the desk shows **Received in Fystack
wallet** next to the transaction link.

```
guest wallet --capture (hold rule)--> desk account --USDC payment--> Fystack wallet
                                                                         |
                                            /api/fystack/webhook <-------+ deposit.confirmed
```

## What talks to Fystack

All Fystack calls are server side, in `apps/web/src/lib/fystack/` behind
`apps/web/src/app/api/fystack/[action]/route.ts`. The API key and secret never reach the
browser.

| Route                             | What it does                                                                                                                         |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /api/fystack/wallet`         | Reads the settlement wallet's Stellar deposit address from Fystack (`GET /wallets/:id/deposit-address?asset_id=`), cached 5 minutes. |
| `GET /api/fystack/settlement?tx=` | Whether a signed `deposit.confirmed` arrived for that transaction.                                                                   |
| `POST /api/fystack/webhook`       | Fystack's deposit webhook (below).                                                                                                   |

Requests to Fystack are signed with the API key's HMAC secret as Fystack documents
(`ACCESS-API-KEY`, `ACCESS-TIMESTAMP`, `ACCESS-SIGN`). The official `@fystack/sdk` (0.2.0) is
not used: it has no Stellar address type yet and pulls in EVM and Solana libraries.

### Webhook

- Rate limited in memory. Deliveries that fail the checks (unsigned, bad signature, not JSON,
  too large) count against their sender only: after 20 in a minute that address is refused
  before any check, so junk from a few addresses cannot use up the budget real deliveries need.
  The global budget counts verified deliveries only.
- Size limited (64 KB), cut while the body streams in, not after it is read.
- **Fail-closed signature check.** `x-webhook-signature` (hex) must verify over the event with
  its keys sorted (Fystack's canonical form). Default scheme: Ed25519 with the workspace's
  verification key, read from `GET /workspaces/:id/webhook-verification-key` (or pinned with
  `ARRHA_FYSTACK_WEBHOOK_PUBLIC_KEY`). A missing, malformed or wrong signature is a 401; if the
  key cannot be read the answer is 503 and Fystack retries. `@fystack/sdk` 0.2.0 verifies
  webhooks with HMAC-SHA256 and the API secret instead; `ARRHA_FYSTACK_WEBHOOK_SCHEME=hmac`
  switches to that if real deliveries use it.
- **Idempotent.** A delivery counts once (`payload.idempotency_key`, else `payload.id`); a
  replay is acknowledged with `{ ok: true, duplicate: true }` and changes nothing. Fystack sends
  no timestamp, so replays cannot be refused by age; they are harmless instead.
- Only `deposit.confirmed` for the configured wallet, the configured USDC asset and the
  wallet's own deposit address is recorded. Other signed events are acknowledged and ignored.
- Nothing from the request (body, headers, signature) is logged.

## Settings

Server settings are read from `~/.arrha/fystack.env` (git-ignored, on the owner's machine) with
the process env on top. Never commit that file.

| Variable                           | Needed for | Value                                                                                              |
| ---------------------------------- | ---------- | -------------------------------------------------------------------------------------------------- |
| `ARRHA_FYSTACK_MODE`               | all        | `off` (default), `mock` (CI, offline demo; refused in production) or `sandbox`                     |
| `ARRHA_FYSTACK_API_KEY`            | sandbox    | API key from the Fystack sandbox dashboard (Developers, API keys)                                  |
| `ARRHA_FYSTACK_API_SECRET`         | sandbox    | Its HMAC secret (shown once when the key is made)                                                  |
| `ARRHA_FYSTACK_WORKSPACE_ID`       | sandbox    | Workspace id (UUID), from the sandbox dashboard                                                    |
| `ARRHA_FYSTACK_WALLET_ID`          | sandbox    | The settlement wallet (UUID), made in the Fystack dashboard; `fystack:setup` lists them            |
| `ARRHA_FYSTACK_USDC_ASSET_ID`      | sandbox    | Fystack's asset id for USDC on Stellar testnet: `e1f2a3b4-c5d6-4e7f-8a9b-0c1d2e3f4a5b` (see below) |
| `ARRHA_FYSTACK_WEBHOOK_PUBLIC_KEY` | optional   | Pin the webhook verification key (hex); unset reads it from the API                                |
| `ARRHA_FYSTACK_WEBHOOK_SCHEME`     | optional   | `ed25519` (default, documented) or `hmac` (`@fystack/sdk` 0.2.0)                                   |

The asset id looks like a placeholder but is the real one: Fystack's sandbox returns it for "USDC,
USD Coin (Stellar testnet)", issuer `GBBD47IF…LLFLA5`, network "Stellar Testnet", from both the
signed and the public `GET /assets` (checked 18 Dec 2026). Test fixtures use all-zero ids and the
all-zero Stellar key instead, so they cannot be mistaken for live values.

Settings are read again 30 s after a failure (not kept until a restart). With the mode off or
unset the routes answer 404 even if the settings file cannot be read.

**API key role.** A Server Secret (HMAC) key with the read-only **Viewer** role is enough. At run
time the app makes two calls, both reads: `GET /wallets/:id/deposit-address?asset_id=` and
`GET /workspaces/:id/webhook-verification-key`. Both were checked with a Viewer key on 18 Dec 2026. Only `fystack:setup --create` (making a wallet) needs write access; the desk never calls it.

The settlement panel lives on the desk's own **Settlement** page, `/merchant/settlement`, linked
from the desk header as **Settlement (Fystack)**. It is a build-time switch:
`NEXT_PUBLIC_ARRHA_FYSTACK=on` (off: no link, and the page says so). The relay's
`ARRHA_TRUSTED_PROXY_HOPS` also sets how the webhook rate limit finds the client IP.

## Sandbox run, step by step

1. Make the Stellar testnet wallet in the Fystack sandbox dashboard and opt it in to USDC (the
   trustline; Fystack 0.5.0 "trustline opt-in"). The desk checks the trustline on chain and keeps
   **Send** off until it exists.
2. Put the API key, secret, workspace id and wallet id in `~/.arrha/fystack.env` (`chmod 600`).
3. `pnpm --filter @arrha/web fystack:setup` (read only): lists USDC assets on Stellar networks,
   the workspace's wallets with their Stellar deposit addresses, and checks the two run-time
   calls. It prints ids and public addresses only. Add `ARRHA_FYSTACK_USDC_ASSET_ID`.
4. Register `https://<host>/api/fystack/webhook` for `deposit.confirmed` in the dashboard.
5. `ARRHA_FYSTACK_MODE=sandbox NEXT_PUBLIC_ARRHA_FYSTACK=on pnpm dev`, open `/merchant`, capture
   a hold, then **Send to Fystack wallet**. For a local run Fystack must reach the webhook URL
   (a tunnel or staging).

## Sandbox run, 18 Dec 2026

- Fystack wallet `Arrha Merchant Settlement` (MPC), Stellar testnet deposit address
  `GDY23KDBC3CH3QLEDBXSMAYPDO6AHMS6WQXK4JJXRTVMH42QW2C5MYPO`, read through the API with a Viewer
  key; USDC trustline in place (Circle testnet USDC, issuer `GBBD47IF…LLFLA5`).
- Settlement payment of 1 USDC built, sent and followed by this branch's code
  (`prepareUsdcPayment`, `submitPayment`, `followPayment`) from a throwaway testnet desk account
  `GC7GL5BQ…SSVCCBA7`: tx
  [`ac3425bffd0799a30bee68cffc06555a3904a50fc5e5ff27f9838713a378abca`](https://stellar.expert/explorer/testnet/tx/ac3425bffd0799a30bee68cffc06555a3904a50fc5e5ff27f9838713a378abca),
  confirmed. The account got its test USDC through the testnet DEX in tx
  [`c8f7a748…6ff7bb0`](https://stellar.expert/explorer/testnet/tx/c8f7a748a091fbd553cabde3f333a9cdedfb0d9d615bee21ba57489276ff7bb0).
- Fystack's API then showed the wallet holding 1 USDC on `STELLAR_TESTNET`
  (`GET /wallets/:id/balances`).
- **Through the desk UI**: a local desk (`ARRHA_FYSTACK_MODE=sandbox`, smart-account backend)
  set up its testnet account, got 2 test USDC (testnet DEX, tx
  [`dfde9925…57e35a98`](https://stellar.expert/explorer/testnet/tx/dfde9925894cc28fd9375a8ef5c49715607b65849531fe302349b6db57e35a98);
  no guest hold in this run), read the Fystack wallet and its trustline, and **Send to Fystack
  wallet** paid 1.5 USDC: tx
  [`ec027d108f39c5cf848da1dbf535bc7685cf54cdf17e21ea5dab01432803a563`](https://stellar.expert/explorer/testnet/tx/ec027d108f39c5cf848da1dbf535bc7685cf54cdf17e21ea5dab01432803a563),
  confirmed (ledger bounds 6320612 to 6320624). Fystack's API then showed 2.5 USDC in the
  wallet. `GET /api/fystack/settlement?tx=ec027d…a563` answered `{ "received": false }`, as
  expected with no webhook registered.
- Every run-time call (deposit address, webhook verification key) worked with the Viewer key.
- Found on the way: Fystack refuses a signature it has already seen ("Request signature already
  used", 401), and two identical requests in the same second sign the same. The client now
  gives each identical request its own second, and concurrent wallet reads share one request.
- A real webhook delivery could not be tested in this run: it was local, so Fystack had no URL to
  call. See the staging run below.

## Staging run with the webhook, 19 Dec 2026 (Istanbul)

- The webhook was registered for `https://staging.arrha.app/api/fystack/webhook` (nginx lets
  `POST` to that path past the staging basic auth, nothing else).
- The staging desk's **Send to Fystack wallet** paid 0.5 USDC from desk account
  `GDTUYPYJ…NKC65` to the Fystack deposit address `GDY23KDB…C5MYPO`: tx
  [`2d26be3cdafc391a545b931295d68fa4293826fa4955f26820799ba242469013`](https://stellar.expert/explorer/testnet/tx/2d26be3cdafc391a545b931295d68fa4293826fa4955f26820799ba242469013),
  ledger 6321668, 01:13:15 Istanbul on 19 Dec (22:13:15 UTC on 18 Dec). Checked on Horizon
  testnet: one payment, Circle testnet USDC, successful.
- Fystack delivered **Deposit Confirmed** for that transaction to
  `https://staging.arrha.app/api/fystack/webhook` at 01:13:29 Istanbul. The app verified the
  Ed25519 signature (the default scheme) and answered 200, and
  `GET /api/fystack/settlement?tx=2d26be3c…42469013` then returned `{ "received": true }`, so the
  desk row showed **Received in Fystack wallet**. This confirms the canonical form and the
  signature scheme against a real delivery.
- The receipt itself lives only in the server's memory: a restart of the staging service forgets
  it, and the repository keeps no copy of the delivery. The payment stays checkable on chain.

## Tests

- Unit: `apps/web/src/lib/fystack/settlements.test.ts`: payment outcome rules and the send
  flow: slow inclusion past 30 s, lookup errors after acceptance (stay pending, never "not
  sent"), retry blocked while a payment is pending, a refusal removes the entry, two tabs sending at
  once (one payment), storage that throws (nothing signed), a re-render mid-follow, and an e2e
  with two desk pages in one browser context.
- Unit: `apps/web/src/lib/fystack/handler.test.ts`: per-sender failure budget, verified-only
  global budget, streamed size cap, off or unset with an unreadable settings file, request signing, config (missing variables
  named, values never echoed, mock refused in production), webhook valid, invalid, missing,
  tampered and replayed signatures, idempotency, other wallet/asset/address, size and rate
  limits, key fetch failure (503), key rotation, the HMAC scheme, flag off (404 everywhere).
- E2E on the mock adapter: `apps/web/e2e/fystack.spec.ts` (a second dev server with
  `ARRHA_FYSTACK_MODE=mock`: send, refused unsigned and forged webhooks, signed webhook,
  replay, "Received in Fystack wallet") and `apps/web/e2e/fystack-off.spec.ts` (flag off: no
  panel, routes 404).
