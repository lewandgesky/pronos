#!/usr/bin/env bash
# End-to-end restore test (M8, "restauration testée"), run by CI on the local stack:
# checksum of the live tables -> encrypted export -> decrypt, verify the manifest, empty the
# tables and reload them inside a transaction -> same checksums -> rollback. Also checks that a
# wrong passphrase is refused. The live rows are never changed.
# Usage: DB_URL=postgres://... scripts/backup/restore-test.sh
set -euo pipefail
: "${DB_URL:?DB_URL is required}"
export BACKUP_PASSPHRASE="restore-test-$(openssl rand -hex 16)"
DIR=$(cd "$(dirname "$0")" && pwd)
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT

TABLES="subscriptions referral_codes payouts payments commissions"
for t in $TABLES; do
  psql "$DB_URL" -tA -c "select '$t ' || count(*) || ':' || coalesce(md5(string_agg(x::text, '|' order by x::text)), '-') from public.$t x"
done > "$WORK/before.txt"
sed 's/:.*//' "$WORK/before.txt"
grep -q '^payments [1-9]' "$WORK/before.txt" || { echo "no payment to back up: the test would prove nothing" >&2; exit 1; }
grep -q '^commissions [1-9]' "$WORK/before.txt" || { echo "no commission to back up" >&2; exit 1; }

"$DIR/export.sh" "$WORK/backup.tar.gz.gpg"
VERIFY_IN_PLACE=1 "$DIR/restore.sh" "$WORK/backup.tar.gz.gpg" | grep -v '^restore ok' > "$WORK/after.txt"
diff "$WORK/before.txt" "$WORK/after.txt"

# The live data is unchanged after the rolled-back restore.
for t in $TABLES; do
  psql "$DB_URL" -tA -c "select '$t ' || count(*) || ':' || coalesce(md5(string_agg(x::text, '|' order by x::text)), '-') from public.$t x"
done | diff "$WORK/before.txt" -

if BACKUP_PASSPHRASE="wrong-passphrase-123456" "$DIR/restore.sh" "$WORK/backup.tar.gz.gpg" 2>/dev/null; then
  echo "restore accepted a wrong passphrase" >&2; exit 1
fi
echo "restore test ok"
