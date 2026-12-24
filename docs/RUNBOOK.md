# Runbook: keeping the testnet demo alive

For the owner, without help from a developer. Everything here is Stellar testnet: test money only.
Stellar wipes its test network two to four times a year and announces it about two weeks ahead
([status.stellar.org](https://status.stellar.org)). Every account, contract and balance is then gone.
Arrha can come back at the same addresses, so nothing has to be rebuilt.

Type the commands in Terminal on your Mac, in the project folder
(`cd ~/Projects/arrha`), one at a time.

**On the server** means a second Terminal window, opened like this. The address comes from this Mac's
own SSH settings, so it is not written here:

```bash
ssh "root@$(awk '/^Host [0-9]/{print $2; exit}' ~/.ssh/config)"
```

If that Mac is not at hand: hosting company's panel, the VPS, Browser terminal. The server also runs
other projects. Type there only the commands from this page and from [`OPERATIONS.md`](OPERATIONS.md),
and leave with `exit`.

## Backup

Do this now, and again whenever a key changes. Copy these to a password manager or an encrypted
disk, never to chat, mail or git:

| File                                             | What it is                                                    | Without it                                                               |
| ------------------------------------------------ | ------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `~/.config/stellar/identity/arrha-deployer.toml` | The key that can put the contracts back at the same addresses | New addresses, so a developer has to change the code and release the app |
| `/etc/arrha/app.env` on the server               | The app's settings: fee sponsor key, limits, beta codes       | The settings have to be written again                                    |
| `~/.arrha/testnet.env`                           | The same kind of settings for this Mac                        | Only local runs stop                                                     |

## The day a reset is announced

1. Put the reset date in your calendar, and the day after it as "bring Arrha back".
2. Run `pnpm testnet:recover --check`. It only looks. The last line must say that everything is
   there, and "the deployer's key on this computer" must say `ok`. If not, put back your backup now.
3. Do not plan a demo or a jury visit for the reset day and the two days after it.
4. Run `pnpm testnet:evidence`. It keeps a copy of every transaction our documents cite, in
   `docs/evidence`. After a reset the links to the explorer stop working; the copies stay. Commit
   the change if there is one.

## Reset day

1. Wait until status.stellar.org says that the reset is finished.
2. `git pull && pnpm install`
3. `pnpm testnet:recover`. It takes a few minutes. It looks first and does only what is missing, so
   if it stops, run it again.
4. On the server: `systemctl start arrha-refill`. It funds the fee sponsor's account again (it also
   does so by itself within 10 minutes).
5. On the server: `systemctl restart arrha-app`, so that the app forgets what it remembered of the old
   network.
6. On the server: `systemctl start arrha-ttl-extend`. It pays the new contracts' storage about 180 days
   ahead. No message means that it worked; else read `journalctl -u arrha-ttl-extend -n 20 --no-pager`.
7. On the server: `systemctl start arrha-status`, then `cat /var/www/arrha.app/ops/status.json`.
   Everything must be `true`. The alarm mails stop with the next run.

What the last lines of step 3 mean:

| Exit code | Meaning                                                         | What to do                                        |
| --------- | --------------------------------------------------------------- | ------------------------------------------------- |
| 0         | Everything is there                                             | Go to "How to see that it worked"                 |
| 2         | The contracts are back, but something outside Arrha is missing  | Read the lines it printed, and the sections below |
| 1         | It failed or refused, for example because testnet is still down | Try again in an hour                              |

If it says that the **passkey verifier's address runs other code**, somebody took that address first.
Arrha then uses its own copy at a new address, which it prints. The contracts are fine, but the app
must be released with that address: this one needs a developer (or Claude).

## How to see that it worked

1. `pnpm testnet:recover --check` ends with exit code 0.
2. `node scripts/live-check/live-check.mjs --quick` shows `ok` on every line. A warning about Circle's
   test USDC is all right ("Circle's test USDC is not back").
3. On your phone open [arrha.app](https://arrha.app), enter a beta code, create a new wallet, take
   test USDC, then run the guided demo to the end: approve, charge, done.
4. Old visitors see "Time for a new test wallet", and an old front desk says "The test network was
   reset". That is right: their test wallets and holds are gone.

## Circle's test USDC is not back

The test dollars come from Circle, not from us. After a reset Circle has to create its account again,
and somebody has to sell test USDC on the test exchange, where our faucet buys it. Both can take days.

- **Works:** the contracts, creating a wallet, the website.
- **Does not work:** "Get test USDC", so nothing can be held or charged.
- **What to do:** run `pnpm testnet:recover --check` once a day; it says when it is back. If you must
  show something meanwhile, run `pnpm demo:offline` on your Mac. It is the same screens with pretend
  money, and says so on every page. If only the exchange is empty, Circle's own faucet
  ([faucet.circle.com](https://faucet.circle.com), Stellar testnet) can send test USDC to the fee
  sponsor's address, and our faucet hands that out first.

We do not use a token of our own instead: the contracts are tied to Circle's test USDC, and it would
need other contracts and another release.

## Rent spike

Testnet charges rent for storage. On 22 Dec 2026 it rose about 200 times in a day. You see it as
"This step costs more than the demo covers right now" in the app, or as `ttl-extend: refused` in the
server's log.

- Nothing is lost. The contracts are paid about 180 days ahead, so there is time to wait.
- Look at the prices with `pnpm check:fees`. If they stay high for days, the limits in
  `/etc/arrha/app.env` (`ARRHA_FEE_CEILING_...` and the daily budget) have to go up, then
  `sudo systemctl restart arrha-app`. Test XLM is free, so a higher limit costs no real money.
- To pay the rent by hand with a higher limit, see
  [`deploy/app/README.md`](../deploy/app/README.md), "TTL upkeep timer".

## The fee sponsor is empty

The sponsor pays every guest's network fee in test XLM. The server refills it from Friendbot every 10
minutes, also after a reset. If the app says that it cannot pay fees:

1. `systemctl list-timers arrha-refill.timer` on the server: it must show a next run.
2. `sudo systemctl start arrha-refill.service`, then
   `journalctl -u arrha-refill -n 20 --no-pager`. The last line shows the balance.
3. "ALARM" there means that Friendbot does not answer. It is Stellar's service; wait and try again.

## What has been tried and what has not

On 25 Dec 2026 `pnpm testnet:recover --rehearse` ran on testnet with throwaway keys: it put all
contracts back from nothing, a full hold ran against the rehearsed policy, and a second run found nothing to do. The
cases "Circle's account is missing" and "somebody took the verifier's address" were rehearsed too. A
real network reset, buying Circle's test USDC after one, and the steps on the server have not been
tried: there was no reset since this was written.
