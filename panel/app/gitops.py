"""Git-Stand des Panel-Repos auf dem Host, Pull und Neubau des Panels.

Git und das Kopieren laufen per SSH als normaler Benutzer (dem gehört der Klon).
Gebaut wird im Panel-Container über den Docker-Socket. Das Ersetzen des eigenen
Containers übernimmt ein kurzlebiger Hilfscontainer, weil ein Prozess im Panel
beim Stoppen des Panels mit beendet würde.
"""
import shlex
import time
from pathlib import Path

from . import dockerops, settings
from .hostops import host
from .util import Job, run_cmd, stream_cmd

VERSION_FILE = Path(__file__).resolve().parent / "VERSION"
FMT = "--format=%h%x1f%s%x1f%ct%x1f%an"
REDEPLOY_NAME = f"{settings.COMPOSE_PROJECT}-{settings.SELF_SERVICE}-redeploy"

_cache: dict = {"t": 0.0, "data": None}
_fetch: dict = {"t": 0.0, "error": None}


def running_version() -> str | None:
    """Commit, aus dem das laufende Panel gebaut wurde (schreibt „Übernehmen“ in die Kopie)."""
    try:
        return VERSION_FILE.read_text().strip() or None
    except OSError:
        return None


def repo_sh() -> str:
    """Repo-Pfad für die Shell auf dem Host (~ wird dort aufgelöst)."""
    p = settings.REPO_DIR
    if p == "~":
        return '"$HOME"'
    if p.startswith("~/"):
        return '"$HOME"/' + shlex.quote(p[2:])
    return shlex.quote(p)


def install_hint(src: str, dest: str) -> str:
    repo = settings.REPO_DIR.rstrip("/")
    return f"sudo install -o root -g root -m 0755 {repo}/{src} {dest}"


def _commits(text: str) -> list[dict]:
    out = []
    for line in text.splitlines():
        p = line.split("\x1f")
        if len(p) >= 4:
            out.append({"hash": p[0], "subject": p[1], "time": int(p[2] or 0), "author": p[3]})
    return out


def _sections(text: str) -> dict[str, str]:
    result: dict[str, list[str]] = {}
    current = None
    for line in text.splitlines():
        if line.startswith("@@") and line[2:].isalpha():
            current = line[2:]
            result[current] = []
        elif current:
            result[current].append(line)
    return {k: "\n".join(v).strip() for k, v in result.items()}


async def status(fetch: bool = False) -> dict:
    now = time.time()
    if not fetch and _cache["data"] and now - _cache["t"] < 30:
        return _cache["data"]
    R, C = repo_sh(), shlex.quote(settings.COMPOSE_DIR)
    base = {"repo": settings.REPO_DIR, "running": running_version()}
    if (msg := dockerops.config_error()):
        return {**base, "error": msg}

    rc, out, err = await host.run(f"test -d {R}/.git && echo ok", timeout=20)
    if out.strip() != "ok":
        msg = host.last_error if rc == 255 else f"Kein Git-Repo unter {settings.REPO_DIR} (PANEL_REPO_DIR in der .env setzen)"
        return {**base, "error": msg}

    # Höchstens alle 10 Minuten beim Server nachfragen, außer bei „Prüfen“
    if fetch or now - _fetch["t"] > 600:
        rc, out, err = await host.run(f"git -C {R} fetch --quiet --prune", timeout=60)
        _fetch.update(t=now, error=None if rc == 0 else (err or out or f"Exit-Code {rc}").strip()[:300])

    H, B = shlex.quote(settings.HELPER), shlex.quote(settings.BACKUP_SCRIPT)
    script = f"""cd {R} || exit 3
echo @@branch; git rev-parse --abbrev-ref HEAD
echo @@upstream; git rev-parse --abbrev-ref --symbolic-full-name '@{{u}}' 2>/dev/null
echo @@full; git rev-parse HEAD
echo @@head; git log -1 {FMT}
echo @@counts; git rev-list --left-right --count 'HEAD...@{{u}}' 2>/dev/null
echo @@incoming; git log {FMT} -n 30 'HEAD..@{{u}}' 2>/dev/null
echo @@outgoing; git log {FMT} -n 10 '@{{u}}..HEAD' 2>/dev/null
echo @@dirty; git status --porcelain | head -30
echo @@deployed
if [ "$(realpath panel)" = "$(realpath {C}/panel 2>/dev/null)" ]; then echo SAME
elif [ ! -d {C}/panel ]; then echo MISSING
else diff -rq -x data -x __pycache__ -x VERSION panel {C}/panel 2>&1 | grep -v '^Only in {C}' | head -20; fi
echo @@helper; if [ -e {H} ]; then cmp -s host/homeserver-helper {H}; echo $?; else echo 2; fi
echo @@backup; if [ -e {B} ]; then cmp -s backup/backup.sh {B}; echo $?; else echo 2; fi
"""
    rc, out, err = await host.run(script, timeout=30)
    if rc != 0:
        return {**base, "error": (err or out or f"Exit-Code {rc}").strip()[:300]}
    s = _sections(out)
    ahead = behind = 0
    if s.get("counts"):
        try:
            ahead, behind = (int(x) for x in s["counts"].split())
        except ValueError:
            pass
    head = _commits(s.get("head", ""))
    deployed = s.get("deployed", "")
    full = s.get("full", "")
    running = base["running"]
    host_files = []
    if s.get("helper") == "1":
        host_files.append({"name": "Host-Helper", "command": install_hint("host/homeserver-helper", settings.HELPER)})
    if s.get("backup") == "1":
        host_files.append({"name": "Backup-Skript", "command": install_hint("backup/backup.sh", settings.BACKUP_SCRIPT)})
    data = {
        **base,
        "error": None,
        "fetch_error": _fetch["error"],
        "fetched": _fetch["t"] or None,
        "branch": s.get("branch", ""),
        "upstream": s.get("upstream") or None,
        "head": head[0] if head else None,
        "head_full": full,
        "ahead": ahead,
        "behind": behind,
        "incoming": _commits(s.get("incoming", "")),
        "outgoing": _commits(s.get("outgoing", "")),
        "dirty": [l for l in s.get("dirty", "").splitlines() if l.strip()],
        "same_dir": deployed == "SAME",
        "copy_missing": deployed == "MISSING",
        "copy_diff": [] if deployed in ("SAME", "MISSING") else [l for l in deployed.splitlines() if l.strip()],
        "running_current": bool(running and full and running == full),
        "host_files": host_files,
    }
    # Neu bauen lohnt sich, wenn die Kopie abweicht oder das laufende Panel älter ist als das Repo
    data["needs_deploy"] = bool(data["copy_diff"] or data["copy_missing"] or (running and full and running != full))
    _cache.update(t=now, data=data)
    return data


