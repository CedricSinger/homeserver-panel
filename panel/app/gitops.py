"""Alles aus den Git-Repos auf den Pi bringen: Stand anzeigen, aktualisieren, Panel neu bauen.

Zwei Repos:
- Panel-Repo (Standard /opt/homeserver-panel), gehört root. Holen und das Installieren
  der Host-Dateien (Helper, Backup-Skript, systemd-Timer) erledigt der root-Helper
  mit festen Befehlen; so wird als root nur installiert, was auf GitHub steht.
  Das Panel liest den Klon nur (per SSH als normaler Benutzer), kopiert panel/ in
  den Compose-Ordner und baut sich im eigenen Container neu. Das Ersetzen des
  eigenen Containers übernimmt ein kurzlebiger Hilfscontainer, weil ein Prozess
  im Panel beim Stoppen des Panels mit beendet würde.
- Konfig-Repo: ist der Compose-Ordner selbst ein Git-Repo (eigene docker-compose.yml,
  Caddyfile usw., gern privat), holt das Panel es als normaler Benutzer mit
  git pull --ff-only und wendet die Änderungen auf die betroffenen Dienste an.
"""
import asyncio
import json
import posixpath
import shlex
import time
from pathlib import Path

from . import dockerops, settings
from .hostops import host
from .util import Job, run_cmd, stream_cmd

VERSION_FILE = Path(__file__).resolve().parent / "VERSION"
FMT = "--format=%h%x1f%s%x1f%ct%x1f%an"
REDEPLOY_NAME = f"{settings.COMPOSE_PROJECT}-{settings.SELF_SERVICE}-redeploy"
CLONE_URL = "https://github.com/CedricSinger/homeserver-panel.git"
DEFAULT_REPO = "/opt/homeserver-panel"

# Dateien, die der Helper beim Aktualisieren installiert (Quelle im Repo, Ziel, nur wenn schon eingerichtet)
HOST_FILES = [
    ("Host-Helper", "host/homeserver-helper", settings.HELPER, False),
    ("Backup-Skript", "backup/backup.sh", settings.BACKUP_SCRIPT, True),
    ("Backup-Dienst", "backup/homeserver-backup.service", "/etc/systemd/system/homeserver-backup.service", True),
    ("Backup-Timer", "backup/homeserver-backup.timer", "/etc/systemd/system/homeserver-backup.timer", True),
]

_cache: dict = {"t": 0.0, "data": None}
_fetch: dict = {"t": 0.0, "error": None}
_repo: dict = {"path": None, "t": 0.0}
_cfg_fetch: dict = {"t": 0.0, "error": None}

# Git ohne Rückfragen: fehlt der Zugang (Deploy-Key), scheitert der Befehl sofort statt zu hängen
GIT_ENV = (
    "export GIT_TERMINAL_PROMPT=0; "
    '[ -n "$(git config core.sshCommand)" ] || '
    'export GIT_SSH_COMMAND="ssh -o BatchMode=yes -o StrictHostKeyChecking=accept-new -o ConnectTimeout=20"; '
)
AUTH_HINTS = ("permission denied", "could not read username", "authentication failed",
              "repository not found", "host key verification failed", "terminal prompts disabled")


def running_version() -> str | None:
    """Commit, aus dem das laufende Panel gebaut wurde (wird beim Neubau in die Kopie geschrieben)."""
    try:
        return VERSION_FILE.read_text().strip() or None
    except OSError:
        return None


def setup_commands(repo: str = DEFAULT_REPO) -> list[str]:
    return [
        f"sudo git clone {CLONE_URL} {repo}",
        f"sudo install -o root -g root -m 0755 {repo}/host/homeserver-helper {settings.HELPER}",
    ]


