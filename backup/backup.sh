#!/usr/bin/env bash
# =====================================================================
#  Homeserver-Backup mit restic
#  - Nextcloud-Datenbank (Dump), Vaultwarden und SQLITE_DBS (SQLite-Backup),
#    Configs aus ~/docker und optional die Nextcloud-Dateien
#  - Schreibt eine Statusdatei fürs Panel und meldet Fehler per ntfy
#  Läuft als root über den systemd-Timer homeserver-backup.timer
# =====================================================================
set -Eeuo pipefail

# === KONFIGURATION ===================================================
# Standardwerte. Eigene Werte gehören nach /etc/homeserver/backup.conf
# (Vorlage: backup.conf.example), dann bleibt dieses Skript unverändert.
DOCKER_DIR="/opt/homeserver"          # Ordner mit docker-compose.yml und .env
NAS_MOUNT="/mnt/nas"                  # eingebundene Netzwerkfreigabe
RESTIC_HOST="$(hostname)"
RESTIC_PASSWORD_FILE="/root/.config/restic/password"

INCLUDE_NEXTCLOUD_DATA=1             # 1 = Nextcloud-Dateien mitsichern
NC_DATA_DIR=""                       # leer = $NAS_MOUNT/nextcloud
NC_DB_CONTAINER="nextcloud_db"
NC_DB_NAME="nextcloud"
NC_DB_USER="nextcloud"
VW_DIR=""                            # leer = $DOCKER_DIR/vaultwarden
SQLITE_DBS=()                        # weitere SQLite-Dateien (absolute Pfade), werden konsistent kopiert
EXTRA_EXCLUDES=()                    # Pfade, die nicht ins Backup sollen
KEEP_ARGS=(--keep-daily 7 --keep-weekly 4 --keep-monthly 6)

NTFY_URL=""                          # z. B. https://ntfy.sh/dein-geheimes-thema (leer = aus)
NOTIFY_ON_SUCCESS=0                  # 1 = auch bei Erfolg eine Nachricht schicken

STAGING="/var/backups/homeserver-staging"
STATUS_DIR="/var/lib/homeserver"

# shellcheck source=/dev/null
[[ -f /etc/homeserver/backup.conf ]] && source /etc/homeserver/backup.conf

NC_DATA_DIR="${NC_DATA_DIR:-$NAS_MOUNT/nextcloud}"
VW_DIR="${VW_DIR:-$DOCKER_DIR/vaultwarden}"
STATUS_FILE="$STATUS_DIR/backup-status.json"
export RESTIC_REPOSITORY="${RESTIC_REPOSITORY:-$NAS_MOUNT/backups/restic}"
export RESTIC_PASSWORD_FILE
export RESTIC_CACHE_DIR="${RESTIC_CACHE_DIR:-/var/cache/restic}"   # unter systemd ist kein $HOME gesetzt
export GODEBUG="asyncpreemptoff=1"   # von restic für SMB/CIFS empfohlen
# =====================================================================

START=$(date +%s)
STEP="Start"
SNAPSHOT=""
DATA_ADDED=0
REPO_SIZE=0
WARNING=""

log() { echo "[$(date '+%F %T')] $*"; }

notify() { # Titel, Nachricht, Priorität
  [[ -z "$NTFY_URL" ]] && return 0
  curl -fsS -m 15 -H "Title: $1" -H "Priority: ${3:-default}" -H "Tags: floppy_disk" \
       -d "$2" "$NTFY_URL" >/dev/null || log "Hinweis: ntfy-Nachricht konnte nicht gesendet werden"
}

write_status() { # Zustand (ok|warning|error), Nachricht
  local state="$1" msg="$2" now last_success=""
  now=$(date -Iseconds)
  mkdir -p "$STATUS_DIR"
  if [[ -f "$STATUS_FILE" ]]; then
    last_success=$(jq -r '.last_success // empty' "$STATUS_FILE" 2>/dev/null || true)
  fi
  [[ "$state" != "error" ]] && last_success="$now"
  jq -n \
    --arg state "$state" --arg message "$msg" --arg step "$STEP" \
    --arg finished "$now" --arg last_success "$last_success" \
    --arg snapshot "$SNAPSHOT" --arg warning "$WARNING" \
    --argjson duration_s "$(( $(date +%s) - START ))" \
    --argjson data_added "${DATA_ADDED:-0}" --argjson repo_size "${REPO_SIZE:-0}" \
    '{state:$state, message:$message, step:$step, finished:$finished,
      last_success:$last_success, duration_s:$duration_s, snapshot:$snapshot,
      data_added_bytes:$data_added, repo_size_bytes:$repo_size, warning:$warning}' \
    > "$STATUS_FILE.tmp"
  mv "$STATUS_FILE.tmp" "$STATUS_FILE"
  # Verlauf fürs Panel (die letzten 90 Läufe)
  jq -c . "$STATUS_FILE" >> "$STATUS_DIR/history.jsonl"
  tail -n 90 "$STATUS_DIR/history.jsonl" > "$STATUS_DIR/history.jsonl.tmp" && mv "$STATUS_DIR/history.jsonl.tmp" "$STATUS_DIR/history.jsonl"
}

