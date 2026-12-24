#!/usr/bin/env bash
# Copies the newest server backup to ~/.arrha/backups on this Mac (folders 700, files 600) and
# checks it. Prints names and results only, never contents. Run it from a checkout:
#   deploy/ops/pull-backup.sh
# The server is the first numeric Host in ~/.ssh/config; ARRHA_SSH=user@host overrides it.
set -euo pipefail
umask 077
target="${ARRHA_SSH:-root@$(awk '/^Host [0-9]/{print $2; exit}' ~/.ssh/config)}"
dest="$HOME/.arrha/backups"
mkdir -p "$dest" && chmod 700 "$dest"
remote() { ssh -o BatchMode=yes -o ConnectTimeout=15 "$target" "$1" 2> /dev/null; }

name="$(remote "ls -1 /srv/arrha/backups | grep -E '^[0-9]{8}T[0-9]{6}Z\$' | tail -1")" || name=""
[[ "$name" =~ ^[0-9]{8}T[0-9]{6}Z$ ]] || { echo "no backup found, or the server did not answer" >&2; exit 1; }
if [ -e "$dest/$name" ]; then
  echo "$name is already here"
else
  tmp="$(mktemp -d "$dest/.partial-XXXXXX")"
  trap 'rm -rf "$tmp"' EXIT
  remote "tar -C /srv/arrha/backups/$name -cf - app.env beta-usage.json relay.db SHA256SUMS" | tar -C "$tmp" -xf -
  (cd "$tmp" && shasum -a 256 -c SHA256SUMS > /dev/null)
  chmod 600 "$tmp"/*
  mv "$tmp" "$dest/$name"
  trap - EXIT
  echo "copied $name"
fi
(cd "$dest/$name" && shasum -a 256 -c SHA256SUMS)
