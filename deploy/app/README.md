# Deploying the Arrha app to staging.arrha.app

The web app (merchant console, guest wallet) with the testnet fee sponsor and faucet mounted at
`/api/relay` and `/api/faucet`, as one Node service behind nginx. Testnet only. It goes on its
own host name, `staging.arrha.app`, behind HTTP basic auth: arrha.app keeps the holding page
until the launch.

Everything here is Arrha-only, like the waitlist (`deploy/README.md`): the `arrha` system user,
files under `/srv/arrha` and `/etc/arrha`, a service bound to `127.0.0.1:8791`, nginx names
prefixed `arrha_` / `arrha-`. Nothing touches other sites on the server. No secrets, real
addresses or server IPs belong in this repository.

| Piece                 | Where on the server                                            | Owner / mode              |
| --------------------- | -------------------------------------------------------------- | ------------------------- |
| Releases (built code) | `/srv/arrha/apps/app-releases/<commit>`                        | `root:arrha`, read-only   |
| Current release       | `/srv/arrha/apps/app`, a symlink to one release                | `root`                    |
| Relay database        | `/srv/arrha/app-data/relay.db` (+ `-wal`, `-shm`)              | `arrha:arrha`, `0700` dir |
| Run-time settings     | `/etc/arrha/app.env` (holds the sponsor secret)                | `root:arrha`, `0640`      |
| systemd unit          | `/etc/systemd/system/arrha-app.service`                        | `root`                    |
| nginx                 | `conf.d/arrha-app.conf` + `sites-available/arrha-staging.conf` | `root`                    |
| Basic auth users      | `/etc/nginx/arrha-staging.htpasswd`                            | `root:www-data`, `0640`   |

Files in this folder:

- `arrha-app.service`: the systemd unit (hardened like the waitlist's, but with internet access:
  the relay calls the Stellar testnet RPC and Horizon).
- `nginx-arrha-app.conf`: rate limits, log format and the `staging.arrha.app` site. Written for
  nginx 1.24.0, the server's version (`listen ... ssl http2`; `http2 on;` needs 1.25.1).
- `app.env.example`: every run-time setting, no values that matter.
- `build.env`: the public build-time settings (`NEXT_PUBLIC_*`), in git on purpose.
- `build.sh`: builds one release folder. `smoke.sh`: checks a running service; spends nothing.

## Requirements

- Node.js 22 (the server has v22.23) at `/usr/bin/node`. The app does not need Node 24, and CI
  builds and starts every commit on Node 22 (job "Deploy build"). Do not upgrade the system Node
  for this; other projects share it.
