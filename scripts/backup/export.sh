#!/usr/bin/env bash
# Encrypted off-platform export (§10, M8, Q-49): payments, subscriptions, commissions, plus the
# referral codes and payouts that commissions point to. CSV per table + SHA-256 manifest, packed
# and encrypted with AES-256 (gpg, symmetric) under BACKUP_PASSPHRASE.
# Usage: DB_URL=postgres://... BACKUP_PASSPHRASE=... scripts/backup/export.sh <output.tar.gz.gpg>
set -euo pipefail
: "${DB_URL:?DB_URL is required}"
: "${BACKUP_PASSPHRASE:?BACKUP_PASSPHRASE is required}"
OUT="${1:?output file required}"
if [ "${#BACKUP_PASSPHRASE}" -lt 20 ]; then echo "BACKUP_PASSPHRASE must be 20+ characters" >&2; exit 1; fi

# Parents first: the restore loads in this order.
TABLES="subscriptions referral_codes payouts payments commissions"
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
mkdir "$WORK/backup"

# One repeatable-read snapshot for all tables, rows in primary-key order (stable checksums).
{
  echo "begin transaction isolation level repeatable read read only;"
  for t in $TABLES; do
    echo "\\copy (select * from public.$t order by 1) to '$WORK/backup/$t.csv' with (format csv, header true)"
  done
  echo "commit;"
} | psql "$DB_URL" -v ON_ERROR_STOP=1 -q

(cd "$WORK/backup" && sha256sum ./*.csv > MANIFEST.sha256 && \
  { echo "created_at=$(date -u +%Y-%m-%dT%H:%M:%SZ)"; for t in $TABLES; do
      echo "$t=$(($(wc -l < "$t.csv") - 1))"; done; } > COUNTS)

tar -C "$WORK" -czf "$WORK/backup.tar.gz" backup
gpg --batch --yes --quiet --pinentry-mode loopback --passphrase-fd 3 \
  --symmetric --cipher-algo AES256 --output "$OUT" "$WORK/backup.tar.gz" 3<<<"$BACKUP_PASSPHRASE"
echo "export ok: $(cat "$WORK/backup/COUNTS" | tr '\n' ' ')"
