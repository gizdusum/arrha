#!/usr/bin/env bash
# Fails if any tracked text file contains an em dash (U+2014). Owner rule: rewrite with a
# comma, colon, parentheses or a new sentence; never "--" or an en dash. See docs/ENGINEERING.md.
# Excluded: owner-written the project rules and docs/HANDOFF.md, and the generated apps/web/AGENTS.md.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
dash=$(printf '\342\200\224') # U+2014 in UTF-8, so this file does not contain it literally
if git grep -nI -F -e "$dash" -- . \
  ':!the project rules' ':!docs/HANDOFF.md' ':!apps/web/AGENTS.md'; then
  echo "error: em dash (U+2014) found above; rewrite those sentences." >&2
  exit 1
fi
echo "No em dashes in tracked files."
