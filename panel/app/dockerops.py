"""Docker und Docker Compose über die Docker-CLI im Container."""
import asyncio
import json
import time
from datetime import datetime
from pathlib import Path

from . import settings
from .settings import state
from .util import Job, run_cmd, stream_cmd


def config_error() -> str | None:
    if not settings.COMPOSE_DIR:
        return ('Compose-Ordner unbekannt: im panel-Block der docker-compose.yml fehlt COMPOSE_DIR '
                '(z. B. COMPOSE_DIR: "${HOMESERVER_DIR}" mit HOMESERVER_DIR=/home/BENUTZER/docker in der .env). '
                "Danach das Panel neu erstellen: docker compose up -d panel")
    if not Path(settings.COMPOSE_DIR).is_dir():
        return f"Compose-Ordner {settings.COMPOSE_DIR} ist im Panel-Container nicht eingebunden (volumes im panel-Block prüfen)"
    return None


def _check() -> None:
    if (msg := config_error()):
        raise RuntimeError(msg)


def compose_args(*extra: str) -> list[str]:
    _check()
    return ["docker", "compose", "--project-directory", settings.COMPOSE_DIR, "-p", settings.COMPOSE_PROJECT, *extra]


# Dienste mit diesem Label (z. B. `labels: {homeserver.on-demand: "true"}` in der docker-compose.yml) laufen nur
# bei Bedarf: Das Panel zeigt einen An/Aus-Knopf, und ausgeschaltet lösen sie keinen Alarm aus.
ON_DEMAND_LABEL = "homeserver.on-demand"


def is_off(c: dict) -> bool:
    """Bei-Bedarf-Dienst, der absichtlich aus ist (nicht abgestürzt: dann wäre er „restarting“)."""
    return c.get("on_demand", False) and c.get("state") in ("exited", "created")


_stats_cache: tuple[float, dict] = (0.0, {})
_config_cache: tuple[float, dict] = (0.0, {})


def invalidate_config() -> None:
    global _config_cache
    _config_cache = (0.0, {})


async def compose_config() -> dict:
    global _config_cache
    if time.time() - _config_cache[0] < 300 and _config_cache[1]:
        return _config_cache[1]
    rc, out, err = await run_cmd(compose_args("config", "--format", "json"), timeout=60)
    if rc != 0:
        raise RuntimeError(f"docker compose config: {err.strip()[:300]}")
    data = json.loads(out)
    _config_cache = (time.time(), data)
    return data


async def containers() -> list[dict]:
    """Alle Container des Compose-Projekts mit Zustand."""
    _check()
    rc, out, err = await run_cmd(
        ["docker", "ps", "-aq", "--filter", f"label=com.docker.compose.project={settings.COMPOSE_PROJECT}"]
    )
    if rc != 0:
        raise RuntimeError(f"docker ps: {err.strip()[:300]}")
    ids = out.split()
    if not ids:
        return []
    rc, out, err = await run_cmd(["docker", "inspect", *ids])
    if rc != 0:
        raise RuntimeError(f"docker inspect: {err.strip()[:300]}")
    result = []
    for c in json.loads(out):
        labels = (c.get("Config") or {}).get("Labels") or {}
        st = c.get("State") or {}
        health = (st.get("Health") or {}).get("Status")
        result.append({
            "id": c.get("Id", "")[:12],
            "name": c.get("Name", "").lstrip("/"),
            "service": labels.get("com.docker.compose.service", ""),
            "image": (c.get("Config") or {}).get("Image", ""),
            "image_id": c.get("Image", ""),
            "state": st.get("Status", "unknown"),
            "health": health,
            "started_at": st.get("StartedAt"),
            "restart_count": c.get("RestartCount", 0),
            "on_demand": labels.get(ON_DEMAND_LABEL, "").strip().lower() in ("true", "1", "yes"),
        })
    result.sort(key=lambda x: x["service"])
    return result


async def stats() -> dict:
    global _stats_cache
    if time.time() - _stats_cache[0] < 20:
        return _stats_cache[1]
    rc, out, _ = await run_cmd(["docker", "stats", "--no-stream", "--format", "{{json .}}"], timeout=30)
    data = {}
    if rc == 0:
        for line in out.splitlines():
            try:
                s = json.loads(line)
            except ValueError:
                continue
            data[s.get("Name", "")] = {"cpu": s.get("CPUPerc", ""), "mem": (s.get("MemUsage", "") or "").split(" / ")[0]}
    _stats_cache = (time.time(), data)
    return data


async def logs(name: str, tail: int = 100) -> str:
    proc = await asyncio.create_subprocess_exec(
        "docker", "logs", "--tail", str(tail), "--timestamps", name,
        stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.STDOUT,
    )
    out, _ = await asyncio.wait_for(proc.communicate(), 30)
    return out.decode(errors="replace")


async def restart(name: str) -> tuple[int, str]:
    rc, out, err = await run_cmd(["docker", "restart", name], timeout=120)
    return rc, (err or out).strip()


async def power(name: str, on: bool) -> tuple[int, str]:
    """Bei-Bedarf-Dienst ein- oder ausschalten. `docker stop` merkt sich Docker, mit restart: unless-stopped
    bleibt der Dienst also auch nach einem Neustart des Pi aus."""
    cont = next((c for c in await containers() if c["name"] == name), None)
    if cont is None:
        return 1, f"Container {name} nicht gefunden"
    if not cont["on_demand"]:
        return 1, f"{name} ist kein Bei-Bedarf-Dienst (Label {ON_DEMAND_LABEL} fehlt)"
    args = ["docker", "start", name] if on else ["docker", "stop", "-t", "30", name]
    rc, out, err = await run_cmd(args, timeout=120)
    return rc, (err or out).strip()