async def repo_path() -> tuple[str | None, str | None]:
    """Pfad des Klons, wie ihn der Helper kennt (eine Quelle der Wahrheit: /etc/homeserver/helper.conf)."""
    if _repo["path"] and time.time() - _repo["t"] < 300:
        return _repo["path"], None
    rc, out, err = await host.helper("repo-path", timeout=20)
    if rc != 0 or not out.strip().startswith("/"):
        if rc == 255:
            return None, host.last_error or err.strip()
        return None, "OLD_HELPER"
    _repo.update(path=out.strip().splitlines()[0], t=time.time())
    return _repo["path"], None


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
        if line.startswith("@@") and line[2:].isalnum():
            current = line[2:]
            result[current] = []
        elif current:
            result[current].append(line)
    return {k: "\n".join(v).strip() for k, v in result.items()}


def _setup_error(msg: str, repo: str = DEFAULT_REPO) -> dict:
    return {"error": msg, "setup": setup_commands(repo), "repo": repo, "running": running_version()}


def _repo_name(url: str) -> str:
    """Nur der Name aus der Remote-URL (eventuelle Zugangsdaten in der URL bleiben so draußen)."""
    name = url.strip().rstrip("/").rsplit("/", 1)[-1].rsplit(":", 1)[-1]
    return name[:-4] if name.endswith(".git") else name


async def status(fetch: bool = False) -> dict:
    now = time.time()
    if not fetch and _cache["data"] and now - _cache["t"] < 30:
        return _cache["data"]
    cfg, data = await asyncio.gather(config_status(fetch), _panel_status(fetch))
    data["config"] = cfg
    data["needs_update"] = bool(data.get("needs_update") or (cfg and cfg.get("behind")))
    if not data.get("error"):
        _cache.update(t=now, data=data)
    return data


async def config_status(fetch: bool = False) -> dict | None:
    """Stand des Compose-Ordners, wenn er selbst ein Git-Repo ist; sonst None."""
    if dockerops.config_error():
        return None
    now = time.time()
    C = shlex.quote(settings.COMPOSE_DIR)
    do_fetch = fetch or now - _cfg_fetch["t"] > 600
    fetch_part = ("echo @@fetch; timeout 90 git fetch --quiet --prune 2>&1; rc=$?; echo @@fetchrc; echo $rc"
                  if do_fetch else "")
    script = f"""cd {C} || exit 3
prefix=$(git rev-parse --show-prefix 2>/dev/null) || {{ echo @@none; exit 0; }}
[ -z "$prefix" ] || {{ echo @@none; exit 0; }}  # Ordner liegt nur irgendwo in einem anderen Repo
{GIT_ENV}
{fetch_part}
b=$(git rev-parse --abbrev-ref HEAD)
echo @@branch; echo "$b"
echo @@upstream; git rev-parse --abbrev-ref --symbolic-full-name '@{{u}}' 2>/dev/null
echo @@url; git remote get-url "$(git config "branch.$b.remote" || echo origin)" 2>/dev/null
echo @@head; git log -1 {FMT}
echo @@counts; git rev-list --left-right --count 'HEAD...@{{u}}' 2>/dev/null
echo @@incoming; git log {FMT} -n 30 'HEAD..@{{u}}' 2>/dev/null
echo @@dirty; git status --porcelain --untracked-files=no 2>/dev/null | cut -c4- | head -30
echo @@paneltracked; git ls-files -- panel | head -1
echo @@panelupstream; git ls-tree --name-only '@{{u}}' -- panel 2>/dev/null
"""
    rc, out, err = await host.run(script, timeout=120)
    s = _sections(out)
    if "none" in s:
        return None
    if rc != 0:
        return {"dir": settings.COMPOSE_DIR, "error": (err or out or f"Exit-Code {rc}").strip()[:300]}
    if do_fetch:
        ok = s.get("fetchrc") == "0"
        _cfg_fetch.update(t=now, error=None if ok else (s.get("fetch") or f"Exit-Code {s.get('fetchrc')}")[:400])
    ahead = behind = 0
    try:
        ahead, behind = (int(x) for x in s.get("counts", "").split())
    except ValueError:
        pass
    head = _commits(s.get("head", ""))
    ferr = _cfg_fetch["error"]
    return {
        "dir": settings.COMPOSE_DIR,
        "error": None,
        "name": _repo_name(s.get("url", "")) or Path(settings.COMPOSE_DIR).name,
        "branch": s.get("branch", ""),
        "upstream": s.get("upstream") or None,
        "head": head[0] if head else None,
        "ahead": ahead,
        "behind": behind,
        "incoming": _commits(s.get("incoming", "")),
        "dirty": [l.strip() for l in s.get("dirty", "").splitlines() if l.strip()],
        "panel_tracked": bool(s.get("paneltracked")),
        "panel_upstream": bool(s.get("panelupstream")),
        "fetch_error": ferr,
        "fetch_auth": bool(ferr and any(h in ferr.lower() for h in AUTH_HINTS)),
        "fetched": _cfg_fetch["t"] or None,
    }


