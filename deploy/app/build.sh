#!/usr/bin/env bash
# Build one release of the Arrha web app (with the relay) into a new folder.
#
#   deploy/app/build.sh <output dir that does not exist yet>
#
# Run it on the server, from a clean checkout at the release commit, with the server's own Node:
# better-sqlite3 is a native module and must be compiled for the Node that runs it.
# Public build settings come only from deploy/app/build.env; nothing secret is read.
set -euo pipefail

out="${1:?usage: deploy/app/build.sh <output dir that does not exist yet>}"
cd "$(dirname "$0")/../.."

fail() {
  echo "build.sh: $*" >&2
  exit 1
}

[ ! -e "$out" ] || fail "$out already exists; give a new folder"
major="$(node -p 'process.versions.node.split(".")[0]')"
[ "$major" -ge 22 ] || fail "Node 22 or later is needed (found $(node --version))"
[ -z "$(git status --porcelain)" ] || fail "the checkout has uncommitted changes; build from a clean commit"
# The build must read its settings from build.env only, never from a stray local file.
for f in apps/web/.env apps/web/.env.local apps/web/.env.production apps/web/.env.production.local; do
  [ ! -e "$f" ] || fail "$f exists; remove it (settings come from deploy/app/build.env)"
done

pnpm install --frozen-lockfile

set -a
# shellcheck source=deploy/app/build.env
. deploy/app/build.env
set +a
unset NEXT_DIST_DIR
export NEXT_TELEMETRY_DISABLED=1
pnpm --filter @arrha/web build

# The standalone server, its traced node_modules, and the static assets it does not copy itself.
mkdir -p "$out"
cp -R apps/web/.next/standalone/. "$out/"
cp -R apps/web/.next/static "$out/apps/web/.next/static"
# Nor does it copy public/: without it /theme-init.js, the door art and the icons answer 404, and
# the landing's scroll scenes lose the `data-js` mark that gives them their scroll length.
cp -R apps/web/public "$out/apps/web/public"
[ -f "$out/apps/web/public/theme-init.js" ] || fail "public/ was not copied into the release"
# The relay package on its own, with production dependencies only, for the TTL upkeep timer
# (arrha-ttl-extend.service runs tools/relay/scripts/ttl-extend.ts with plain node).
pnpm --filter @arrha/relay deploy --prod --legacy "$out/tools/relay"
git rev-parse HEAD > "$out/RELEASE"
echo "built $(cat "$out/RELEASE") with Node $(node --version) into $out"
