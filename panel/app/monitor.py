"""Sammelt den Gesamtzustand, erkennt Probleme und meldet sie per ntfy."""
import asyncio
import json
import os
import time
from datetime import datetime
from typing import Optional

import httpx

from . import dockerops, settings
from .hostops import host
from .pihole import pihole
from .settings import state
from .util import JobBusy, jobs

_prev_cpu: Optional[tuple[int, int]] = None


def cpu_percent() -> Optional[float]:
    global _prev_cpu
    try:
        with open("/proc/stat") as fh:
            parts = [int(x) for x in fh.readline().split()[1:]]
    except OSError:
        return None
    idle = parts[3] + (parts[4] if len(parts) > 4 else 0)
    total = sum(parts)
    prev, _prev_cpu = _prev_cpu, (idle, total)
    if prev is None:
        return None
    d_total = total - prev[1]
    if d_total <= 0:
        return None
    return round(100 * (1 - (idle - prev[0]) / d_total), 1)


def mem() -> dict:
    info = {}
    try:
        with open("/proc/meminfo") as fh:
            for line in fh:
                k, v = line.split(":", 1)
                info[k] = int(v.split()[0]) * 1024
    except OSError:
        return {}
    return {"total": info.get("MemTotal", 0), "used": info.get("MemTotal", 0) - info.get("MemAvailable", 0)}


def disk() -> dict:
    try:
        st = os.statvfs(settings.COMPOSE_DIR or "/")
    except OSError:
        return {}
    total = st.f_blocks * st.f_frsize
    free = st.f_bavail * st.f_frsize
    return {"total": total, "used": total - free}


def read_backup() -> dict:
    status, history, snapshots = None, [], []
    try:
        status = json.loads((settings.STATUS_DIR / "backup-status.json").read_text())
    except (OSError, ValueError):
        pass
    try:
        for line in (settings.STATUS_DIR / "history.jsonl").read_text().splitlines():
            try:
                history.append(json.loads(line))
            except ValueError:
                continue
    except OSError:
        pass
    try:
        snapshots = json.loads((settings.STATUS_DIR / "snapshots.json").read_text())
    except (OSError, ValueError):
        pass
    return {"status": status, "history": history, "snapshots": snapshots}


def parse_ts(value) -> Optional[float]:
    if not value:
        return None
    try:
        return datetime.fromisoformat(str(value).replace("Z", "+00:00")).timestamp()
    except ValueError:
        return None