async def _panel_status(fetch: bool = False) -> dict:
    now = time.time()
    if (msg := dockerops.config_error()):
        return {"error": msg, "repo": None, "running": running_version()}
    repo, err = await repo_path()
    if err == "OLD_HELPER":
        return _setup_error("Der Host-Helper auf dem Pi ist zu alt für Updates per Knopf. Einmal von Hand einrichten:")
    if err:
        return {"error": err, "repo": None, "running": running_version()}

    # Höchstens alle 10 Minuten bei GitHub nachfragen, außer bei „Prüfen“
    if fetch or now - _fetch["t"] > 600:
        rc, out, ferr = await host.helper("repo-fetch", timeout=90)
        if rc == 3:
            return _setup_error(f"Noch kein Klon unter {repo}. Einmal von Hand einrichten:", repo)
        _fetch.update(t=now, error=None if rc == 0 else (ferr or out or f"Exit-Code {rc}").strip()[:300])

    R, C = shlex.quote(repo), shlex.quote(settings.COMPOSE_DIR)
    G = "git -c safe.directory='*'"  # der Klon gehört root, lesen darf jeder
    checks = "\n".join(
        f"echo @@file{i}; if [ -e {shlex.quote(dest)} ]; then cmp -s {shlex.quote(src)} {shlex.quote(dest)}; echo $?; else echo 2; fi"
        for i, (_, src, dest, _) in enumerate(HOST_FILES)
    )
    script = f"""cd {R} || exit 3
echo @@branch; {G} rev-parse --abbrev-ref HEAD
echo @@upstream; {G} rev-parse --abbrev-ref --symbolic-full-name '@{{u}}' 2>/dev/null
echo @@full; {G} rev-parse HEAD
echo @@head; {G} log -1 {FMT}
echo @@counts; {G} rev-list --left-right --count 'HEAD...@{{u}}' 2>/dev/null
echo @@incoming; {G} log {FMT} -n 30 'HEAD..@{{u}}' 2>/dev/null
echo @@deployed
if [ ! -d {C}/panel ]; then echo MISSING
else diff -rq -x data -x __pycache__ -x VERSION panel {C}/panel 2>&1 | grep -v '^Only in {C}' | head -20; fi
{checks}
"""
    rc, out, err = await host.run(script, timeout=30)
    if rc != 0:
        return {"error": (err or out or f"Exit-Code {rc}").strip()[:300], "repo": repo, "running": running_version()}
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
    running = running_version()
    host_files = []
    for i, (name, src, dest, only_existing) in enumerate(HOST_FILES):
        code = s.get(f"file{i}")
        if code == "1" or (code == "2" and not only_existing):
            host_files.append({"name": name, "path": dest})
    data = {
        "error": None,
        "repo": repo,
        "running": running,
        "fetch_error": _fetch["error"],
        "fetched": _fetch["t"] or None,
        "branch": s.get("branch", ""),
        "upstream": s.get("upstream") or None,
        "head": head[0] if head else None,
        "head_full": full,
        "ahead": ahead,
        "behind": behind,
        "incoming": _commits(s.get("incoming", "")),
        "copy_missing": deployed == "MISSING",
        "copy_diff": [] if deployed == "MISSING" else [l for l in deployed.splitlines() if l.strip()],
        "running_current": bool(running and full and running == full),
        "host_files": host_files,
    }
    # Neu bauen lohnt sich, wenn die Kopie abweicht oder das laufende Panel nicht aus diesem Stand gebaut ist
    data["needs_deploy"] = bool(data["copy_diff"] or data["copy_missing"] or (full and running != full))
    data["needs_update"] = bool(behind or host_files or data["needs_deploy"])
    return data


