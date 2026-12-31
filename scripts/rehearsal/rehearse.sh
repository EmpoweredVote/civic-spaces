#!/usr/bin/env bash
# Run an arms file against PRODUCTION inside ONE transaction that always ROLLs BACK.
#
#   bash scripts/rehearsal/rehearse.sh <arms.sql> [not-yet-applied-migration.sql ...]
#
# 🔴 ~/.cs-db-url IS PRODUCTION (the postgres role). It is read into a variable
#    and never echoed, never passed on a command line, and never written to a
#    file. psql takes it on `-d "$URL"`, which does not reach the process list
#    of another user on this machine.
#
# 🔴 IT REPLAYS NOTHING BY DEFAULT, AND THAT DEFAULT IS THE WHOLE POINT.
#    This runner used to carry a hardcoded list of nine migration files and
#    replay all of them before every arms file, because on the day it was
#    written none of 20-02 or 20-03 was live. They were applied on 2026-12-31
#    and the list was not changed, so the script errored on its own first
#    statement — a rehearsal harness that cannot run is a rehearsal nobody
#    does. Replaying nothing means the arms measure THE SCHEMA PRODUCTION
#    ACTUALLY HAS, which is the stronger test and the one that caught A8:
#    the repo read as fixed while the database was not, because the fix had
#    been edited into an already-applied file.
#
# 🔴 WHY THE LIST IS NOT READ FROM THE DATABASE.
#    `supabase_migrations.schema_migrations` records only the applies that
#    chose to write a row. Measured 2026-12-31: 37 of this repo's 54 migration
#    files are live in production and absent from that table, 20260327000000
#    through 20261229020200 among them. So "not in the ledger" does not mean
#    "not applied", and a ledger-driven replay would try to recreate the whole
#    schema on top of itself. The files to replay have to be NAMED BY THE
#    CALLER, at the call site, by the person who knows what they have not
#    applied yet. An empty list is the normal case.
#
# 🔴 THE ARMS FILE MUST NOT CARRY ITS OWN TRANSACTION CONTROL. This script
#    supplies the BEGIN and the ROLLBACK; a stray `COMMIT;` in an arms file
#    would commit scratch rows TO PRODUCTION. The check below refuses the run.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"

ARMS="${1:?usage: rehearse.sh <arms.sql> [not-yet-applied-migration.sql ...]}"
shift
MIGRATIONS=("$@")

[ -r "$ARMS" ] || { echo "rehearse: cannot read arms file: $ARMS" >&2; exit 2; }

# A line that is exactly BEGIN; / COMMIT; / ROLLBACK; — never a plpgsql BEGIN,
# which carries no semicolon.
if grep -nE '^[[:space:]]*(BEGIN|COMMIT|ROLLBACK)[[:space:]]*;' "$ARMS"; then
  echo "rehearse: REFUSED — the arms file above carries its own transaction control." >&2
  echo "rehearse: this runner supplies BEGIN and ROLLBACK; a COMMIT here writes to PRODUCTION." >&2
  exit 2
fi

BUNDLE="$(mktemp "${TMPDIR:-/tmp}/cs-rehearse-XXXXXX.sql")"
trap 'rm -f "$BUNDLE"' EXIT

{
  echo "BEGIN;"
  echo "SET LOCAL client_min_messages = WARNING;"
  echo "\\echo '-- rehearsing against production, inside a transaction that rolls back'"
  echo "SELECT now() AT TIME ZONE 'UTC' AS utc_now,"
  echo "       (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace"
  echo "         WHERE n.nspname = 'civic_spaces') AS cs_functions_before;"

  if [ "${#MIGRATIONS[@]}" -eq 0 ]; then
    echo "\\echo '-- replaying no migrations: the arms read the live schema'"
  else
    for m in "${MIGRATIONS[@]}"; do
      [ -r "$m" ] || m="$REPO/supabase/migrations/$(basename "$m")"
      [ -r "$m" ] || { echo "rehearse: cannot read migration: $m" >&2; exit 2; }
      echo "-- ---- $(basename "$m") ----"
      # Strip ONLY a line that is exactly BEGIN; or COMMIT; — never a BEGIN that
      # opens a plpgsql block.
      sed -E '/^[[:space:]]*(BEGIN|COMMIT);[[:space:]]*$/d' "$m"
    done
  fi

  echo "-- ---- arms ----"
  cat "$ARMS"
  echo "ROLLBACK;"
  echo "\\echo '-- rolled back'"
} > "$BUNDLE"

if [ "${#MIGRATIONS[@]}" -eq 0 ]; then
  echo "rehearse: replaying 0 migrations; arms = $(basename "$ARMS")"
else
  echo "rehearse: replaying ${#MIGRATIONS[@]} migration(s) first; arms = $(basename "$ARMS")"
fi

URL="$(tr -d '\r\n' < "$HOME/.cs-db-url")"
PGOPTIONS='--client-min-messages=warning' psql -X -q -v ON_ERROR_STOP=1 -d "$URL" -f "$BUNDLE"
