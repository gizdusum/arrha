# Deploying the arrha.app holding page and waitlist

Everything here is Arrha-only: the `arrha` system user, files under `/srv/arrha`, a service bound
to `127.0.0.1:8790`, nginx names prefixed `arrha_`. Nothing touches other sites on the server.
No real email addresses, IP addresses or secrets belong in this repository.

| Piece             | Where on the server                                  | Owner / mode              |
| ----------------- | ---------------------------------------------------- | ------------------------- |
| Static site       | the arrha.app web root (as today)                    | as today                  |
| Waitlist code     | `/srv/arrha/apps/waitlist`                           | `root:arrha`, read-only   |
| Waitlist database | `/srv/arrha/waitlist/waitlist.db`                    | `arrha:arrha`, `0700` dir |
| systemd unit      | `/etc/systemd/system/arrha-waitlist.service`         | `root`                    |
| nginx             | `conf.d/arrha-limits.conf` + the arrha.app site file | `root`                    |

Requirements on the server: Node.js 24 at `/usr/bin/node` (else change `ExecStart`), pnpm 10, and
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

Add both parts of `deploy/nginx-arrha-waitlist.conf`: the `limit_req_zone` line in the `http {}`
context (for example `/etc/nginx/conf.d/arrha-limits.conf`) and the `location` blocks inside the
arrha.app HTTPS `server {}` block. Then:

```bash
sudo nginx -t && sudo systemctl reload nginx
```

If the site sends a Content-Security-Policy, keep `script-src 'none'` and add `form-action 'self'`
(the form posts to `/api/waitlist`; `form-action` does not fall back to `default-src`).

The privacy notice says access logs are kept for at most 14 days. Check the arrha.app access log's
rotation (`/etc/logrotate.d/nginx`, or a per-site `access_log`) matches, or change the notice.

## 4. Static site

The privacy contact address is a build-time setting; the build refuses to run without it.

```bash
ARRHA_PRIVACY_CONTACT=<address> pnpm --filter @arrha/holding build:site
sudo rsync -a --delete apps/holding/dist/ <arrha.app web root>/
```

`dist/` holds `index.html`, `favicon.svg` and `privacy/index.html` (served at `/privacy/`).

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

## Backups and removal

The database is one file; back it up with `sudo -u arrha sqlite3 /srv/arrha/waitlist/waitlist.db
".backup /srv/arrha/waitlist/backup.db"` (or stop the service and copy it). Retention: delete the
whole list 12 months after the launch notice (the privacy notice promises this):

```bash
sudo systemctl disable --now arrha-waitlist && sudo rm -rf /srv/arrha/waitlist
```
