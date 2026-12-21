#!/usr/bin/env bash
# Fails if any tracked text file contains an em dash (U+2014). Owner rule: rewrite with a
# comma, colon, parentheses or a new sentence; never "--" or an en dash. See docs/ENGINEERING.md.
# Excluded: apps/web/AGENTS.md, which next dev generates.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
dash=$(printf '\342\200\224') # U+2014 in UTF-8, so this file does not contain it literally
if found=$(git grep -nI -F -e "$dash" -- . ':!apps/web/AGENTS.md'); then
  printf '%s\n' "$found"
  echo "error: em dash (U+2014) found above; rewrite those sentences." >&2
  # A test that checks copy for the dash needs the character without writing it: a "\u2014"
  # escape is turned back into the dash by prettier (22 Dec 2026, PR #9).
  if printf '%s\n' "$found" | grep -qE '^[^:]+\.(test|spec)\.tsx?:'; then
    echo "hint: in a test, build it from its code point: String.fromCharCode(0x2014)" >&2
  fi
  exit 1
fi
echo "No em dashes in tracked files."
