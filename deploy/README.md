# Deploying the arrha.app holding page and waitlist

Everything here is Arrha-only: the `arrha` system user, files under `/srv/arrha`, a service bound
to `127.0.0.1:8790`, nginx names prefixed `arrha_`. Nothing touches other sites on the server.
No real email addresses, IP addresses or secrets belong in this repository.

The web app with the relay (staging.arrha.app, port 8791) has its own guide: `deploy/app/README.md`.

| Piece             | Where on the server                                  | Owner / mode              |
| ----------------- | ---------------------------------------------------- | ------------------------- |
| Static site       | the arrha.app web root (as today)                    | as today                  |
| Waitlist code     | `/srv/arrha/apps/waitlist`                           | `root:arrha`, read-only   |
| Waitlist database | `/srv/arrha/waitlist/waitlist.db`                    | `arrha:arrha`, `0700` dir |
| systemd unit      | `/etc/systemd/system/arrha-waitlist.service`         | `root`                    |
| nginx             | `conf.d/arrha-limits.conf` + the arrha.app site file | `root`                    |

Requirements on the server: Node.js 22.18 or later (the server has 22.23; CI tests the waitlist on Node 22) at `/usr/bin/node` (else change `ExecStart`), pnpm 10, and
a checkout of this repository at the release commit (any directory, for example in the deploy
user's home). Port 8790 is not used by anything in this repository; check it is free on the server:

```bash
sudo ss -ltnp | grep ':8790' || echo "8790 is free"
```

## 1. User and directories (once)

```bash
sudo useradd --system --no-create-home --shell /usr/sbin/nologin arrha
sudo install -d -o root -g arrha -m 0750 /srv/arrha /srv/arrha/apps
sudo install -d -o arrha -g arrha -m 0700 /srv/arrha/waitlist
```

## 2. Waitlist service

Build the service folder on the server (`better-sqlite3` is a native module, so it must be
installed on the machine that runs it), then put it in place read-only:

```bash
cd <checkout> && git pull && pnpm install --frozen-lockfile
rm -rf /tmp/arrha-waitlist && pnpm --filter @arrha/waitlist deploy --legacy --prod /tmp/arrha-waitlist
sudo rm -rf /srv/arrha/apps/waitlist
sudo cp -r /tmp/arrha-waitlist /srv/arrha/apps/waitlist
sudo chown -R root:arrha /srv/arrha/apps/waitlist && sudo chmod -R u=rwX,g=rX,o= /srv/arrha/apps/waitlist
sudo install -m 0644 deploy/arrha-waitlist.service /etc/systemd/system/arrha-waitlist.service
sudo systemctl daemon-reload && sudo systemctl enable --now arrha-waitlist
sudo systemctl status arrha-waitlist --no-pager
sudo systemd-analyze security arrha-waitlist --no-pager | tail -1
```

Smoke test from the server itself (uses a reserved test domain, then deletes it):

```bash
curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' \
  -d 'email=smoke-test%40example.com&consent=yes&website=' http://127.0.0.1:8790/api/waitlist
# expect: 303 http://127.0.0.1:8790/?joined=1#joined
sudo -u arrha ARRHA_WAITLIST_DB=/srv/arrha/waitlist/waitlist.db \
  node --experimental-strip-types --no-warnings /srv/arrha/apps/waitlist/src/cli.ts delete smoke-test@example.com
```

Logs (journald) are one JSON line per request with a fixed outcome code and never the email or
IP: `sudo journalctl -u arrha-waitlist -n 50 --no-pager`.

## 3. nginx

Add the `limit_req_zone` line of `deploy/nginx-arrha-waitlist.conf` to the `http {}` context (for
example `/etc/nginx/conf.d/arrha-limits.conf`). The `location` blocks are in
`deploy/nginx-arrha-waitlist-locations.conf`: install it as a snippet and include it inside the
arrha.app HTTPS `server {}` block (the staging app's site file includes it too). Then:

```bash
sudo install -o root -g root -m 0644 deploy/nginx-arrha-waitlist-locations.conf /etc/nginx/snippets/arrha-waitlist-locations.conf
# in the arrha.app HTTPS server block:  include /etc/nginx/snippets/arrha-waitlist-locations.conf;
sudo nginx -t && sudo systemctl reload nginx
```

The snippet sets no headers itself (an `add_header` in a location would stop the server-level
ones from applying there). The site needs this Content-Security-Policy at server level. It allows
one script file from the site itself (`/river.js`, the animated river and form feedback; no inline
script, no other origin) and lets the form post to `/api/waitlist` (`form-action` does not fall back
to `default-src`):

```nginx
add_header Content-Security-Policy "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; img-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'" always;
```

Compared with the header deployed for the waitlist, only `script-src` changes, from `'none'` to
`'self'`. `style-src 'unsafe-inline'` is for the pages' inline `<style>`, `img-src 'self'` for the
favicon. The page and the form work the same if `/river.js` is blocked or fails to load; only the
animation and the form's live feedback are lost.

Logs and the privacy notice: no request to `/api/waitlist` is logged. The snippet turns the access
log off there and in its named error locations, and sends their error log to
`/var/log/nginx/arrha-waitlist.error.log` at `crit`, a level that per-request messages with a
client IP never reach (the file normally stays empty). The notice says the logs of page visits
are kept for at most 14 days: check the arrha.app access log rotation
(`/etc/logrotate.d/nginx`, or a per-site `access_log`) matches, or change the notice. On Ubuntu
the stock `/etc/logrotate.d/nginx` rotates every `/var/log/nginx/*.log` daily and keeps 14, which
already covers the Arrha error log. Do not add a second logrotate file for a log under
`/var/log/nginx/`: logrotate rejects the duplicate entry and then skips the whole nginx file, so
no site's nginx logs rotate. Add one only for a log written outside that folder.

## 4. Static site

The privacy contact address is a build-time setting: `hello@arrha.app` unless
`ARRHA_PRIVACY_CONTACT` overrides it.

```bash
pnpm --filter @arrha/holding build:site
sudo rsync -a --delete apps/holding/dist/ <arrha.app web root>/
```

`dist/` holds `index.html`, `river.js`, `favicon.svg` and `privacy/index.html` (served at
`/privacy/`). nginx's default `mime.types` serves `river.js` as `application/javascript`.

## Owner commands (on the server, as `arrha`)

```bash
WL='sudo -u arrha env ARRHA_WAITLIST_DB=/srv/arrha/waitlist/waitlist.db node --experimental-strip-types --no-warnings /srv/arrha/apps/waitlist/src/cli.ts'
$WL count
$WL export > ~/arrha-waitlist.csv
$WL delete <email>
```

From a repository checkout the same commands are `pnpm --silent --filter @arrha/waitlist export`
(`--silent` keeps pnpm's own banner out of the CSV), `… delete <email>` and `… count`, with
`ARRHA_WAITLIST_DB` set. `export --out <file>` writes a new file readable only by its owner and
never overwrites one. The CSV holds personal data: keep it off shared drives and delete it after
use.

## Deletion, copies and removal

`delete` overwrites the row (`secure_delete`) and empties the write-ahead log, so the address is
gone from the database files. It is not gone from copies: no backups are made, on purpose. Any
copy (an exported CSV, a copy of the database file) holds every address it had when it was made,
deletions after that included, so delete each copy as soon as it has served its purpose. Losing
the database file loses the list.

Retention: delete the whole list 12 months after the launch notice (the privacy notice promises
this):

```bash
sudo systemctl disable --now arrha-waitlist && sudo rm -rf /srv/arrha/waitlist
```