on_error() {
  local rc=$?
  log "FEHLER im Schritt '$STEP' (Exit-Code $rc)"
  write_status error "Fehler im Schritt: $STEP" || true
  notify "Backup fehlgeschlagen" "Schritt: $STEP (Exit-Code $rc). Details: journalctl -u homeserver-backup" high
  exit "$rc"
}
trap on_error ERR
trap 'rm -rf "$STAGING"' EXIT   # Dumps nie liegen lassen

log "=== Backup startet ==="

# --- 1. NAS erreichbar? ----------------------------------------------
STEP="NAS prüfen"
ls "$NAS_MOUNT/" >/dev/null            # löst das Automount aus
findmnt -t cifs "$NAS_MOUNT" >/dev/null
mkdir -p "$NAS_MOUNT/backups"

# --- 2. Repository anlegen, falls noch nicht vorhanden ----------------
STEP="Repository prüfen"
if [[ ! -f "$RESTIC_REPOSITORY/config" ]]; then
  log "Lege neues restic-Repository an: $RESTIC_REPOSITORY"
  restic init
fi

# --- 3. Zwischenablage vorbereiten -----------------------------------
STEP="Zwischenablage vorbereiten"
rm -rf "$STAGING"
mkdir -p "$STAGING"
chmod 700 "$STAGING"