- pnpm 10, git, and a checkout of this repository (any directory, for example in the deploy
  user's home).
- Build tools for `better-sqlite3` if no prebuilt binary matches (`build-essential`, `python3`).
  It is a native module, so it is built on the server, for the server's Node, by `build.sh`.
- A DNS record for `staging.arrha.app` pointing at the server, and a TLS certificate for it.
- Port 8791 free: `sudo ss -ltnp | grep ':8791' || echo "8791 is free"`.

## 1. User and directories (once)

The `arrha` user and `/srv/arrha` exist already if the waitlist is installed; `install -d` and
the `id` check leave them as they are.

```bash
id arrha || sudo useradd --system --no-create-home --shell /usr/sbin/nologin arrha
sudo install -d -o root -g arrha -m 0750 /srv/arrha /srv/arrha/apps
sudo install -d -o root -g arrha -m 0750 /srv/arrha/apps/app-releases
sudo install -d -o arrha -g arrha -m 0700 /srv/arrha/app-data
sudo install -d -o arrha -g arrha -m 0700 /srv/arrha/ops   # success marks of the timers
sudo install -d -o root -g arrha -m 0750 /etc/arrha
```

## 2. Sponsor key and settings (once)

Make a new testnet sponsor key for the server and never reuse one that lives elsewhere. On the
server, from the checkout, as a user that has no `~/.arrha/testnet.env` yet, `sponsor:init`
creates a friendbot-funded key in `~/.arrha/testnet.env` (mode 0600) and prints only its public
key. If it says the secret is already set, stop: that file holds a key from somewhere else.

```bash
pnpm --filter @arrha/relay sponsor:init
```

Then write `/etc/arrha/app.env` from the example and move the secret into it through a pipe, so
it never appears on a command line, on the screen or in the shell history:

```bash
sudo install -o root -g arrha -m 0640 deploy/app/app.env.example /etc/arrha/app.env
sudo sed -i '/^ARRHA_SPONSOR_SECRET=$/d' /etc/arrha/app.env
grep '^ARRHA_SPONSOR_SECRET=' ~/.arrha/testnet.env | sudo tee -a /etc/arrha/app.env > /dev/null
sudo sed -i 's|^ARRHA_POLICY_ID=.*|ARRHA_POLICY_ID=CDO56TTNYVURFM4VZB2ASQHKHXYGGVUC7LNPSCNRNFPZMLH54XTHST3V|' /etc/arrha/app.env
sudo sed -i 's|^ARRHA_FACTORY_ID=.*|ARRHA_FACTORY_ID=CAZIOK6IKD7X6CAIHIDUGI5DLCW44ZKKRNIRI2Q3UVRCC7O4M54UPJID|' /etc/arrha/app.env
sudo grep -c '^ARRHA_SPONSOR_SECRET=S' /etc/arrha/app.env   # expect: 1
rm ~/.arrha/testnet.env
```

`ARRHA_TRUSTED_PROXY_HOPS=1` and `ARRHA_ALLOWED_ORIGINS=https://staging.arrha.app,https://arrha.app`
are already set by the example (without an origin listed, the beta unlock answers 403 there). The policy id must equal `NEXT_PUBLIC_ARRHA_POLICY_ID` in `build.env`.

### Beta access gate

With `ARRHA_BETA_GATE=on`, `/merchant`, `/wallet`, `/api/relay` and `/api/faucet` need a beta
code (pages redirect to `/beta`, APIs answer 401). The landing, `/beta`, `/api/beta/*`,
`/api/fystack/webhook`, `/api/waitlist`, health and static files stay open. Only an unset, empty
or `off` value turns the gate off; any other value (`1`, `true`, a typo) turns it on and logs a
warning, so a deployed beta is never left open by accident. Enforcement is in
`apps/web/src/proxy.ts`; the rules are in `apps/web/src/lib/beta/gate.ts`.

- Codes look like `ARRHA-K7M2QX`: `ARRHA-` and 6 characters from an alphabet without look-alikes
  (no 0, O, 1, I, L). Each code has its own label naming who holds it (`full-orbit`, `byb`,
  `friend-1`, `stellar-1`): codes are independent, and usage is counted per label (below).
  Make them on your own machine, not the server:

  ```bash
  node scripts/beta-codes-new.mjs full-orbit byb
  node scripts/beta-codes-new.mjs --count 4 --prefix friend     # friend-1 .. friend-4
  ```

  Each code goes only into `~/.arrha/beta-codes.txt` (mode 600, appended, `label code date`;
  `--file <path>` for another file, refused inside a git checkout unless git ignores it). The
  terminal shows only the server entries, `label:<sha256 hex>`, one per line and then all on
  one line. Never commit a code. (`pnpm beta:code --label judges` makes a single one and prints
  it once.)

- `ARRHA_BETA_CODES`: comma-separated `label:hash` entries, never the codes. Labels are `a-z`,
  `0-9` and hyphens (1 to 32); a label or code listed twice, or a malformed entry, fails closed.
  A bare hash without a label (the format before labels) still works and is counted as
  `code-<first 8 hex>`. A typed code is trimmed, upper-cased, freed of spaces and given its
  hyphen back before it is hashed, so hash the canonical form. To hash an existing code by hand,
  `read -rs` keeps it off the screen and out of the shell history:

  ```bash
  read -rs CODE; printf %s "$CODE" | sha256sum | cut -d' ' -f1; unset CODE
  ```

  Installing new codes: append the generator's one-line output to the existing value, then
  restart:

  ```bash
  sudoedit /etc/arrha/app.env        # ARRHA_BETA_CODES=<existing entries>,<new entries>
  sudo systemctl restart arrha-app
  sudo journalctl -u arrha-app -n 20 --no-pager | grep -i beta   # no "refuses every gated path"
  ```

  Revoking one holder: delete only that `label:hash` entry and restart. Their pass and the guest
  links their desk shared stop working; every other code is untouched. Their usage stays in the
  usage file.

- `ARRHA_BETA_SECRET`: the key that signs the pass cookie and guest link passes, at least 32
  characters: `openssl rand -hex 32`. Changing it signs everyone out.
- A pass lasts 30 days. Removing a code's hash revokes every pass made from it, including the
  guest links its desk shared (restart the service after editing `app.env`).
- Request links from an unlocked desk carry `&p=`, a pass bound to that request that ends with
  it (48 hours at most), so a guest's phone opens it without a code. It becomes a guest cookie
  for that request only: the wallet for that request (or with no request in the URL), and the
  relay and faucet within a budget per request link (30 relay calls and 2 faucet calls,
  shared by everyone who opens the link).
- The phone QR on the beta home (`/app`) carries `?handoff=`, a token signed with the same
  secret that names the visitor's code (its key id, never the code) and lasts 15 minutes
  (`POST /api/beta/handoff`, unlocked visitors only, 30 per code per 10 minutes). Opening it
  gives that browser a full 30-day pass for the same code and redirects to the same address
  without the token. An expired, tampered or revoked token is dropped and the door asks for a
  code. A full pass comes only from a code or from a hand-off made by a code's pass.
- Usage per label: the app counts, for each label, the first unlock, last seen, unlocks, phone hand-offs, desks
  set up, hold requests (each request link once), guest wallets created, holds approved,
  captures and releases. Guest-side events count under the label of the desk whose link the
  guest opened. Nothing finer is kept: no IP addresses, wallet addresses, request ids (only a
  short hash, to count each request once) or names. Relay events count when the relay sent the
  transaction; desks when the testnet desk's trustline landed (the desk reports it to
  `POST /api/beta/event`).
  The counts are in `/srv/arrha/app-data/beta-usage.json` (the default: `beta-usage.json` next
  to `ARRHA_RELAY_DB`; `ARRHA_BETA_USAGE_FILE` moves it), owned by `arrha`, mode 600, kept across
  restarts and redeploys. Read them from your machine:

  ```bash
  ssh <server> 'sudo cat /srv/arrha/app-data/beta-usage.json' | node apps/web/scripts/beta-usage.mjs -
  ```

  or on the server from the checkout: `sudo cat /srv/arrha/app-data/beta-usage.json | node
apps/web/scripts/beta-usage.mjs -` (`--json` for JSON). Optionally, set
  `ARRHA_BETA_ADMIN_SECRET` (`openssl rand -hex 32`, not a beta code) in `app.env` to read the
  same table at `/beta/usage` (unlinked, noindex; the page sends the secret to
  `POST /api/beta/usage`, 5 wrong tries per address per 10 minutes). Without it that route
  answers 404.

