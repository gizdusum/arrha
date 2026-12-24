#!/bin/sh
# certbot deploy hook for the arrha.app and staging.arrha.app certificates only (`renew_hook` in
# those two renewal files, never in /etc/letsencrypt/renewal-hooks/, which would run for every
# site). certbot runs it after a renewal succeeded. A config error keeps the running nginx as it is.
set -eu
if ! nginx -t >/dev/null 2>&1; then
  logger -t arrha-cert -p user.err "nginx -t failed: not reloaded, the old certificate stays in use"
  exit 1
fi
systemctl reload nginx
logger -t arrha-cert "certificate renewed, nginx reloaded"