# --- 4. Nextcloud-Datenbank ------------------------------------------
STEP="Nextcloud-Datenbank sichern"
NEXTCLOUD_DB_PASSWORD=$(grep -E '^NEXTCLOUD_DB_PASSWORD=' "$DOCKER_DIR/.env" | head -1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//' -e "s/^'//" -e "s/'$//")
docker exec -e MYSQL_PWD="$NEXTCLOUD_DB_PASSWORD" "$NC_DB_CONTAINER" \
  mariadb-dump --single-transaction --quick -u "$NC_DB_USER" "$NC_DB_NAME" \
  > "$STAGING/nextcloud_db.sql"
tail -1 "$STAGING/nextcloud_db.sql" | grep -q "Dump completed"
log "Datenbank-Dump: $(du -h "$STAGING/nextcloud_db.sql" | cut -f1)"

# --- 5. Nextcloud-Config und eigene Apps -----------------------------
STEP="Nextcloud-Config sichern"
mkdir -p "$STAGING/nextcloud-html"
for d in config custom_apps themes; do
  [[ -d "$DOCKER_DIR/nextcloud/html/$d" ]] && rsync -a "$DOCKER_DIR/nextcloud/html/$d" "$STAGING/nextcloud-html/"
done

# --- 6. Vaultwarden (konsistente SQLite-Kopie) -----------------------
STEP="Vaultwarden sichern"
VW="$VW_DIR"
mkdir -p "$STAGING/vaultwarden"
sqlite3 "$VW/db.sqlite3" ".backup '$STAGING/vaultwarden/db.sqlite3'"
sqlite3 "$STAGING/vaultwarden/db.sqlite3" "PRAGMA integrity_check;" | grep -qx ok
rsync -a --exclude 'db.sqlite3*' --exclude 'icon_cache' --exclude 'tmp' "$VW/" "$STAGING/vaultwarden/"

# --- 6b. Weitere SQLite-Datenbanken (SQLITE_DBS) ---------------------
# Eine SQLite-Datei im WAL-Modus ist im laufenden Betrieb nicht konsistent kopierbar,
# deshalb wie bei Vaultwarden über .backup. Die Originale schließt Schritt 7 aus.
DB_EXCLUDES=()
for db in "${SQLITE_DBS[@]}"; do
  if [[ ! -f "$db" ]]; then
    log "Hinweis: $db gibt es nicht (Dienst noch nie gelaufen?), übersprungen"
    continue
  fi
  if [[ "$db" == "$DOCKER_DIR"/* ]]; then rel="${db#"$DOCKER_DIR"/}"; else rel="extern/${db#/}"; fi
  target="$STAGING/sqlite/$rel"
  STEP="SQLite sichern: $rel"
  mkdir -p "$(dirname "$target")"
  sqlite3 "$db" ".backup '$target'"
  # Läuft der Dienst gerade nicht, legt sqlite3 als root -wal/-shm an. Bleiben sie liegen,
  # kann der Dienst sie mit seinem eigenen Benutzer nicht mehr öffnen.
  for f in "$db-wal" "$db-shm"; do
    if [[ -e "$f" ]]; then chown --reference="$db" "$f"; fi
  done
  STEP="SQLite prüfen: $rel"
  sqlite3 "$target" "PRAGMA integrity_check;" | grep -qx ok
  log "SQLite $rel: $(du -h "$target" | cut -f1)"
  DB_EXCLUDES+=(--exclude "$db" --exclude "$db-wal" --exclude "$db-shm")
done
for p in "${EXTRA_EXCLUDES[@]}"; do
  DB_EXCLUDES+=(--exclude "$p")
done

# --- 7. restic-Backup ------------------------------------------------
STEP="restic-Backup"
PATHS=("$STAGING" "$DOCKER_DIR")
[[ "$INCLUDE_NEXTCLOUD_DATA" == 1 ]] && PATHS+=("$NC_DATA_DIR")
log "Sichere: ${PATHS[*]}"
rc=0
SUMMARY=$(restic backup --host "$RESTIC_HOST" --tag homeserver --json \
  --exclude "$DOCKER_DIR/nextcloud/db" \
  --exclude "$DOCKER_DIR/nextcloud/html" \
  --exclude "$DOCKER_DIR/nextcloud/redis" \
  --exclude "$VW_DIR" \
  "${DB_EXCLUDES[@]}" \
  "${PATHS[@]}" | jq -c 'select(.message_type=="summary")') || rc=$?
if (( rc == 3 )); then
  WARNING="Einige Dateien konnten nicht gelesen werden (Snapshot wurde trotzdem erstellt)"
  log "WARNUNG: $WARNING"
elif (( rc != 0 )); then
  false   # löst on_error aus
fi
SNAPSHOT=$(jq -r '.snapshot_id // empty' <<<"$SUMMARY")
DATA_ADDED=$(jq -r '.data_added // 0' <<<"$SUMMARY")
log "Snapshot ${SNAPSHOT:0:8} erstellt, neu hinzugekommen: $(numfmt --to=iec "$DATA_ADDED")"

# --- 8. Alte Snapshots aufräumen -------------------------------------
STEP="Alte Snapshots aufräumen"
restic forget --host "$RESTIC_HOST" --tag homeserver "${KEEP_ARGS[@]}" --prune

STEP="Snapshot-Liste schreiben"
mkdir -p "$STATUS_DIR"
restic snapshots --host "$RESTIC_HOST" --tag homeserver --json > "$STATUS_DIR/snapshots.json.tmp"
mv "$STATUS_DIR/snapshots.json.tmp" "$STATUS_DIR/snapshots.json"

# --- 9. Sonntags: Stichprobe der Daten prüfen ------------------------
if [[ "$(date +%u)" == 7 ]]; then
  STEP="Repository-Prüfung"
  restic check --read-data-subset=5%
fi

# --- 10. Größe ermitteln, Status schreiben ---------------------------
STEP="Abschluss"
REPO_SIZE=$(restic stats --mode raw-data --json | jq -r '.total_size // 0')

if [[ -n "$WARNING" ]]; then
  write_status warning "Backup mit Warnung abgeschlossen"
  notify "Backup mit Warnung" "$WARNING" default
else
  write_status ok "Backup erfolgreich"
  [[ "$NOTIFY_ON_SUCCESS" == 1 ]] && notify "Backup erfolgreich" "Snapshot ${SNAPSHOT:0:8}, neu: $(numfmt --to=iec "$DATA_ADDED")" low
fi

log "=== Backup fertig nach $(( $(date +%s) - START )) s, Repository: $(numfmt --to=iec "$REPO_SIZE") ==="