- `ARRHA_TRUSTED_PROXY_HOPS` must be set with the gate on (`1` behind this nginx, `0` with no
  proxy): wrong codes are limited to 10 per client address per 10 minutes, and without the
  proxy count every visitor would share nginx's address and one bucket. Counted in the relay's
  rate-limit store (`ARRHA_RELAY_DB`).
- The gate on with no codes, no secret or no proxy count fails closed: every gated path is
  refused, and the service log (`journalctl -u arrha-app`) names the problem once.
- `smoke.sh` prints the gate's state. With the gate on it checks that it holds (pages redirect
  to `/beta`, APIs answer `BETA_LOCKED`) and stops there: the relay behind it is not checked.
- nginx ([`nginx-arrha-app.conf`](nginx-arrha-app.conf)): the whole staging site is behind HTTP
  basic auth, and `/api/` is POST only, with these exact exceptions:
  - `GET /api/beta/status`, which the `/beta` page asks;
  - `GET /api/fystack/wallet` and `GET /api/fystack/settlement`, which the desk's Fystack panel
    reads (the app still checks the beta pass);
  - `POST /api/fystack/webhook`, the only path with basic auth off, because Fystack cannot send
    the staging password. It takes POST only, bodies up to 64 KB, and the API rate limit; the app
    checks every delivery's signature (`docs/fystack.md`).

  The site also includes the waitlist's locations (`deploy/nginx-arrha-waitlist-locations.conf`,
  installed as `/etc/nginx/snippets/arrha-waitlist-locations.conf`, see `deploy/README.md`) so
  `/api/waitlist` reaches the waitlist service rather than this app.

