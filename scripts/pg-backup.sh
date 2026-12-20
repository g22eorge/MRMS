#!/bin/sh
# Periodic pg_dump into a mounted volume.
#
# SQLite's backup story was "copy one file". Postgres has no such thing, and the
# database now lives in a container volume, so backups have to be deliberate —
# this is the piece that replaces that convenience.
#
# Environment:
#   PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE   connection (standard libpq vars)
#   BACKUP_DIR         where dumps land (default /backups)
#   BACKUP_INTERVAL    seconds between dumps (default 86400)
#   BACKUP_KEEP_DAYS   delete dumps older than this (default 14)
#
# Custom format (-Fc): compressed, and restorable selectively with pg_restore.
set -eu

BACKUP_DIR="${BACKUP_DIR:-/backups}"
BACKUP_INTERVAL="${BACKUP_INTERVAL:-86400}"
BACKUP_KEEP_DAYS="${BACKUP_KEEP_DAYS:-14}"

mkdir -p "$BACKUP_DIR"
# The app container mounts this volume too (Settings → Backups) and runs as the
# unprivileged `node` user, while this service runs as root. Deleting a file
# needs write on the directory, not the file, so without this the page can list
# and download dumps but every delete fails. The volume is private to these two
# services; the dumps themselves stay 0644.
chmod 0777 "$BACKUP_DIR"

log() { echo "[backup] $(date -u '+%Y-%m-%dT%H:%M:%SZ') $*"; }

log "target ${PGUSER:-?}@${PGHOST:-?}:${PGPORT:-5432}/${PGDATABASE:-?}"
log "interval ${BACKUP_INTERVAL}s, keeping ${BACKUP_KEEP_DAYS} days, into ${BACKUP_DIR}"
if [ -n "${BACKUP_REMOTE:-}" ]; then log "off-site copy to ${BACKUP_REMOTE}"; else log "no off-site copy configured (BACKUP_REMOTE is empty) — dumps exist on this server only"; fi

while true; do
  stamp="$(date -u '+%Y%m%dT%H%M%SZ')"
  target="${BACKUP_DIR}/mrms-${stamp}.dump"

  # Write to a temporary name and move on success, so a dump interrupted
  # halfway can never be mistaken for a usable backup.
  dump_state="failed"
  offsite_state="off"
  if pg_dump -Fc -f "${target}.partial"; then
    mv "${target}.partial" "$target"
    dump_state="ok"
    log "wrote $(basename "$target") ($(du -h "$target" | cut -f1))"
    # A second copy somewhere that is not this server. Without it, losing the
    # server loses every backup along with the database. Off unless
    # BACKUP_REMOTE names an rclone destination (see docs/deployment.md); a
    # failed upload is logged and leaves the local dump in place.
    if [ -n "${BACKUP_REMOTE:-}" ]; then
      if rclone copy --no-traverse "$target" "$BACKUP_REMOTE" 2>/tmp/rclone.err; then
        log "copied $(basename "$target") off-site to ${BACKUP_REMOTE}"
        offsite_state="ok"
        if [ -n "${BACKUP_REMOTE_KEEP_DAYS:-}" ]; then
          rclone delete --min-age "${BACKUP_REMOTE_KEEP_DAYS}d" "$BACKUP_REMOTE" 2>>/tmp/rclone.err || true
        fi
      else
        log "OFF-SITE COPY FAILED — $(tail -1 /tmp/rclone.err 2>/dev/null); the local dump is intact"
        offsite_state="failed"
      fi
    fi
  else
    rm -f "${target}.partial"
    log "FAILED — pg_dump exited non-zero; previous dumps are untouched"
  fi

  # What the last run did, for Settings → Backups and the platform health
  # check: a failure was only ever written to this container's log, where
  # nobody looks (owner, 2026-12-20). Written whole, then moved into place.
  printf 'at=%s\ndump=%s\noffsite=%s\n' "$stamp" "$dump_state" "$offsite_state" > "${BACKUP_DIR}/backup-status.tmp" \
    && mv "${BACKUP_DIR}/backup-status.tmp" "${BACKUP_DIR}/backup-status.txt"

  deleted="$(find "$BACKUP_DIR" -name 'mrms-*.dump' -type f -mtime "+${BACKUP_KEEP_DAYS}" -print -delete | wc -l | tr -d ' ')"
  [ "$deleted" != "0" ] && log "pruned ${deleted} dump(s) older than ${BACKUP_KEEP_DAYS} days"

  sleep "$BACKUP_INTERVAL"
done