async def updatable_services() -> dict[str, str]:
    """Dienste mit Image aus einer Registry (keine eigenen Builds, nicht das Panel selbst)."""
    cfg = await compose_config()
    result = {}
    for svc, spec in (cfg.get("services") or {}).items():
        if svc == settings.SELF_SERVICE or spec.get("build") or not spec.get("image"):
            continue
        result[svc] = spec["image"]
    return result


async def _image_id(ref: str) -> str:
    rc, out, _ = await run_cmd(["docker", "image", "inspect", ref, "--format", "{{.Id}}"])
    return out.strip() if rc == 0 else ""


async def refresh_update_flags() -> dict:
    """Vergleicht laufende Container mit den lokal vorhandenen (frisch geladenen) Images."""
    svcs = await updatable_services()
    current = {c["service"]: c for c in await containers()}
    updates = state.get("updates", {})
    for svc, ref in svcs.items():
        cont = current.get(svc)
        latest = await _image_id(ref)
        available = bool(cont and latest and cont["image_id"] != latest)
        updates[svc] = {**updates.get(svc, {}), "image": ref, "available": available}
    for svc in list(updates):
        if svc not in svcs:
            updates.pop(svc)
    state.set("updates", updates)
    return updates


async def check_updates(job: Job) -> str:
    svcs = await updatable_services()
    job.log(f"Prüfe {len(svcs)} Dienste: {', '.join(svcs)}")
    for svc in svcs:
        rc = await stream_cmd(job, compose_args("pull", "--quiet", svc), timeout=1800)
        if rc != 0:
            job.log(f"Warnung: Laden für {svc} fehlgeschlagen (Exit-Code {rc})")
    updates = await refresh_update_flags()
    state.set("updates_checked", time.time())
    avail = [s for s, u in updates.items() if u.get("available")]
    msg = f"{len(avail)} Update(s) verfügbar: {', '.join(avail)}" if avail else "Alles aktuell"
    job.log(msg)
    return msg


async def pre_update_dump(job: Job) -> None:
    """Sichert die Nextcloud-Datenbank vor einem Update in /data/pre-update/."""
    if not settings.NEXTCLOUD_DB_PASSWORD:
        job.log("Hinweis: NEXTCLOUD_DB_PASSWORD fehlt, Sicherung vor dem Update übersprungen")
        return
    target_dir = settings.DATA_DIR / "pre-update"
    target_dir.mkdir(parents=True, exist_ok=True)
    target = target_dir / f"nextcloud_db_{datetime.now():%Y-%m-%d_%H%M}.sql"
    job.log(f"Sichere Nextcloud-Datenbank nach {target.name} …")
    with open(target, "wb") as fh:
        proc = await asyncio.create_subprocess_exec(
            "docker", "exec", "-e", f"MYSQL_PWD={settings.NEXTCLOUD_DB_PASSWORD}", "nextcloud_db",
            "mariadb-dump", "--single-transaction", "--quick", "-u", "nextcloud", "nextcloud",
            stdout=fh, stderr=asyncio.subprocess.PIPE,
        )
        _, err = await asyncio.wait_for(proc.communicate(), 600)
    content_tail = target.read_bytes()[-200:].decode(errors="replace")
    if proc.returncode != 0 or "Dump completed" not in content_tail:
        raise RuntimeError(f"Datenbank-Sicherung fehlgeschlagen, Update abgebrochen: {err.decode(errors='replace')[:300]}")
    job.log(f"Sicherung ok ({target.stat().st_size / 1e6:.1f} MB)")
    dumps = sorted(target_dir.glob("nextcloud_db_*.sql"))
    for old in dumps[:-3]:
        old.unlink(missing_ok=True)


async def apply_update(job: Job, svc: str, dumped: set | None = None) -> None:
    svcs = await updatable_services()
    if svc not in svcs:
        raise RuntimeError(f"{svc} kann hier nicht aktualisiert werden")
    if svc in settings.PRE_UPDATE_DUMP and (dumped is None or "nextcloud" not in dumped):
        await pre_update_dump(job)
        if dumped is not None:
            dumped.add("nextcloud")
    rc = await stream_cmd(job, compose_args("pull", "--quiet", svc), timeout=1800)
    if rc != 0:
        raise RuntimeError(f"Image für {svc} konnte nicht geladen werden")
    rc = await stream_cmd(job, compose_args("up", "-d", "--no-deps", svc), timeout=600)
    if rc != 0:
        raise RuntimeError(f"{svc} konnte nicht neu gestartet werden")
    job.log(f"{svc} aktualisiert")


async def apply_all(job: Job) -> str:
    updates = await refresh_update_flags()
    todo = [s for s, u in updates.items() if u.get("available")]
    if not todo:
        return "Keine Updates verfügbar"
    # Datenbank vor der Anwendung aktualisieren
    todo.sort(key=lambda s: (0 if s.endswith("_db") else 1, s))
    dumped: set = set()
    for svc in todo:
        job.log(f"--- {svc} ---")
        await apply_update(job, svc, dumped)
    await refresh_update_flags()
    return f"Aktualisiert: {', '.join(todo)}"


async def prune_images(job: Job) -> None:
    await stream_cmd(job, ["docker", "image", "prune", "-f"], timeout=600)
