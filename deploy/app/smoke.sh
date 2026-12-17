#!/usr/bin/env bash
# Smoke test a running Arrha app (default: the service on this server). Spends nothing:
# it loads the pages and sends the relay and faucet one malformed request each.
#
#   deploy/app/smoke.sh [base url]          default http://127.0.0.1:8791
set -euo pipefail

base="${1:-http://127.0.0.1:8791}"
fail() {
  echo "FAIL: $*" >&2
  exit 1
}

for path in / /merchant /wallet; do
  code="$(curl -s -o /dev/null -w '%{http_code}' "$base$path")"
  [ "$code" = 200 ] || fail "GET $path answered $code"
done

# A malformed body reaches the handler only once the relay is configured (sponsor key valid,
# database open): then it answers 400 with the body reason, else 503 NOT_CONFIGURED.
for endpoint in faucet relay; do
  body="$(curl -s -X POST -H 'content-type: application/json' -d '{"smoke":true}' "$base/api/$endpoint")"
  case "$body" in
    *NOT_CONFIGURED*) fail "/api/$endpoint is not configured: check /etc/arrha/app.env, /srv/arrha/app-data and journalctl -u arrha-app" ;;
    *BODY_INVALID*) ;;
    *) fail "/api/$endpoint answered unexpectedly: $body" ;;
  esac
done
echo "OK: pages load, relay and faucet are configured ($base)"
