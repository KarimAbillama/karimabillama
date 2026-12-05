#!/usr/bin/env bash
# EDGE SCM nightly backup: database dump (+ checksum) and stored files (drawings, photos).
# Run by cron at 01:30; run by hand any time:  sudo /usr/local/sbin/edge-scm-backup
set -euo pipefail
set -a; . /etc/edge-scm/edge.env; set +a
DIR="${BACKUP_DIR:-/var/backups/edge-scm}"; KEEP="${BACKUP_KEEP_DAYS:-30}"
mkdir -p "$DIR"
FILE="$DIR/edge-$(date +%Y%m%d-%H%M).dump"
pg_dump --dbname="$DATABASE_URL" --format=custom --no-owner --no-privileges --file="$FILE"
(cd "$DIR" && sha256sum "$(basename "$FILE")" > "$(basename "$FILE").sha256")
rsync -a "${FILES_DIR:-/var/lib/edge-scm/files}/" "$DIR/files/"
echo "$(date '+%F %T') backup written: $FILE"
if [ -n "${BACKUP_COPY_TO:-}" ]; then
  rsync -a "$FILE" "$FILE.sha256" "$BACKUP_COPY_TO/" && rsync -a "$DIR/files/" "$BACKUP_COPY_TO/files/" && echo "copied to $BACKUP_COPY_TO" || echo "WARNING: copy to $BACKUP_COPY_TO failed"
fi
find "$DIR" -maxdepth 1 -name 'edge-*.dump*' -mtime +"$KEEP" -delete