def invalidate() -> None:
    _cache["data"] = None


async def update_all(job: Job) -> str:
    """Beide Repos holen, Host-Dateien installieren, geänderte Dienste anwenden, Panel neu bauen falls nötig."""
    if (msg := dockerops.config_error()):
        raise RuntimeError(msg)
    job.log("=== 1. Panel-Repo von GitHub holen und Host-Dateien installieren (als root über den Helper) ===")
    try:
        rc = await host.helper_stream(job, "update", timeout=600)
    finally:
        invalidate()
        _repo["t"] = 0.0
    if rc != 0:
        raise RuntimeError("Aktualisieren fehlgeschlagen, siehe Protokoll")
    host.invalidate("status")
    host.invalidate("apt-status")

    job.log("")
    try:
        cfg = await _update_config(job)
    finally:
        invalidate()
    note = f" (Achtung: {cfg['warning']})" if cfg["warning"] else ""

    st = await status()
    if st.get("error"):
        raise RuntimeError(st["error"])
    job.log("")
    if st.get("needs_deploy"):
        job.log("=== 3. Panel neu bauen ===")
        if (st.get("config") or {}).get("panel_tracked"):
            job.log("Hinweis: panel/ wird noch vom Konfig-Repo verfolgt, dort erscheinen danach lokale Änderungen "
                    "(siehe Hinweis im Panel unter System).")
        return await _deploy(job, st) + note
    if cfg["panel_recreate"]:
        job.log("=== 3. Panel mit der neuen Konfiguration neu erstellen ===")
        return await _redeploy(job, None) + note
    job.log("=== 3. Panel: läuft bereits mit diesem Stand, kein Neubau nötig ===")
    return ("Aktualisiert" if cfg["changed"] else "Alles aktuell") + note


def _under(path: str, root: str) -> bool:
    root = posixpath.normpath(root)
    return path == root or path.startswith(root.rstrip("/") + "/")


def plan_changes(before: dict | None, after: dict, changed: list[str], base: str, self_svc: str) -> dict:
    """Was nach einem Pull zu tun ist. before/after: `docker compose config --format json` vor und nach
    dem Pull, changed: geänderte Dateien relativ zum Compose-Ordner.
    - Datei im Build-Kontext eines Dienstes      → neu bauen und neu erstellen (außer sie ist eingebunden)
    - Dienst-Definition geändert (auch durch .env) → neu erstellen
    - Datei in einem eingebundenen Pfad (Caddyfile) → neu starten
    Das Panel selbst wird hier nur vorgemerkt, ersetzen kann es sich nur über den Hilfscontainer."""
    b = (before or {}).get("services") or {}
    a = after.get("services") or {}
    paths = [posixpath.normpath(posixpath.join(base, f)) for f in changed]
    plan: dict = {"build": [], "up": [], "restart": [], "removed": sorted(set(b) - set(a)), "panel": False}
    for svc, spec in a.items():
        build = spec.get("build")
        ctx = build.get("context") if isinstance(build, dict) else build
        redefined = before is None or json.dumps(spec, sort_keys=True) != json.dumps(b.get(svc), sort_keys=True)
        mounts = [v["source"] for v in spec.get("volumes") or []
                  if isinstance(v, dict) and v.get("type") == "bind" and v.get("source")]
        mounted = [p for p in paths if any(_under(p, m) for m in mounts)]
        # Eingebundene Dateien (Caddyfile) sind Laufzeit-Konfiguration, auch wenn sie im Build-Ordner liegen
        rebuild = bool(ctx) and any(_under(p, ctx) and p not in mounted for p in paths)
        remount = bool(mounted)
        if svc == self_svc:
            plan["panel"] = plan["panel"] or redefined
            continue
        if rebuild:
            plan["build"].append(svc)
        if rebuild or redefined:
            plan["up"].append(svc)
        elif remount:
            plan["restart"].append(svc)
    return plan


