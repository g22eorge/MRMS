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
#   BACKUP_REMOTE      rclone destination for an off-site copy (empty: none)
#   BACKUP_AGE_RECIPIENT  age public key (age1...). When set, the off-site copy
#                      is encrypted to it before it leaves this server, so the
#                      storage company, or anyone who reaches the bucket, sees
#                      only ciphertext. Only the matching private key, kept off
#                      this server, can open it (docs/deployment.md, Backups).
#   BACKUP_RESTORE_TEST_DAYS  restore the newest dump into a scratch database
#                      this often (default 7, 0 turns it off), so a backup that
#                      cannot be restored is found before it is needed.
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
if [ -n "${BACKUP_REMOTE:-}" ] && [ -z "${BACKUP_AGE_RECIPIENT:-}" ]; then log "WARNING: off-site copies are NOT encrypted (BACKUP_AGE_RECIPIENT is empty)"; fi
BACKUP_RESTORE_TEST_DAYS="${BACKUP_RESTORE_TEST_DAYS:-7}"
STATUS_FILE="${BACKUP_DIR}/backup-status.txt"

# Restore a dump into a throwaway database and check it holds the same tables
# and the businesses. Never touches the live database: the scratch one is
# made, checked and dropped. Prints why on failure.
restore_check() {
  dump="$1"
  scratch="${PGDATABASE}_restore_check"
  dropdb --if-exists "$scratch" 2>/dev/null || true
  createdb "$scratch" || { echo "could not create ${scratch}"; return 1; }
  if ! pg_restore --no-owner --no-privileges --exit-on-error -d "$scratch" "$dump" 2>/tmp/restore.err; then
    echo "pg_restore failed: $(tail -1 /tmp/restore.err 2>/dev/null)"
    dropdb --if-exists "$scratch" 2>/dev/null || true
    return 1
  fi
  count_tables='SELECT count(*) FROM information_schema.tables WHERE table_schema = '"'"'public'"'"''
  live_tables="$(psql -Atc "$count_tables" 2>/dev/null || echo "?")"
  copy_tables="$(psql -d "$scratch" -Atc "$count_tables" 2>/dev/null || echo "?")"
  copy_orgs="$(psql -d "$scratch" -Atc 'SELECT count(*) FROM "Organization"' 2>/dev/null || echo 0)"
  dropdb --if-exists "$scratch" 2>/dev/null || true
  if [ "$live_tables" != "$copy_tables" ]; then echo "restored ${copy_tables} tables, live has ${live_tables}"; return 1; fi
  if [ "${copy_orgs:-0}" -lt 1 ] 2>/dev/null; then echo "restored copy holds no businesses"; return 1; fi
  echo "restored ${copy_tables} tables and ${copy_orgs} businesses"
  return 0
}

# Days since the last restore test, from the status file; a large number when there was none.
days_since_restore() {
  last="$(sed -n 's/^restore_at=//p' "$STATUS_FILE" 2>/dev/null | head -1)"
  [ -z "$last" ] && { echo 9999; return; }
  then_s="$(date -u -d "$(echo "$last" | sed -E 's/^([0-9]{4})([0-9]{2})([0-9]{2})T([0-9]{2})([0-9]{2})([0-9]{2})Z$/\1-\2-\3 \4:\5:\6/')" +%s 2>/dev/null || echo 0)"
  echo $(( ( $(date -u +%s) - then_s ) / 86400 ))
}

