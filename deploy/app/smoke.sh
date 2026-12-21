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

# Fee headroom (docs/sealed-fixes.md): simulates wallet creation, hold approval, capture and
# release on testnet and warns when one uses more than 60 % of its relay ceiling. Never fails
# the smoke test, takes about a minute, spends no Arrha funds. ARRHA_SMOKE_FEES=0 skips it.
fee_headroom() {
  [ "${ARRHA_SMOKE_FEES:-1}" = 0 ] && return 0
  local repo
  repo="$(cd "$(dirname "$0")/../.." && pwd)"
  if [ ! -d "$repo/scripts/testnet-e2e/node_modules" ] || ! command -v node >/dev/null; then
    echo "WARN: fee headroom not checked (run pnpm install in $repo, or pnpm check:fees elsewhere)"
    return 0
  fi
  local out
  if out="$(cd "$repo/scripts/testnet-e2e" && node --experimental-strip-types --no-warnings fee-headroom.ts 2>&1)"; then
    echo "fee headroom and contract TTL: ok"
  else
    printf '%s\n' "$out" | grep -E 'OVER|UNDER|MISSING|check:fees' | sed 's/^/WARN: fee headroom: /'
  fi
  return 0
}

# The files under public/ are served (standalone builds do not carry them by themselves).
code="$(curl -s -o /dev/null -w '%{http_code}' "$base/theme-init.js")"
[ "$code" = 200 ] || fail "GET /theme-init.js answered $code: copy apps/web/public into the release (build.sh)"

# With the beta gate on (ARRHA_BETA_GATE=on) the desk and wallet send a visitor without a pass
# to /beta and the APIs answer 401: check that the gate holds, then stop (the relay is behind it).
status="$(curl -s "$base/api/beta/status")"
case "$status" in
  *'"gate":true'*) echo "beta gate: on" ;;
  *'"gate":false'*) echo "beta gate: off (ARRHA_BETA_GATE unset or off): /merchant and /wallet are open" ;;
  *) fail "GET /api/beta/status answered unexpectedly: $status" ;;
esac
if printf %s "$status" | grep -q '"gate":true'; then
  if printf %s "$status" | grep -q '"configured":false'; then
    fail "the beta gate is on but not set up: check ARRHA_BETA_CODES, ARRHA_BETA_SECRET and ARRHA_TRUSTED_PROXY_HOPS (journalctl -u arrha-app names the problem)"
  fi
  for path in / /beta; do
    code="$(curl -s -o /dev/null -w '%{http_code}' "$base$path")"
    [ "$code" = 200 ] || fail "GET $path answered $code"
  done
  for path in /merchant /wallet; do
    loc="$(curl -s -o /dev/null -w '%{http_code} %{redirect_url}' "$base$path")"
    case "$loc" in
      "307 "*"/beta?next="*) ;;
      *) fail "GET $path without a beta pass answered: $loc" ;;
    esac
  done
  for endpoint in faucet relay; do
    body="$(curl -s -X POST -H 'content-type: application/json' -d '{"smoke":true}' "$base/api/$endpoint")"
    case "$body" in
      *BETA_LOCKED*) ;;
      *) fail "/api/$endpoint without a beta pass answered: $body" ;;
    esac
  done
  echo "OK: beta gate on and holding; pages and APIs behind it were not checked ($base)"
  fee_headroom
  exit 0
fi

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
fee_headroom