def invalidate() -> None:
    _cache["data"] = None


async def pull(job: Job) -> str:
    try:
        rc = await host.stream(job, f"git -C {repo_sh()} pull --ff-only", timeout=300)
    finally:
        invalidate()
    if rc != 0:
        raise RuntimeError("git pull fehlgeschlagen, siehe Protokoll (z. B. lokale Änderungen auf dem Pi)")
    st = await status()
    head = st.get("head") or {}
    msg = f"Repo auf {head.get('hash', '?')} aktualisiert"
    if st.get("needs_deploy"):
        job.log("Das Panel läuft noch mit dem alten Stand: „Übernehmen und Panel neu bauen“ wendet ihn an.")
    for f in st.get("host_files") or []:
        job.log(f"{f['name']} auf dem Pi ist veraltet, einmal im Terminal ausführen: {f['command']}")
    return msg


async def deploy(job: Job) -> str:
    """Repo-Stand in den Compose-Ordner kopieren, Panel-Image bauen und Panel ersetzen."""
    R, C = repo_sh(), shlex.quote(settings.COMPOSE_DIR)
    svc = settings.SELF_SERVICE
    if (msg := dockerops.config_error()):
        raise RuntimeError(msg)  # nie mit leerem Pfad kopieren
    st = await status()
    if st.get("error"):
        raise RuntimeError(st["error"])
    if st.get("same_dir"):
        job.log("Der Compose-Ordner nutzt den Klon direkt, Kopieren entfällt.")
    else:
        job.log(f"Kopiere {settings.REPO_DIR}/panel nach {settings.COMPOSE_DIR}/panel (panel/data bleibt unberührt) …")
        rc = await host.stream(job, (
            f"mkdir -p {C}/panel && if command -v rsync >/dev/null; then "
            f"rsync -a --exclude /data/ --exclude __pycache__/ --exclude /app/VERSION {R}/panel/ {C}/panel/; "
            f"else cp -r {R}/panel/. {C}/panel/; fi"
        ), timeout=120)
        if rc != 0:
            raise RuntimeError("Kopieren fehlgeschlagen")
    rc = await host.stream(job, f"git -C {R} rev-parse HEAD > {C}/panel/app/VERSION", timeout=30)
    if rc != 0:
        raise RuntimeError("Versionsdatei konnte nicht geschrieben werden")
    invalidate()

    job.log("Baue das Panel-Image (dauert auf dem Pi ein paar Minuten) …")
    rc = await stream_cmd(job, dockerops.compose_args("build", svc), timeout=1800)
    if rc != 0:
        raise RuntimeError("Bauen fehlgeschlagen, das Panel läuft unverändert weiter")

    me = next((c for c in await dockerops.containers() if c["service"] == svc), None)
    if not me or not me["image"]:
        raise RuntimeError("Eigenes Image nicht gefunden, bitte von Hand neu starten: docker compose up -d panel")
    # Das frisch gebaute Image enthält die Docker-CLI: damit ersetzt ein eigener kurzer Container das Panel
    up = shlex.join(dockerops.compose_args("up", "-d", "--no-deps", "--no-build", svc))
    await run_cmd(["docker", "rm", "-f", REDEPLOY_NAME])
    rc, out, err = await run_cmd([
        "docker", "run", "-d", "--rm", "--name", REDEPLOY_NAME,
        "-v", "/var/run/docker.sock:/var/run/docker.sock",
        "-v", f"{settings.COMPOSE_DIR}:{settings.COMPOSE_DIR}",
        "--entrypoint", "sh", me["image"], "-c", f"sleep 3; {up}",
    ], timeout=60)
    if rc != 0:
        raise RuntimeError(f"Neustart konnte nicht angestoßen werden: {(err or out).strip()[:300]}")
    job.log("Neues Image gebaut. Das Panel startet in wenigen Sekunden neu.")
    if st.get("host_files"):
        for f in st["host_files"]:
            job.log(f"{f['name']} auf dem Pi ist veraltet, einmal im Terminal ausführen: {f['command']}")
    return "Panel wird neu gestartet …"
