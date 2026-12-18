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

- Rate limited (per client IP and globally, in memory) and size limited (64 KB).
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

| Variable                           | Needed for | Value                                                                                       |
| ---------------------------------- | ---------- | ------------------------------------------------------------------------------------------- |
| `ARRHA_FYSTACK_MODE`               | all        | `off` (default), `mock` (CI, offline demo; refused in production) or `sandbox`              |
| `ARRHA_FYSTACK_API_KEY`            | sandbox    | API key from the Fystack sandbox dashboard (Developers, API keys)                           |
| `ARRHA_FYSTACK_API_SECRET`         | sandbox    | Its HMAC secret (shown once when the key is made)                                           |
| `ARRHA_FYSTACK_WORKSPACE_ID`       | sandbox    | Workspace id (UUID), from the sandbox dashboard                                             |
| `ARRHA_FYSTACK_WALLET_ID`          | sandbox    | The settlement wallet (UUID); `pnpm --filter @arrha/web fystack:setup --create` makes one   |
| `ARRHA_FYSTACK_USDC_ASSET_ID`      | sandbox    | Fystack's asset id (UUID) for USDC on Stellar testnet; `fystack:setup` lists the candidates |
| `ARRHA_FYSTACK_WEBHOOK_PUBLIC_KEY` | optional   | Pin the webhook verification key (hex); unset reads it from the API                         |
| `ARRHA_FYSTACK_WEBHOOK_SCHEME`     | optional   | `ed25519` (default, documented) or `hmac` (`@fystack/sdk` 0.2.0)                            |

The desk panel is a build-time switch: `NEXT_PUBLIC_ARRHA_FYSTACK=on`. The relay's
`ARRHA_TRUSTED_PROXY_HOPS` also sets how the webhook rate limit finds the client IP.

## Sandbox run, step by step

1. Put the API key, secret and workspace id in `~/.arrha/fystack.env` (`chmod 600`).
2. `pnpm --filter @arrha/web fystack:setup --create`: creates the settlement wallet and lists
   USDC assets on Stellar networks. Add `ARRHA_FYSTACK_WALLET_ID` and
   `ARRHA_FYSTACK_USDC_ASSET_ID`; run it again to see the deposit address. It prints ids and
   public addresses only.
3. In the Fystack sandbox, opt the wallet in to USDC (the trustline; Fystack 0.5.0 "trustline
   opt-in") and register `https://<host>/api/fystack/webhook` for `deposit.confirmed`. The desk
   checks the trustline on chain and keeps **Send** off until it exists.
4. `ARRHA_FYSTACK_MODE=sandbox NEXT_PUBLIC_ARRHA_FYSTACK=on pnpm dev`, open `/merchant`, capture
   a hold, then **Send to Fystack wallet**. For a local run Fystack must reach the webhook URL
   (a tunnel).

## Tests

- Unit: `apps/web/src/lib/fystack/handler.test.ts`: request signing, config (missing variables
  named, values never echoed, mock refused in production), webhook valid, invalid, missing,
  tampered and replayed signatures, idempotency, other wallet/asset/address, size and rate
  limits, key fetch failure (503), key rotation, the HMAC scheme, flag off (404 everywhere).
- E2E on the mock adapter: `apps/web/e2e/fystack.spec.ts` (a second dev server with
  `ARRHA_FYSTACK_MODE=mock`: send, refused unsigned and forged webhooks, signed webhook,
  replay, "Received in Fystack wallet") and `apps/web/e2e/fystack-off.spec.ts` (flag off: no
  panel, routes 404).