## 3. Build and install a release

Each release is built on the server into its own folder named after its commit, then switched
to by one symlink. The previous release stays on disk for a rollback.

```bash
cd <checkout> && git fetch && git checkout <release commit>
rel=$(git rev-parse --short=12 HEAD)
deploy/app/build.sh /tmp/arrha-app-$rel
sudo cp -R /tmp/arrha-app-$rel /srv/arrha/apps/app-releases/$rel
sudo chown -R root:arrha /srv/arrha/apps/app-releases/$rel
sudo chmod -R u=rwX,g=rX,o= /srv/arrha/apps/app-releases/$rel
rm -rf /tmp/arrha-app-$rel
cat /srv/arrha/apps/app-releases/$rel/RELEASE   # the full commit hash
```

Switch to it. The first time, also install the unit:

```bash
sudo ln -sfn /srv/arrha/apps/app-releases/$rel /srv/arrha/apps/app
sudo install -m 0644 deploy/app/arrha-app.service /etc/systemd/system/arrha-app.service   # first time, or when the unit changed
sudo systemctl daemon-reload
sudo systemctl enable arrha-app      # first time
sudo systemctl restart arrha-app
sudo systemctl status arrha-app --no-pager
deploy/app/smoke.sh                  # expect: OK: pages load, relay and faucet are configured
sudo systemd-analyze security arrha-app --no-pager | tail -1
```

`smoke.sh` talks to `127.0.0.1:8791` directly (no basic auth needed). It fails with a pointer
if the relay is not configured (bad key, policy id missing, database not writable).

Next's standalone server exits with code 143 on SIGTERM, so the unit sets
`SuccessExitStatus=143`: a restart then logs a clean stop rather than "Failed with result
'exit-code'". The waitlist unit does not need it: the waitlist catches SIGTERM itself and exits
with code 0. If an older copy of the unit is installed, reinstall it with the `install` line
above and run `daemon-reload`.

### TTL upkeep timer (once, after the first release)

The arrha-policy never extends its own TTL, and the arrha-factory extends its own once a day at
the cost of the first wallet deployment after it falls due (which the relay's fee ceiling then
refuses). `arrha-ttl-extend.timer` runs `packages/relay/scripts/ttl-extend.ts` daily, so neither
happens: it extends only the instance and code entries of those two contracts
(`ExtendFootprintTTL`), keeps the policy and the factory near the network maximum (about 180
days), and pays from the sponsor key in `/etc/arrha/app.env`. Each release carries its own
copy of the relay package in `tools/relay` (`build.sh`), so the server needs no dev toolchain to
run it, only `node`.

