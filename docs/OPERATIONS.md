# Operations: the alarm, backups, certificates, disk, reboot

How the live testnet service (arrha.app) looks after itself and what to do when it asks for help.
Everything here is Arrha-only: the server is shared, so touch only units, files and logs named
`arrha`. Server commands run as root on the server; the others run from a checkout.

| What runs by itself                                         | Where                            | How often                            |
| ----------------------------------------------------------- | -------------------------------- | ------------------------------------ |
| Public check, mails the owner when something is wrong       | GitHub Actions, `live-check.yml` | every 3 hours, extras on Monday      |
| Known advisories in the dependencies, mails the owner       | GitHub Actions, `scans.yml`      | Tuesday, and when a lockfile changes |
| Public status file, `https://arrha.app/ops/status.json`     | server, `arrha-status.timer`     | every 15 minutes                     |
| Backup of the relay database, usage counts and settings     | server, `arrha-backup.timer`     | daily about 04:30, newest 14         |
| TTL of the policy and factory, kept at about 180 days       | server, `arrha-ttl-extend.timer` | daily, between 00:00 and 04:00       |
| Sponsor kept above 200,000 test XLM                         | server, `arrha-refill.timer`     | every 10 minutes                     |
| Certificates, renewed at 30 days left, then an nginx reload | server, `certbot.timer`          | twice a day                          |
| Watch over the holds, mails when a promise is broken        | GitHub Actions, `hold-watch.yml` | every 6 hours                        |

## The alarm mail came

GitHub's mail says **Live check: failed**. Open the run: its summary starts with one line, the
reason, and links to the section below. Every check has already been tried 4 times over about 4
minutes, so it was not one slow answer. If the next run (3 hours later) is green, it healed itself.

See the present state at any time from a checkout; it needs no secret and no install:

```bash
node scripts/live-check/live-check.mjs --quick
node scripts/live-check/live-check.mjs --weekly --quick
```

