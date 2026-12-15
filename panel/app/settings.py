"""Konfiguration aus Umgebungsvariablen und /data/config.json."""
import json
import os
from pathlib import Path

ENV = os.environ.get

PANEL_PASSWORD = ENV("PANEL_PASSWORD", "")
PANEL_SECRET = ENV("PANEL_SECRET", "")
INSECURE_COOKIES = ENV("PANEL_INSECURE_COOKIES", "0") == "1"

DATA_DIR = Path(ENV("DATA_DIR", "/data"))
STATUS_DIR = Path(ENV("STATUS_DIR", "/var/lib/homeserver"))
# Compose-Ordner (Pfad auf dem Host, im Container unter demselben Pfad eingebunden). Pflicht.
COMPOSE_DIR = (ENV("COMPOSE_DIR") or "").strip().rstrip("/")
# Compose benennt Projekte standardmäßig nach dem Ordner
COMPOSE_PROJECT = ENV("COMPOSE_PROJECT") or Path(COMPOSE_DIR).name.lower()
SELF_SERVICE = ENV("SELF_SERVICE", "panel")

HOST_MODE = ENV("HOST_MODE", "ssh")            # ssh | local (nur zum Testen)
HOST_SSH_HOST = ENV("HOST_SSH_HOST", "host.docker.internal")
# Kein Standardwert: ein falscher Benutzer führt nur zu einem rätselhaften "Permission denied"
HOST_SSH_USER = (ENV("HOST_SSH_USER") or "").strip()
HOST_SSH_PORT = int(ENV("HOST_SSH_PORT", "22"))
HELPER = ENV("HELPER", "/usr/local/sbin/homeserver-helper")
# Git-Klon dieses Repos auf dem Host (Pfad auf dem Host, ~ = Home des SSH-Benutzers)
REPO_DIR = ENV("PANEL_REPO_DIR") or "~/homeserver-panel"
BACKUP_SCRIPT = ENV("BACKUP_SCRIPT", "/usr/local/sbin/homeserver-backup")

PIHOLE_URL = ENV("PIHOLE_URL", "http://pihole").rstrip("/")
PIHOLE_PASSWORD = ENV("PIHOLE_PASSWORD", "")

NTFY_URL = ENV("NTFY_URL", "")
PC_REPORT_TOKEN = ENV("PC_REPORT_TOKEN", "")
NEXTCLOUD_DB_PASSWORD = ENV("NEXTCLOUD_DB_PASSWORD", "")

# Container, deren Datenbank vor einem Update gesichert wird
PRE_UPDATE_DUMP = {"nextcloud", "nextcloud_db"}

DEFAULT_CONFIG = {
    # Kacheln im Schnellzugriff, z. B. {"name": "Nextcloud", "url": "https://cloud.example.com"}
    "links": [],
    "service_names": {
        "nextcloud": "Nextcloud",
        "nextcloud_db": "MariaDB (Nextcloud)",
        "nextcloud_redis": "Redis (Nextcloud)",
        "vaultwarden": "Vaultwarden",
        "pihole": "Pi-hole",
        "caddy": "Caddy",
        "couchdb": "CouchDB (Obsidian)",
        "panel": "Panel",
    },
    "offsite_backup": False,
    "nas_name": "NAS",
    "nas_note": "",
    "alerts": {"disk_percent": 90, "temp_c": 75, "backup_max_age_h": 36, "pc_copy_max_age_h": 72},
    "update_check_hour": 4,
}


def load_config() -> dict:
    path = DATA_DIR / "config.json"
    cfg = json.loads(json.dumps(DEFAULT_CONFIG))
    if path.exists():
        try:
            user = json.loads(path.read_text())
            cfg.update(user)
        except (OSError, ValueError):
            pass
    else:
        DATA_DIR.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(DEFAULT_CONFIG, indent=2, ensure_ascii=False))
    return cfg


class State:
    """Kleiner persistenter Zustand (Update-Prüfung, Listenverlauf)."""

    def __init__(self) -> None:
        self.path = DATA_DIR / "state.json"
        self.data: dict = {}
        if self.path.exists():
            try:
                self.data = json.loads(self.path.read_text())
            except (OSError, ValueError):
                self.data = {}

    def get(self, key, default=None):
        return self.data.get(key, default)

    def set(self, key, value) -> None:
        self.data[key] = value
        tmp = self.path.with_suffix(".tmp")
        DATA_DIR.mkdir(parents=True, exist_ok=True)
        tmp.write_text(json.dumps(self.data, indent=1, ensure_ascii=False))
        tmp.replace(self.path)


state = State()