```bash
sudo install -m 0644 deploy/app/arrha-ttl-extend.service /etc/systemd/system/arrha-ttl-extend.service
sudo install -m 0644 deploy/app/arrha-ttl-extend.timer /etc/systemd/system/arrha-ttl-extend.timer
sudo systemctl daemon-reload
sudo systemctl start arrha-ttl-extend.service    # one run now
journalctl -u arrha-ttl-extend -n 20 --no-pager  # days left per contract, cost, tx links
sudo systemctl enable --now arrha-ttl-extend.timer
systemctl list-timers arrha-ttl-extend.timer --no-pager
```

Each run sends at most 100 XLM (`--send --policy-days 180 --max-xlm 100`). Raising the policy from 29
to 180 days cost at most 37 XLM on 25 Dec 2026; a normal day is far below that. When the total would be
higher it sends nothing, logs one line starting `ttl-extend: refused:` and exits 1. After a failure the
unit tries 3 more times, 15 minutes apart, and then waits for the next night; the public alarm
reports a week without a success ([`docs/OPERATIONS.md`](../../docs/OPERATIONS.md)). A refusal means that testnet rent rose sharply; the contracts are
kept about 180 days ahead, so it can wait. After a testnet reset it logs
`ttl-extend: testnet was reset, run testnet:recover` and exits 3, with no more tries
([`docs/RUNBOOK.md`](../../docs/RUNBOOK.md)). Run it once by hand with a higher
cap, as the service user and with the same settings (look at the dry-run cost first):

```bash
sudo systemd-run --pipe --wait --uid=arrha --gid=arrha -p EnvironmentFile=/etc/arrha/app.env \
  -p WorkingDirectory=/srv/arrha/apps/app/tools/relay \
  /usr/bin/node --experimental-strip-types --no-warnings scripts/ttl-extend.ts --policy-days 180 --max-xlm 300
```

Add `--send` to the same command to submit. The sponsor is a testnet key with friendbot XLM;
check its balance on stellar.expert now and then.

## 4. nginx (once)

1. Certificate, the way the other Arrha certificates are issued (certbot edits no nginx file):
   `sudo certbot certonly --webroot -w /var/www/arrha.app -d staging.arrha.app`. The port-80
   block in part 2 serves `/.well-known/acme-challenge/` from that folder without basic auth, so
   renewals work too. On the very first issue the certificate does not exist yet and `nginx -t`
   refuses the 443 block: enable the site with only the port-80 block, issue, then add the rest.
2. Basic auth users (one line per person; `htpasswd` is in `apache2-utils`). It asks for the
   password; nothing is stored in this repository:
   ```bash
   sudo htpasswd -c -B /etc/nginx/arrha-staging.htpasswd <user>   # -c only for the first user
   sudo chown root:www-data /etc/nginx/arrha-staging.htpasswd && sudo chmod 0640 /etc/nginx/arrha-staging.htpasswd
   ```
3. Config. Part 1 of `deploy/app/nginx-arrha-app.conf` goes to `/etc/nginx/conf.d/arrha-app.conf`
   (the `http {}` context), part 2 to `/etc/nginx/sites-available/arrha-staging.conf`:
   ```bash
   sudo ln -s /etc/nginx/sites-available/arrha-staging.conf /etc/nginx/sites-enabled/arrha-staging.conf
   sudo nginx -t && sudo systemctl reload nginx
   ```
4. Check from outside: `https://staging.arrha.app` asks for the password, then shows the app.
   Create a wallet with a passkey and request the test USDC: that proves the relay reaches the
   Stellar testnet from inside its sandbox.

Build files on `arrha.app` have their own, higher limit (100 a second, bursts of 400): install
`deploy/app/nginx-arrha-app-static.conf` as `/etc/nginx/snippets/arrha-app-static.conf` and include
it in the `arrha.app` server block, before `location /`. After any nginx change run
`deploy/app/check-static-limit.sh`. The staging site keeps the page limit for all its files.

