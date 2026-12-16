#!/usr/bin/env bash
# Restores an export made by export.sh (§10, M8). Decrypts, checks the SHA-256 manifest, then loads
# the tables in one transaction. The target tables must be empty (fresh project, see
# docs/runbooks/backup-restore.md); triggers are skipped during the load
# (session_replication_role = replica), as for any logical restore of already-valid rows.
#
# VERIFY_IN_PLACE=1 (restore test only): empties the tables inside the transaction, loads the
# export, prints a checksum per table, then ROLLS BACK: the live data is never changed.
#
# Usage: DB_URL=postgres://... BACKUP_PASSPHRASE=... scripts/backup/restore.sh <file.tar.gz.gpg>
set -euo pipefail
: "${DB_URL:?DB_URL is required}"
: "${BACKUP_PASSPHRASE:?BACKUP_PASSPHRASE is required}"
IN="${1:?input file required}"
VERIFY_IN_PLACE="${VERIFY_IN_PLACE:-0}"

TABLES="subscriptions referral_codes payouts payments commissions"
REVERSED="commissions payments payouts referral_codes subscriptions"
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT

gpg --batch --quiet --pinentry-mode loopback --passphrase-fd 3 --decrypt "$IN" \
  3<<<"$BACKUP_PASSPHRASE" > "$WORK/backup.tar.gz"
tar -C "$WORK" -xzf "$WORK/backup.tar.gz"
(cd "$WORK/backup" && sha256sum --check --quiet MANIFEST.sha256)

{
  echo "begin;"
  echo "set local session_replication_role = replica;"
  if [ "$VERIFY_IN_PLACE" = 1 ]; then
    for t in $REVERSED; do echo "delete from public.$t;"; done
  fi
  for t in $TABLES; do
    echo "do \$\$ begin if exists (select 1 from public.$t) then raise exception 'table $t is not empty'; end if; end \$\$;"
    echo "\\copy public.$t from '$WORK/backup/$t.csv' with (format csv, header true)"
  done
  if [ "$VERIFY_IN_PLACE" = 1 ]; then
    for t in $TABLES; do
      echo "select '$t ' || count(*) || ':' || coalesce(md5(string_agg(x::text, '|' order by x::text)), '-') from public.$t x;"
    done
    echo "rollback;"
  else
    echo "commit;"
  fi
} | psql "$DB_URL" -v ON_ERROR_STOP=1 -q -tA
echo "restore ok: $(tr '\n' ' ' < "$WORK/backup/COUNTS")"
