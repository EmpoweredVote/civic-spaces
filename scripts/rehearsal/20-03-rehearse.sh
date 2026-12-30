#!/usr/bin/env bash
# Rehearse the unapplied migrations plus an arms file against PRODUCTION, inside
# ONE transaction that always ROLLs BACK.
#
# 🔴 ~/.cs-db-url IS PRODUCTION (the postgres role). It is read into a variable
#    and never echoed, never passed on a command line, and never written to a
#    file. psql takes it on stdin-free `-d "$URL"`, which does not reach the
#    process list of another user on this machine.
#
# 🔴 20-02's eight migrations are NOT APPLIED. Every rehearsal therefore builds
#    the whole state from 20261230000000 forward. Each file's own BEGIN;/COMMIT;
#    is stripped, because the point is that NOTHING here commits.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
ARMS="${1:?usage: rehearse.sh <arms.sql>}"

MIGRATIONS=(
  20261230000000_the_record.sql
  20261230000100_community_removal.sql
  20261230000200_tombstones_in_the_feed.sql
  20261230000300_community_history.sql
  20261230000400_appeals.sql
  20261230000500_appeal_decisions.sql
  20261230000600_admin_reach.sql
  20261230000700_member_display_and_settings.sql
  20261230000800_appeal_read.sql
)

BUNDLE="${TMPDIR:-/tmp}/cs-rehearse-bundle.sql"
{
  echo "BEGIN;"
  echo "SET LOCAL client_min_messages = WARNING;"
  for m in "${MIGRATIONS[@]}"; do
    echo "-- ---- $m ----"
    # Strip ONLY a line that is exactly BEGIN; or COMMIT; — never a BEGIN that
    # opens a plpgsql block.
    sed -E '/^[[:space:]]*(BEGIN|COMMIT);[[:space:]]*$/d' "$REPO/supabase/migrations/$m"
  done
  echo "-- ---- arms ----"
  cat "$ARMS"
  echo "ROLLBACK;"
} > "$BUNDLE"

URL="$(tr -d '\r\n' < "$HOME/.cs-db-url")"
PGOPTIONS='--client-min-messages=warning' psql -X -q -v ON_ERROR_STOP=1 -d "$URL" -f "$BUNDLE"