async def _update_config(job: Job) -> dict:
    """Konfig-Repo (der Compose-Ordner) vorspulen und die Änderungen auf die Dienste anwenden."""
    res = {"panel_recreate": False, "warning": None, "changed": False}
    cfg = await config_status(fetch=True)
    if cfg is None:
        job.log(f"=== 2. Konfig-Repo: {settings.COMPOSE_DIR} ist kein eigenes Git-Repo, übersprungen ===")
        return res
    job.log(f"=== 2. Konfig-Repo {cfg.get('name') or ''} ({cfg['dir']}) holen und anwenden ===")

    def skip(msg: str, warning: str) -> dict:
        job.log(msg)
        res["warning"] = warning
        return res

    if cfg.get("error"):
        return skip(f"Fehler: {cfg['error']}", "Konfig-Repo nicht lesbar")
    if cfg.get("fetch_error"):
        msg = f"Abgleich mit GitHub fehlgeschlagen: {cfg['fetch_error']}"
        if cfg.get("fetch_auth"):
            msg += ("\nDer Pi hat keinen Lesezugriff auf das (private) Repo. Einmal einen Deploy-Key einrichten, "
                    "siehe README, Abschnitt „Eigenes Konfig-Repo“.")
        return skip(msg, "Konfig-Repo nicht aktualisiert, kein Zugriff auf GitHub")
    if not cfg.get("upstream"):
        return skip("Der Branch folgt keinem Branch auf GitHub, übersprungen.", "Konfig-Repo ohne Upstream")
    if not cfg["behind"]:
        job.log(f"Schon aktuell ({cfg['head']['hash'] if cfg.get('head') else '?'}).")
        return res
    if cfg["ahead"]:
        return skip(f"Auf dem Pi gibt es {cfg['ahead']} Commit(s), die nicht auf GitHub sind. Bitte von Hand "
                    f"zusammenführen: cd {cfg['dir']} && git status", "Konfig-Repo hat lokale Commits")

    C = shlex.quote(cfg["dir"])
    try:
        dockerops.invalidate_config()
        before_cfg = await dockerops.compose_config()
    except RuntimeError as exc:
        job.log(f"Hinweis: die bisherige Compose-Konfiguration ist nicht lesbar ({exc}), danach werden alle Dienste abgeglichen.")
        before_cfg = None
    rc, before, _ = await host.run(f"cd {C} && git rev-parse HEAD", timeout=30)
    rc = await host.stream(job, f"cd {C} && {GIT_ENV}git merge --ff-only '@{{u}}' 2>&1", timeout=120,
                           label=f"cd {cfg['dir']} && git merge --ff-only @{{u}}")
    if rc != 0:
        if cfg.get("dirty"):
            job.log("Lokal geänderte Dateien stehen im Weg: " + ", ".join(cfg["dirty"]))
        return skip(f"Vorspulen fehlgeschlagen. Auf dem Pi ansehen: cd {cfg['dir']} && git status",
                    "Konfig-Repo konnte nicht aktualisiert werden")
    res["changed"] = True
    rc, out, _ = await host.run(f"cd {C} && git diff --name-only {shlex.quote(before.strip())} HEAD", timeout=30)
    changed = [l.strip() for l in out.splitlines() if l.strip()]
    job.log("Geänderte Dateien: " + (", ".join(changed) if changed else "keine"))

    dockerops.invalidate_config()
    try:
        after_cfg = await dockerops.compose_config()
    except RuntimeError as exc:
        return skip(f"Die neue docker-compose.yml ist fehlerhaft, es wurde nichts neu gestartet: {exc}",
                    "neue docker-compose.yml fehlerhaft")
    plan = plan_changes(before_cfg, after_cfg, changed, cfg["dir"], settings.SELF_SERVICE)
    if plan["build"]:
        job.log(f"Baue neu: {', '.join(plan['build'])}")
        if await stream_cmd(job, dockerops.compose_args("build", *plan["build"]), timeout=1800) != 0:
            return skip("Bauen fehlgeschlagen, die Dienste laufen unverändert weiter.", "Bauen fehlgeschlagen")
    if plan["up"]:
        job.log(f"Erstelle neu bzw. starte: {', '.join(plan['up'])}")
        if await stream_cmd(job, dockerops.compose_args("up", "-d", "--no-deps", *plan["up"]), timeout=900) != 0:
            res["warning"] = "nicht alle Dienste konnten gestartet werden"
    running = {c["service"] for c in await dockerops.containers() if c["state"] == "running"}
    restart = [s for s in plan["restart"] if s in running]
    if restart:
        job.log(f"Starte neu (eingebundene Dateien geändert): {', '.join(restart)}")
        if await stream_cmd(job, dockerops.compose_args("restart", *restart), timeout=600) != 0:
            res["warning"] = "nicht alle Dienste konnten neu gestartet werden"
    for svc in plan["removed"]:
        job.log(f"Hinweis: {svc} steht nicht mehr in der docker-compose.yml, der Container läuft weiter. "
                "Entfernen mit: docker compose up -d --remove-orphans")
    if not (plan["up"] or restart or plan["panel"]):
        job.log("Keine Dienste betroffen.")
    res["panel_recreate"] = plan["panel"]
    return res


