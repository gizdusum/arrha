#!/usr/bin/env bash
# Six visitors on one Wi-Fi open the app at once: about 210 build files from one address. None
# may be refused (docs/sealed-fixes.md). Then the same for 100 requests of a picture. Run it after any nginx change; it takes a few seconds.
# Usage: deploy/app/check-static-limit.sh [https://arrha.app]
set -euo pipefail
base="${1:-https://arrha.app}"
page="$(curl -fsS "$base/beta")"
file="$(grep -oE '/_next/static/[^"\\]+\.js' <<<"$page" | sort -u | sed -n 1p)"
[ -n "$file" ] || { echo "FAIL: no build file found on $base/beta" >&2; exit 1; }
# One connection, many requests: a lost connection attempt must not look like a refusal.
codes="$(curl -sZ --parallel-max 50 --max-time 30 -o /dev/null -w '%{http_code}\n' "$base$file?n=[1-210]" || true)"
refused="$(grep -c '^429$' <<<"$codes" || true)"
ok="$(grep -c '^200$' <<<"$codes" || true)"
[ "$refused" = 0 ] || { echo "FAIL: $refused of 210 build files refused (429)" >&2; exit 1; }
[ "$ok" = 210 ] || { echo "FAIL: only $ok of 210 answered 200, none refused: check the network and the app" >&2; exit 1; }
echo "OK: 210 build files at once, none refused ($base)"
codes="$(curl -sZ --parallel-max 50 --max-time 30 -o /dev/null -w '%{http_code}\n' "$base/night/guard-wide-depth.webp?n=[1-100]" || true)"
refused="$(grep -c '^429$' <<<"$codes" || true)"
ok="$(grep -c '^200$' <<<"$codes" || true)"
[ "$refused" = 0 ] || { echo "FAIL: $refused of 100 pictures refused (429)" >&2; exit 1; }
[ "$ok" = 100 ] || { echo "FAIL: only $ok of 100 pictures answered 200, none refused: check the network and the app" >&2; exit 1; }
echo "OK: 100 pictures at once, none refused ($base)"