Rate limits: nginx limits each full client address; the relay behind it counts each IPv4
address and each IPv6 /64 as one client, so a host rotating through its /64 is held by the relay.

Logs: nginx writes `/var/log/nginx/arrha-staging.access.log` without request bodies or query
strings (hold links carry the hold in the query). The service logs to journald:
`sudo journalctl -u arrha-app -n 50 --no-pager`. Both Arrha staging logs live in
`/var/log/nginx/`, so the stock `/etc/logrotate.d/nginx` (daily, keep 14) rotates them. Do not add
an Arrha logrotate file for them: a duplicate entry makes logrotate skip the nginx file, and then
no site's nginx logs rotate. Check with `sudo logrotate -d /etc/logrotate.conf`.

## Update

Repeat step 3 with the new commit. The switch is one symlink and one restart; the relay
database stays, with its rate limits, daily budgets, faucet record and pending deployments.

## Rollback

Point the symlink back at the previous release and restart:

```bash
ls -1t /srv/arrha/apps/app-releases            # newest first
sudo ln -sfn /srv/arrha/apps/app-releases/<previous> /srv/arrha/apps/app
sudo systemctl restart arrha-app && deploy/app/smoke.sh
```

The database is kept. If a release ever changes its schema, an older release refuses the newer
file and the relay answers 503 (fail closed); the release notes will say so. Clean up old
releases by hand when they are no longer needed (`sudo rm -rf
/srv/arrha/apps/app-releases/<commit>`); keep at least the current and the previous one.

## Launch on arrha.app (later, owner's decision)

Passkeys are made for the relying party `arrha.app` (`NEXT_PUBLIC_WEBAUTHN_RP_ID` in `build.env`),
so wallets created on staging keep working on arrha.app. At launch: keep `https://arrha.app` in
`ARRHA_ALLOWED_ORIGINS` (the example lists it), serve the app from the arrha.app server block (same proxy settings and
headers), keep the waitlist's `/api/waitlist` location there, and drop basic auth.

## Removal

```bash
sudo systemctl disable --now arrha-ttl-extend.timer && sudo rm /etc/systemd/system/arrha-ttl-extend.timer /etc/systemd/system/arrha-ttl-extend.service
sudo systemctl disable --now arrha-app && sudo rm /etc/systemd/system/arrha-app.service
sudo rm /etc/nginx/sites-enabled/arrha-staging.conf /etc/nginx/sites-available/arrha-staging.conf /etc/nginx/conf.d/arrha-app.conf
sudo nginx -t && sudo systemctl reload nginx
sudo rm -rf /srv/arrha/apps/app /srv/arrha/apps/app-releases /srv/arrha/app-data /etc/arrha/app.env
```

Removing `/srv/arrha/app-data` loses the relay's record of which wallets it deployed and
funded; the sponsor account on testnet is unaffected.

## Alarm, backups, certificates

The server parts are in `deploy/ops/`; what they do, how to install them and what to do when the
alarm mail comes is in [`docs/OPERATIONS.md`](../../docs/OPERATIONS.md). The `arrha.app` site itself
is `nginx-arrha.app.conf`.

## Sponsor refill

`arrha-refill.timer` runs `sponsor-refill.mjs` every 10 minutes and keeps the fee sponsor above
200,000 test XLM with Friendbot. It needs only the sponsor's public address, in
`/etc/arrha/refill.env` (`ARRHA_SPONSOR_ADDRESS=G...`). After a testnet reset the account is gone; the
next run asks Friendbot for it again.

```bash
install -D -m 644 deploy/app/sponsor-refill.mjs /srv/arrha/apps/refill/sponsor-refill.mjs
install -m 644 deploy/app/arrha-refill.service deploy/app/arrha-refill.timer /etc/systemd/system/
systemctl daemon-reload && systemctl enable --now arrha-refill.timer
journalctl -u arrha-refill -n 5
```