Mails go to the person who last changed the `cron` lines of the workflow, if that person's
[GitHub notification settings](https://github.com/settings/notifications) have email on for
Actions.

### Testing the alarm

GitHub, Actions, Live check, Run workflow, tick "Fail on purpose". The run fails within a minute
and the mail goes to whoever started it. Do this once after the workflow is on `main`.

### The site or the app does not answer

```bash
systemctl status arrha-app --no-pager
journalctl -u arrha-app -n 50 --no-pager
```

- Not running: `systemctl restart arrha-app`, then `curl -sI http://127.0.0.1:8791/ | head -1`.
- Running, yet unreachable from outside: `nginx -t`, and the server's state at the hosting company
  (is the plan paid, is the server up). If only the network path is bad, turn on the Cloudflare
  proxy for the `arrha.app` and `www` records (never for mail records), and off again afterwards.
- Broken since a release: roll back ([`deploy/app/README.md`](../deploy/app/README.md), "Rollback").

### The app's testnet reads stand still

The site answers but `/api/chain/contracts` is old or says `ok: false`, while the public RPC works.
Look at the app's log as above; restart `arrha-app` if it does not recover within the hour.

### Testnet itself does not answer

The public testnet RPC or Horizon is down. That is not ours: see
[status.stellar.org](https://status.stellar.org). Nothing to do unless it lasts more than a day.

### Testnet was reset

Testnet started again from nothing and the policy or the factory is not there. Follow the
[runbook, "Reset day"](RUNBOOK.md#reset-day): one command brings Arrha back at the same addresses, with
no new release. The alarm stops by itself once both contracts are back.

The mail leaves out what a reset explains (missing contracts, an empty sponsor, reads that fail) and
still names a problem with the site, the certificate or the server. While Circle's test USDC is
missing, the run is green with a warning: there is nothing for us to do
([runbook](RUNBOOK.md#circles-test-usdc-is-not-back)).

### A testnet reset is announced

The weekly run found a date on [the networks page](https://developers.stellar.org/docs/networks).
Read the page and follow the [runbook](RUNBOOK.md#the-day-a-reset-is-announced) (resets are at 17:00 UTC). The mail repeats each Monday until the day has passed. A yellow warning in place of a
failure means only that the page changed and the script could not read it: look once by hand.

### A contract is close to archival

An entry has less than 14 days left. For the policy or the factory, the daily job has not worked for
months: read why, then run it.

```bash
journalctl -u arrha-ttl-extend -n 30 --no-pager
systemctl start arrha-ttl-extend.service
```

`testnet was reset` (exit code 3, no more tries) means the runbook comes first.
`refused: ... is over --max-xlm` means rent rose. The line above it is the quote. If the sponsor can
pay it, run the job once with a higher cap ([`deploy/app/README.md`](../deploy/app/README.md), "TTL
upkeep timer"). The verifier, the wallet code and the USDC contract are shared and not ours, and the
job does not extend them; anyone may:
`stellar contract extend --id <id> --ledgers-to-extend 3110000 --network testnet --source <key>`.

An entry already archived is not lost: `stellar contract restore --id <id> --network testnet
--source <key>`, then extend it.

### The sponsor is low

The refill has not kept up; Friendbot is probably down or limiting us.

```bash
journalctl -u arrha-refill -n 20 --no-pager
systemctl start arrha-refill.service
```

Never lower the fee ceilings or budgets because of this.

### The certificate was not renewed

See "Certificates" below.

### The server's status file reports a problem

The reason names the check:

| Check    | It is false when                                                       | Do                                                                                    |
| -------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `units`  | the app, the waitlist or a timer is not active, or the backup failed   | `systemctl list-units --all 'arrha*' --no-pager`, then the unit's journal             |
| `ttl`    | the TTL job has not succeeded for 7 days                               | "A contract is close to archival" (there is time: about 170 days)                     |
| `refill` | the refill has not succeeded for 3 hours                               | "The sponsor is low"                                                                  |
| `disk`   | the disk is more than 90% full                                         | "Disk" below                                                                          |
| `backup` | the newest backup is older than 48 hours                               | `journalctl -u arrha-backup -n 20 --no-pager`, `systemctl start arrha-backup.service` |
| `relay`  | the app's fee sponsor could not have paid for a new wallet for an hour | "The fee sponsor cannot serve" below                                                  |

A file that is old means `arrha-status.timer` has stopped or the server is in trouble:
`systemctl status arrha-status.timer arrha-status.service --no-pager`. After a repair, refresh it with
`systemctl start arrha-status.service`. A job that has failed stays "failed" until its next success;
start it by hand to clear it.

#### The fee sponsor cannot serve

Every 15 minutes the server asks its own app for `/api/health`. The app takes a made-up wallet creation
through the real checks, simulation, fee ceiling and signature, stops before sending, and looks at
today's fee budget and at its queue. It spends nothing. The answer is not open to the internet, and an
app release from before 25 Dec 2026 does not have it: then the check is left out and the run shows a
warning. The reason is in the journal:

```bash
journalctl -u arrha-status -n 20 --no-pager | grep relay
```

| Reason                                           | Meaning                                                                      | Do                                                                                                 |
| ------------------------------------------------ | ---------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `NOT_CONFIGURED`                                 | a setting in `/etc/arrha/app.env` is wrong, or the database cannot be opened | `journalctl -u arrha-app -n 30 --no-pager`; put back the last good settings ("Restoring a backup") |
| `LANE_STUCK`, `TIMEOUT`                          | the sponsor's queue does not move                                            | `systemctl restart arrha-app`                                                                      |
| `FEE_OVER_CEILING`, `FEE_BUDGET_EXHAUSTED`       | testnet is expensive, or today's budget is used up                           | [runbook, "Rent spike"](RUNBOOK.md#rent-spike)                                                     |
| `NETWORK_UNAVAILABLE`, `CHAIN_STATE_UNAVAILABLE` | testnet does not answer, or the sponsor's account is gone                    | wait; "The sponsor is low"                                                                         |
| anything else                                    | after a reset, the contracts are missing                                     | the runbook; else the app's journal                                                                |

It proves wallet creation up to the last step, not that the network takes the transaction, and not the
faucet, captures or releases.

### The advisory mail came

GitHub's mail says **Dependency scans: failed**. The site is fine: somebody published a weakness in a
package Arrha uses. This is a test network with no real money, so there is no hurry, **unless the
package is in the server's own code** (the `npm` job, a package that `apps/web`, `packages/relay` or
`packages/sdk` loads while running): then look the same day.

1. Open the red job. A download or a registry that did not answer: "Re-run failed jobs", done.
2. The `npm` job: update the package, or force the fixed version with `overrides` in
   `pnpm-workspace.yaml`; then test and release as usual.
3. The `Contracts` job: a new version can change the deployed wasm, so change none in a rush. Find out
   whether the package is in the wasm and add the answer to [`static-scan.md`](static-scan.md).
4. It cannot be reached from Arrha: ignore that one id, with the reason, in `contracts/deny.toml`, or
   under `auditConfig.ignoreGhsas` in `pnpm-workspace.yaml`. Never lower the level or switch a check
   off.

### GitHub is about to stop the alarm

**GitHub switches scheduled workflows off in a public repository after 60 days without repository
activity**, and then nobody is told when something breaks. From day 40 without a commit the weekly
run fails to say so. Push any commit to `main`. If the schedule is already off: GitHub, Actions, Live
check, Enable workflow, or

```bash
gh workflow enable live-check.yml && gh workflow run live-check.yml
gh workflow enable scans.yml
gh workflow enable hold-watch.yml && gh workflow run hold-watch.yml
```

After the hackathon the repository may go quiet: look at the Actions page in the middle of
February 2027 in any case.

## The hold watch

GitHub's mail says **Hold watch: failed**. This is about the holds themselves, not the service: it
reads every wallet of the factory from public testnet data and asks whether the promise holds
(H1 to H7 in [monitoring-plan.md](monitoring-plan.md)). It looked twice, a minute apart, before it
failed. Look yourself, at everything or at one wallet:

```bash
node scripts/hold-watch/hold-watch.mjs --quick
node scripts/hold-watch/hold-watch.mjs --quick --wallet C...
```

For H1 to H6, until the cause is known: **treat it as a flaw in the contracts**, keep the run's output
(the events are gone from the RPC after about 7 days), and set up no new demo holds. The
contracts cannot be paused or upgraded; a flaw is fixed by a new deployment, as on 24 Dec 2026
([testnet.md](testnet.md)). It is testnet: no real money is at risk.

What a green run does not say:

- **Events older than about 7 days are not judged** (H2, H5, and H3 except for the hold's own record).
  Each event is normally seen by about 28 runs. If the schedule was off for more than 7 days, what
  happened in the gap was never checked.
- **A service that does not answer gives a warning in the run, no mail.** The live check mails when
  the RPC is down. Open a green run now and then: "Nothing was judged" is not "The promise holds".
- The list of wallets comes from stellar.expert. If it cannot be used, the live sponsor's own
  transactions on Horizon and the week's events replace it, with a warning. They miss older wallets
  that another account paid for: on 25 Dec 2026 the sponsor's list had 33 of 63 wallets.
- Only wallets of the current factory with USDC are judged, not retired deployments.

### H1: a wallet has less than it holds

The merchant of an open hold may not get paid. Read the wallet's last transactions on
stellar.expert: what took the money out, and which rule authorized it? What the token's issuer clawed
back is a warning, not this alarm; today's testnet USDC cannot be clawed back.

### H2: a charge without its payment

The policy books a charge when the wallet authorizes it, just before the money moves. Open the
transaction named in the alarm. If payer and merchant both signed something that authorizes the
transfer without running it, this is the known limit in [LIMITATIONS.md](LIMITATIONS.md)
("`hold_captured` is not proof of payment"): no money is missing, only the booking is wrong. Anything
else is a flaw. The alarm repeats until the event is older than about 7 days.

### H3: a hold was charged too much or too late

More was charged than the payer approved, a charge came after the last ledger of the hold, or it went
to another merchant. The policy refuses all three, so this is a flaw in the contract, or in the watch:
compare `hold_created` and `hold_captured` of the hold on stellar.expert first.

### H4: a wallet's rules are not what they must be

The payer's rule 0 has no guard, or there is a rule that is not a recorded hold, as in the flaw of
24 Dec 2026 ([threat-model.md](threat-model.md), M11b). Money in that wallet may be spent past its
holds. Find the transaction that changed the rule (`context_rule_added`, `policy_removed` events of
the wallet).

### H5: a wallet lost its guard

The policy published `guard_removed`, which it should never allow. Look at H4 of the same wallet and
at the transaction named in the alarm.

### H6: the code on testnet is not ours

A shared contract or a wallet runs other code than [deployment.json](../deploy/testnet/deployment.json)
says. None of them has an upgrade function in Arrha's use. After a deployment, first check that
`deployment.json` was updated. "Is not there" on a testnet with a low ledger number is a reset:
[RUNBOOK.md](RUNBOOK.md).

### H7: the USDC issuer changed something

Circle changed the settings of its testnet USDC, or froze a wallet that has an open hold. Arrha cannot
undo either. Clawback switched on means that Circle can take USDC out of balances created from then on,
held money too: update [LIMITATIONS.md](LIMITATIONS.md), then `ISSUER_FLAGS` in
`scripts/hold-watch/judge.mjs`. A frozen wallet cannot pay its holds until Circle unfreezes it.

### The hold watch could not judge

An answer came that the script cannot read, or no wallet was found at all. Nothing is known to be wrong
with the holds, but nobody is watching them. Run it by hand; most likely the RPC, Horizon or
stellar.expert changed its format.

### Testing the hold watch

GitHub, Actions, Hold watch, Run workflow, tick "Fail on purpose". Do this once after the workflow is
on `main`. The faults themselves are planted in `scripts/hold-watch/hold-watch.test.mjs`, in recorded
testnet answers.

## Backups

Each backup is a folder in `/srv/arrha/backups` named by its UTC time, with `relay.db`,
`beta-usage.json`, `app.env` and their checksums (folder 0700, files 0600). It is verified before it
counts, and the newest 14 are kept. `app.env` holds the sponsor's secret and the hashes of the beta
codes, so treat a copy like a key. The waitlist database is not in it, on purpose
([`deploy/README.md`](../deploy/README.md)): deleted addresses must not live on in copies.

### A copy on the Mac

The backups are on the same disk as the data, so take a copy off the server now and then, and always
after changing `app.env`:

```bash
deploy/ops/pull-backup.sh
```

It puts the newest one into `~/.arrha/backups` and checks it.

### Restoring a backup

First into a new folder. This changes nothing live and also proves that the backup is good:

```bash
ls /srv/arrha/backups
runuser -u arrha -- node --no-warnings /srv/arrha/apps/ops/backup.mjs restore /srv/arrha/backups/<name> /srv/arrha/ops/restore
```

Then put in place only what is needed. The old files are moved aside, never deleted. `relay.db-wal`
and `-shm` belong to the old database and must go with it:

```bash
systemctl stop arrha-app
old=/srv/arrha/ops/before-restore-$(date +%s); install -d -o arrha -g arrha -m 0700 $old
mv /srv/arrha/app-data/relay.db* $old/
install -o arrha -g arrha -m 0600 /srv/arrha/ops/restore/relay.db /srv/arrha/app-data/relay.db
systemctl start arrha-app && curl -sI http://127.0.0.1:8791/ | head -1
```

`beta-usage.json` goes back the same way. For the settings:
`install -o root -g arrha -m 0640 /srv/arrha/ops/restore/app.env /etc/arrha/app.env`. The fee and
faucet counters go back to the time of the backup. From a copy on the Mac, on a new server: follow
`deploy/app/README.md` and use these files in place of new ones.

## Certificates

Two are ours, `arrha.app` and `staging.arrha.app`. certbot renews them at 30 days left (the first
time about 15 February 2027) through the webroot, and then runs
`/srv/arrha/apps/ops/cert-reload.sh`, which tests the nginx configuration and reloads it gracefully.
The hook is the `renew_hook` line in those two files in `/etc/letsencrypt/renewal/` only. The alarm
comes at 21 days left. Then:

```bash
certbot certificates --cert-name arrha.app
journalctl -t arrha-cert -n 5 --no-pager
certbot renew --cert-name arrha.app --dry-run --run-deploy-hooks
```

- The file is new but visitors get the old one: `nginx -t && systemctl reload nginx`.
- The dry run fails: its message says why; usually `http://arrha.app/.well-known/acme-challenge/` is
  not reachable. Fix that, then run the same command without `--dry-run`.

Always name the certificate. Never use `certbot --nginx`: it edits other sites' files.

## Disk

The disk is shared, so look at Arrha's part first:

```bash
df -h /
du -sh /srv/arrha/* /srv/arrha/apps/app-releases /root/arrha-src
readlink /srv/arrha/apps/app
```

Old releases are the largest part. The owner decides what may go; keep the current one (the last
command) and at least the one before it.

## After a reboot

Everything starts by itself. Check once:

```bash
systemctl is-active arrha-app arrha-waitlist nginx
systemctl list-timers 'arrha*' --no-pager      # four: backup, refill, status, ttl-extend
systemctl list-units --failed 'arrha*' --no-pager
systemctl start arrha-status.service && cat /var/www/arrha.app/ops/status.json
```

Then `node scripts/live-check/live-check.mjs --quick` from a checkout. The timers catch up on a daily
run they missed.

## Installing the server parts

From a checkout on the server. Keep the old version of any file that is replaced.

```bash
install -d -o arrha -g arrha -m 0700 /srv/arrha/ops /srv/arrha/backups
install -d -o root -g arrha -m 0750 /srv/arrha/apps/ops
install -d -o arrha -g arrha -m 0755 /var/www/arrha.app/ops
install -o root -g arrha -m 0640 deploy/ops/backup.mjs deploy/ops/status.mjs /srv/arrha/apps/ops/
install -o root -g root -m 0750 deploy/ops/cert-reload.sh /srv/arrha/apps/ops/
install -m 0644 deploy/ops/arrha-*.service deploy/ops/arrha-*.timer deploy/app/arrha-ttl-extend.service deploy/app/arrha-refill.service /etc/systemd/system/
systemctl daemon-reload
systemctl start arrha-refill arrha-ttl-extend arrha-backup arrha-status
systemctl enable --now arrha-backup.timer arrha-status.timer
```

nginx: `deploy/app/nginx-arrha.app.conf` is the `arrha.app` site and
`deploy/app/nginx-arrha-app-static.conf` its snippet, which also serves the status file. Hook: add
`renew_hook = /srv/arrha/apps/ops/cert-reload.sh` under `[renewalparams]` in the two renewal files.