async def deploy(job: Job) -> str:
    """Nur das Panel aus dem aktuellen Stand des Klons neu bauen (ohne zu holen)."""
    if (msg := dockerops.config_error()):
        raise RuntimeError(msg)
    st = await status()
    if st.get("error"):
        raise RuntimeError(st["error"])
    return await _deploy(job, st)


async def _deploy(job: Job, st: dict) -> str:
    R, C = shlex.quote(st["repo"]), shlex.quote(settings.COMPOSE_DIR)
    svc = settings.SELF_SERVICE
    job.log(f"Kopiere {st['repo']}/panel nach {settings.COMPOSE_DIR}/panel (panel/data bleibt unberührt) …")
    rc = await host.stream(job, (
        f"mkdir -p {C}/panel && if command -v rsync >/dev/null; then "
        f"rsync -rlt --exclude /data/ --exclude __pycache__/ --exclude /app/VERSION {R}/panel/ {C}/panel/; "
        f"else cp -r {R}/panel/. {C}/panel/; fi"
    ), timeout=120)
    if rc != 0:
        raise RuntimeError("Kopieren fehlgeschlagen")
    rc = await host.stream(job, f"git -c safe.directory='*' -C {R} rev-parse HEAD > {C}/panel/app/VERSION", timeout=30)
    if rc != 0:
        raise RuntimeError("Versionsdatei konnte nicht geschrieben werden")
    invalidate()

    job.log("Baue das Panel-Image (dauert auf dem Pi ein paar Minuten) …")
    rc = await stream_cmd(job, dockerops.compose_args("build", svc), timeout=1800)
    if rc != 0:
        raise RuntimeError("Bauen fehlgeschlagen, das Panel läuft unverändert weiter")
    job.log("Neues Image gebaut.")
    return await _redeploy(job, st.get("head_full") or None)


async def _redeploy(job: Job, version: str | None) -> str:
    """Panel-Container über einen kurzlebigen Hilfscontainer ersetzen (compose up -d panel)."""
    svc = settings.SELF_SERVICE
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
    job.log("Das Panel startet in wenigen Sekunden neu.")
    if version:
        job.log(f"Neuer Stand: {version}")
    return "Panel wird neu gestartet …"