class Monitor:
    def __init__(self) -> None:
        self.snapshot: dict = {}
        self.updated = 0.0
        self._lock = asyncio.Lock()
        self._alert_keys: dict[str, dict] = {}

    async def get(self, max_age: float = 15) -> dict:
        if time.time() - self.updated > max_age:
            async with self._lock:
                if time.time() - self.updated > max_age:
                    await self.refresh()
        return self.snapshot

    async def force_refresh(self) -> dict:
        """Sofort neu einlesen; wartet eine gerade laufende Aktualisierung ab, damit sie nichts Veraltetes hinterlässt."""
        async with self._lock:
            await self.refresh()
        return self.snapshot

    async def _safe(self, coro, default=None):
        try:
            return await coro, None
        except Exception as exc:  # noqa: BLE001
            return default, str(exc)

    async def refresh(self) -> None:
        cfg = settings.load_config()
        (conts, conts_err), (hst, host_err), (ph, ph_err), (ts, ts_err) = await asyncio.gather(
            self._safe(dockerops.containers(), []),
            self._safe(host.helper_json("status", ttl=10), {}),
            self._safe(pihole.summary(), None),
            self._safe(host.helper_json("tailscale", ttl=60), None),
        )
        apt, _ = await self._safe(host.helper_json("apt-status", ttl=600), None)
        backup = read_backup()
        updates = state.get("updates", {})

        services_running = sum(1 for c in conts if c["state"] == "running")
        services_off = sum(1 for c in conts if dockerops.is_off(c))
        couch = next((c for c in conts if c["service"] == "couchdb"), None)

        tailscale = None
        if ts:
            peers = list((ts.get("Peer") or {}).values())
            tailscale = {
                "online": ts.get("BackendState") == "Running",
                "devices": [
                    {"name": p.get("HostName"), "ip": (p.get("TailscaleIPs") or [""])[0], "online": p.get("Online", False), "os": p.get("OS")}
                    for p in peers
                ],
                "self": {"name": (ts.get("Self") or {}).get("HostName"), "ip": ((ts.get("Self") or {}).get("TailscaleIPs") or [""])[0]},
            }

        alerts = []
        a = cfg.get("alerts", {})
        for c in conts:
            if dockerops.is_off(c):
                continue
            if c["state"] != "running":
                alerts.append({"key": f"down:{c['service']}", "level": "error", "title": f"{self.svc_name(cfg, c['service'])} läuft nicht", "detail": f"Zustand: {c['state']}", "view": "dienste"})
            elif c["health"] == "unhealthy":
                alerts.append({"key": f"unhealthy:{c['service']}", "level": "warn", "title": f"{self.svc_name(cfg, c['service'])} meldet Probleme", "detail": "Healthcheck schlägt fehl", "view": "dienste"})
        if conts_err:
            alerts.append({"key": "docker", "level": "error", "title": "Docker nicht erreichbar", "detail": conts_err, "view": "dienste"})

        bst = backup["status"]
        if bst is None:
            alerts.append({"key": "backup:none", "level": "warn", "title": "Noch kein Backup-Status", "detail": "Das neue Backup ist noch nicht gelaufen", "view": "backups"})
        else:
            last_ok = parse_ts(bst.get("last_success"))
            if bst.get("state") == "error":
                alerts.append({"key": "backup:error", "level": "error", "title": "Letztes Backup fehlgeschlagen", "detail": f"Schritt: {bst.get('step')}", "view": "backups"})
            if last_ok is None or time.time() - last_ok > a.get("backup_max_age_h", 36) * 3600:
                alerts.append({"key": "backup:old", "level": "warn", "title": "Backup ist zu alt", "detail": "Seit über %d Stunden kein erfolgreiches Backup" % a.get("backup_max_age_h", 36), "view": "backups"})
            elif bst.get("state") == "warning":
                alerts.append({"key": "backup:warn", "level": "warn", "title": "Backup mit Warnung", "detail": bst.get("warning") or "", "view": "backups"})

        pc = state.get("pc_copy")
        if settings.PC_REPORT_TOKEN:
            max_pc = a.get("pc_copy_max_age_h", 72)
            if not pc:
                alerts.append({"key": "pccopy:none", "level": "warn", "title": "Noch keine Kopie auf dem PC", "detail": "Der PC hat sich noch nicht gemeldet", "view": "backups"})
            else:
                if pc.get("state") == "error":
                    alerts.append({"key": "pccopy:error", "level": "warn", "title": "Kopie auf den PC fehlgeschlagen", "detail": (pc.get("message") or "")[:200], "view": "backups"})
                last_pc = pc.get("last_success")
                if not last_pc or time.time() - last_pc > max_pc * 3600:
                    alerts.append({"key": "pccopy:old", "level": "warn", "title": "Kopie auf dem PC ist veraltet", "detail": f"Seit über {max_pc} Stunden keine erfolgreiche Kopie", "view": "backups"})

        if host_err:
            alerts.append({"key": "host", "level": "error", "title": "Pi nicht per SSH erreichbar", "detail": host_err[:200], "view": "system"})
        else:
            nas = hst.get("nas") or {}
            if not nas.get("mounted"):
                alerts.append({"key": "nas", "level": "error", "title": "NAS nicht eingebunden", "detail": "/mnt/nas ist nicht erreichbar", "view": "system"})
            if (hst.get("temp_c") or 0) >= a.get("temp_c", 75):
                alerts.append({"key": "temp", "level": "warn", "title": "Pi ist sehr warm", "detail": f"{hst.get('temp_c')} °C", "view": "system"})
            if hst.get("throttled") not in (None, "", "0x0"):
                alerts.append({"key": "power", "level": "warn", "title": "Stromversorgung auffällig", "detail": f"throttled={hst.get('throttled')}", "view": "system"})
        d = disk()
        if d.get("total") and d["used"] / d["total"] * 100 >= a.get("disk_percent", 90):
            alerts.append({"key": "disk", "level": "warn", "title": "SSD fast voll", "detail": f"{d['used'] / d['total'] * 100:.0f} % belegt", "view": "system"})
        n_upd = sum(1 for u in updates.values() if u.get("available"))
        if n_upd:
            names = [self.svc_name(cfg, s) for s, u in updates.items() if u.get("available")]
            alerts.append({"key": "updates", "level": "info", "title": f"{n_upd} Update(s) verfügbar", "detail": ", ".join(names), "view": "dienste"})
        if apt and apt.get("security"):
            alerts.append({"key": "apt", "level": "info", "title": f"{apt['security']} Sicherheitsupdates für den Pi", "detail": f"insgesamt {apt['upgradable']} Pakete", "view": "system"})
        if apt and apt.get("reboot_required"):
            detail = "nach Systemupdates"
            if apt.get("kernel_installed") and apt.get("kernel_installed") != apt.get("kernel_running"):
                detail = f"Kernel {apt['kernel_installed']} ist installiert, läuft aber noch {apt['kernel_running']}"
            alerts.append({"key": "reboot", "level": "info", "title": "Pi-Neustart nötig", "detail": detail, "view": "system"})
        if ph_err:
            alerts.append({"key": "pihole", "level": "warn", "title": "Pi-hole-Schnittstelle nicht erreichbar", "detail": ph_err[:200], "view": "pihole"})

        worst = "ok"
        for al in alerts:
            if al["level"] == "error":
                worst = "error"
            elif al["level"] == "warn" and worst != "error":
                worst = "warn"

        self.snapshot = {
            "time": time.time(),
            "health": worst,
            "alerts": alerts,
            "services": {"running": services_running, "total": len(conts) - services_off, "off": services_off, "updates": n_upd},
            "containers": conts,
            "host": {**(hst or {}), "cpu": cpu_percent(), "mem": mem(), "disk": disk(), "error": host_err},
            "apt": apt,
            "pihole": ph,
            "tailscale": tailscale,
            "backup": {**backup, "running": (hst or {}).get("backup", {}).get("active") in ("activating", "active")},
            "couchdb": {"exists": couch is not None, "running": bool(couch and couch["state"] == "running")},
            "links": cfg.get("links", []),
            "service_names": cfg.get("service_names", {}),
            "offsite_backup": cfg.get("offsite_backup", False),
            "pc_copy": pc,
            "pc_copy_enabled": bool(settings.PC_REPORT_TOKEN),
            "nas_name": cfg.get("nas_name", "NAS"),
            "nas_note": cfg.get("nas_note", ""),
            "host_user": settings.HOST_SSH_USER,
            "updates_checked": state.get("updates_checked"),
        }
        self.updated = time.time()

    @staticmethod
    def svc_name(cfg: dict, svc: str) -> str:
        return cfg.get("service_names", {}).get(svc, svc)

    async def notify(self, title: str, message: str, priority: str = "default") -> None:
        if not settings.NTFY_URL:
            return
        # JSON-Variante, damit Umlaute im Titel funktionieren
        server, _, topic = settings.NTFY_URL.rstrip("/").rpartition("/")
        prio = {"low": 2, "default": 3, "high": 4}.get(priority, 3)
        try:
            async with httpx.AsyncClient(timeout=10) as client:
                await client.post(server, json={"topic": topic, "title": title, "message": message or title,
                                                "priority": prio, "tags": ["house"]})
        except httpx.HTTPError:
            pass

    async def handle_alerts(self) -> None:
        current = {a["key"]: a for a in self.snapshot.get("alerts", []) if a["level"] in ("error", "warn")}
        for key, al in current.items():
            if key not in self._alert_keys:
                await self.notify(al["title"], al.get("detail") or "", "high" if al["level"] == "error" else "default")
        for key, al in self._alert_keys.items():
            if key not in current:
                await self.notify(f"Behoben: {al['title']}", "Wieder in Ordnung", "low")
        self._alert_keys = current

    async def loop(self) -> None:
        await asyncio.sleep(5)
        first = True
        while True:
            try:
                async with self._lock:
                    await self.refresh()
                if first:
                    # beim Start keine Altlasten melden
                    self._alert_keys = {a["key"]: a for a in self.snapshot.get("alerts", []) if a["level"] in ("error", "warn")}
                    first = False
                else:
                    await self.handle_alerts()
                await self.daily_tasks()
            except Exception as exc:  # noqa: BLE001
                print(f"[monitor] {exc}", flush=True)
            await asyncio.sleep(60)

    async def daily_tasks(self) -> None:
        cfg = settings.load_config()
        now = datetime.now()
        last = state.get("updates_checked") or 0
        if now.hour == cfg.get("update_check_hour", 4) and time.time() - last > 20 * 3600:
            try:
                jobs.start("Nach Updates suchen", "update-check", dockerops.check_updates)
            except JobBusy:
                pass  # läuft gerade etwas anderes; in der nächsten Minute neuer Versuch
        try:
            await pihole.lists()  # hält den Verlauf der Listengrößen aktuell
        except Exception:  # noqa: BLE001
            pass


monitor = Monitor()