while true; do
  stamp="$(date -u '+%Y%m%dT%H%M%SZ')"
  target="${BACKUP_DIR}/mrms-${stamp}.dump"

  # Write to a temporary name and move on success, so a dump interrupted
  # halfway can never be mistaken for a usable backup.
  dump_state="failed"
  offsite_state="off"
  offsite_encrypted="no"
  offsite_error=""
  restore_state="$(sed -n 's/^restore=//p' "$STATUS_FILE" 2>/dev/null | head -1)"
  restore_at="$(sed -n 's/^restore_at=//p' "$STATUS_FILE" 2>/dev/null | head -1)"
  restore_state="${restore_state:-never}"
  if pg_dump -Fc -f "${target}.partial"; then
    mv "${target}.partial" "$target"
    dump_state="ok"
    log "wrote $(basename "$target") ($(du -h "$target" | cut -f1))"
    # A second copy somewhere that is not this server. Without it, losing the
    # server loses every backup along with the database. Off unless
    # BACKUP_REMOTE names an rclone destination (see docs/deployment.md); a
    # failed upload is logged and leaves the local dump in place.
    if [ -n "${BACKUP_REMOTE:-}" ]; then
      upload="$target"
      if [ -n "${BACKUP_AGE_RECIPIENT:-}" ]; then
        # Encrypted beside the dump, sent, then removed: the local dump stays
        # plain so Settings -> Backups can still download it.
        if age -r "$BACKUP_AGE_RECIPIENT" -o "${target}.age" "$target" 2>/tmp/age.err; then
          upload="${target}.age"
          offsite_encrypted="yes"
        else
          offsite_error="encryption: $(tail -1 /tmp/age.err 2>/dev/null)"
          log "ENCRYPTION FAILED — $(tail -1 /tmp/age.err 2>/dev/null); nothing sent off-site this run"
          upload=""
        fi
      fi
      if [ -z "$upload" ]; then
        offsite_state="failed"
      elif rclone copy --no-traverse "$upload" "$BACKUP_REMOTE" 2>/tmp/rclone.err; then
        log "copied $(basename "$upload") off-site to ${BACKUP_REMOTE}"
        offsite_state="ok"
        if [ -n "${BACKUP_REMOTE_KEEP_DAYS:-}" ]; then
          rclone delete --min-age "${BACKUP_REMOTE_KEEP_DAYS}d" "$BACKUP_REMOTE" 2>>/tmp/rclone.err || true
        fi
      else
        offsite_error="upload: $(tail -1 /tmp/rclone.err 2>/dev/null)"
        log "OFF-SITE COPY FAILED — $(tail -1 /tmp/rclone.err 2>/dev/null); the local dump is intact"
        offsite_state="failed"
      fi
      rm -f "${target}.age"
    fi

    # A backup nobody has restored is a hope, not a backup.
    if [ "$BACKUP_RESTORE_TEST_DAYS" = "0" ]; then
      restore_state="off"
    elif [ "$(days_since_restore)" -ge "$BACKUP_RESTORE_TEST_DAYS" ]; then
      if result="$(restore_check "$target")"; then
        restore_state="ok"
        log "restore test passed: ${result}"
      else
        restore_state="failed"
        log "RESTORE TEST FAILED — ${result}"
      fi
      restore_at="$stamp"
    fi
  else
    rm -f "${target}.partial"
    log "FAILED — pg_dump exited non-zero; previous dumps are untouched"
  fi

  # What the last run did, for Settings → Backups and the platform health
  # check: a failure was only ever written to this container's log, where
  # nobody looks (owner, 2026-12-20). Written whole, then moved into place.
  # The reason a copy failed, on one line and short, so Settings -> Backups
  # can say what to fix without anyone reading the container log.
  offsite_error="$(printf '%s' "$offsite_error" | tr '\r\n' '  ' | cut -c1-240)"
  printf 'at=%s\ndump=%s\noffsite=%s\noffsite_encrypted=%s\noffsite_error=%s\nrestore=%s\nrestore_at=%s\nrestore_every_days=%s\n' \
    "$stamp" "$dump_state" "$offsite_state" "$offsite_encrypted" "$offsite_error" "$restore_state" "${restore_at:-}" "$BACKUP_RESTORE_TEST_DAYS" > "${BACKUP_DIR}/backup-status.tmp" \
    && mv "${BACKUP_DIR}/backup-status.tmp" "${BACKUP_DIR}/backup-status.txt"

  deleted="$(find "$BACKUP_DIR" -name 'mrms-*.dump' -type f -mtime "+${BACKUP_KEEP_DAYS}" -print -delete | wc -l | tr -d ' ')"
  [ "$deleted" != "0" ] && log "pruned ${deleted} dump(s) older than ${BACKUP_KEEP_DAYS} days"

  sleep "$BACKUP_INTERVAL"
done
