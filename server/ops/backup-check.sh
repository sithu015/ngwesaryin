#!/usr/bin/env bash
# [v7.8.8] NgweSarYin backup freshness check — host cron / systemd timer.
#
# Verifies the newest pg_dump backup in BACKUP_DIR is:
#   1. present, 2. younger than MAX_AGE_HOURS (default 26h, so a daily
#   dump may be up to 2h late before this alarms), 3. non-empty, and
#   4. a valid gzip stream (`gzip -t`).
# A backup that exists but is stale/corrupt is the classic silent
# failure; this check makes it loud via a non-zero exit code that cron
# mail / the external health-alert hook can surface.
#
# No secrets are read or needed.
#
# Exit codes:
#   0  latest backup OK
#   2  BACKUP_DIR missing / not a directory
#   3  no backup file matching BACKUP_GLOB
#   4  latest backup older than MAX_AGE_HOURS
#   5  latest backup is empty
#   6  latest backup fails gzip -t (corrupt / truncated)
#
# Overrides (environment): BACKUP_DIR, BACKUP_GLOB, MAX_AGE_HOURS.
set -u

BACKUP_DIR="${BACKUP_DIR:-/var/backups/ngwesaryin}"
BACKUP_GLOB="${BACKUP_GLOB:-*.sql.gz}"
MAX_AGE_HOURS="${MAX_AGE_HOURS:-26}"

if [ ! -d "$BACKUP_DIR" ]; then
  echo "backup-check: ERROR backup dir not found: $BACKUP_DIR" >&2
  exit 2
fi

# Newest matching file by modification time (Linux host, GNU find).
latest="$(
  find "$BACKUP_DIR" -maxdepth 1 -type f -name "$BACKUP_GLOB" \
    -printf '%T@ %p\n' 2>/dev/null | sort -nr | head -n 1 | cut -d' ' -f2-
)"

if [ -z "$latest" ] || [ ! -f "$latest" ]; then
  echo "backup-check: ERROR no backup matching '$BACKUP_GLOB' in $BACKUP_DIR" >&2
  exit 3
fi

now="$(date +%s)"
mtime="$(stat -c %Y "$latest" 2>/dev/null || echo 0)"
age_seconds=$((now - mtime))
max_age_seconds=$((MAX_AGE_HOURS * 3600))
size="$(stat -c %s "$latest" 2>/dev/null || echo 0)"

if [ "$age_seconds" -gt "$max_age_seconds" ]; then
  echo "backup-check: ERROR latest backup too old: $latest age=$((age_seconds / 3600))h limit=${MAX_AGE_HOURS}h" >&2
  exit 4
fi

if [ "$size" -le 0 ]; then
  echo "backup-check: ERROR latest backup is empty: $latest" >&2
  exit 5
fi

if ! gzip -t "$latest" 2>/dev/null; then
  echo "backup-check: ERROR latest backup corrupt (gzip -t failed): $latest" >&2
  exit 6
fi

echo "backup-check: OK $latest size=${size}B age=$((age_seconds / 60))m limit=${MAX_AGE_HOURS}h"
exit 0
