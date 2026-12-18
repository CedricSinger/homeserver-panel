"""Homeserver-Panel: Web-API und Auslieferung der Oberfläche."""
import asyncio
import hmac
import json
import re
import time
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import Depends, FastAPI, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import JSONResponse, PlainTextResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel
from starlette.middleware.sessions import SessionMiddleware

from . import dockerops, gitops, settings
from .hostops import TerminalSession, ensure_key, host
from .monitor import monitor
from .pihole import RECOMMENDED, UNFILTERED_GROUP, PiHoleError, pihole
from .settings import state
from .util import JobBusy, job_group, jobs

STATIC_DIR = Path(__file__).resolve().parent.parent / "static"


@asynccontextmanager
async def lifespan(app: FastAPI):
    if not settings.PANEL_PASSWORD or not settings.PANEL_SECRET:
        raise SystemExit("PANEL_PASSWORD und PANEL_SECRET müssen gesetzt sein")
    pub = ensure_key()
    for msg in (host.config_error(), dockerops.config_error()):
        if msg:
            print(f"WARNUNG: {msg}", flush=True)
    print("=" * 70, flush=True)
    print("Öffentlicher SSH-Schlüssel des Panels (einmal auf dem Pi eintragen):", flush=True)
    print(pub, flush=True)
    print("=" * 70, flush=True)
    task = asyncio.create_task(monitor.loop())
    yield
    task.cancel()


app = FastAPI(title="Homeserver-Panel", lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
app.add_middleware(
    SessionMiddleware,
    secret_key=settings.PANEL_SECRET or "unset",
    session_cookie="panel_session",
    max_age=30 * 24 * 3600,
    same_site="strict",
    https_only=not settings.INSECURE_COOKIES,
)


@app.middleware("http")
async def no_stale_shell(request, call_next):
    """Oberfläche immer beim Server nachfragen lassen (per ETag meist nur eine kurze 304-Antwort).
    Ohne diese Angabe behalten Browser app.js und style.css nach eigenem Ermessen tagelang,
    und nach einem Update sieht man weiter die alte Oberfläche."""
    response = await call_next(request)
    if not request.url.path.startswith("/api/"):
        response.headers.setdefault("Cache-Control", "no-cache")
    return response


# ---------------------------------------------------------------------------
# Anmeldung
# ---------------------------------------------------------------------------
_fails: dict[str, list[float]] = {}


def client_ip(request: Request) -> str:
    fwd = request.headers.get("x-forwarded-for", "")
    return fwd.split(",")[0].strip() or (request.client.host if request.client else "?")


def require_auth(request: Request) -> None:
    if not request.session.get("auth"):
        raise HTTPException(401, "Nicht angemeldet")
    if request.method not in ("GET", "HEAD") and request.headers.get("x-panel") != "1":
        raise HTTPException(403, "Ungültige Anfrage")


class Login(BaseModel):
    password: str


@app.post("/api/login")
async def login(body: Login, request: Request):
    ip = client_ip(request)
    now = time.time()
    recent = [t for t in _fails.get(ip, []) if now - t < 600]
    if len(recent) >= 8:
        raise HTTPException(429, "Zu viele Fehlversuche. Bitte in ein paar Minuten erneut versuchen.")
    if not hmac.compare_digest(body.password.encode(), settings.PANEL_PASSWORD.encode()):
        recent.append(now)
        _fails[ip] = recent
        await asyncio.sleep(1)
        raise HTTPException(401, "Passwort falsch")
    _fails.pop(ip, None)
    request.session.clear()
    request.session["auth"] = True
    return {"ok": True}


@app.post("/api/logout")
async def logout(request: Request):
    request.session.clear()
    return {"ok": True}


@app.get("/api/me")
async def me(request: Request):
    if not request.session.get("auth"):
        return {"auth": False}
    return {"auth": True, "version": gitops.running_version()}


auth = [Depends(require_auth)]


def job_response(job) -> dict:
    return {"job": job.to_dict()}


@app.get("/api/jobs/active", dependencies=auth)
async def jobs_active():
    """Laufende Vorgänge (ohne Protokoll), damit jede Seite sie anzeigen und Knöpfe sperren kann."""
    return [{k: v for k, v in j.to_dict().items() if k != "log"} for j in jobs.active()]


@app.get("/api/jobs/{jid}", dependencies=auth)
async def job_status(jid: str):
    job = jobs.jobs.get(jid)
    if not job:
        raise HTTPException(404, "Unbekannter Vorgang")
    return job.to_dict()


@app.get("/api/jobs", dependencies=auth)
async def job_list():
    return [j.to_dict() | {"log": j.lines[-3:]} for j in sorted(jobs.jobs.values(), key=lambda j: -j.started)[:15]]


# ---------------------------------------------------------------------------
# Übersicht
# ---------------------------------------------------------------------------
@app.get("/api/overview", dependencies=auth)
async def overview():
    snap = await monitor.get()
    return snap


# ---------------------------------------------------------------------------
# Dienste
# ---------------------------------------------------------------------------
SAFE_NAME = re.compile(r"^[A-Za-z0-9_.-]+$")


def check_name(name: str) -> str:
    if not SAFE_NAME.match(name):
        raise HTTPException(400, "Ungültiger Name")
    return name


@app.get("/api/services", dependencies=auth)
async def services():
    snap = await monitor.get()
    try:
        conts = await dockerops.containers()
    except RuntimeError as exc:
        raise HTTPException(502, str(exc))
    st = await dockerops.stats()
    updates = state.get("updates", {})
    try:
        updatable = await dockerops.updatable_services()
    except RuntimeError:
        updatable = {}
    names = snap.get("service_names", {})
    out = []
    for c in conts:
        u = updates.get(c["service"], {})
        out.append({
            **c,
            "label": names.get(c["service"], c["service"]),
            "cpu": st.get(c["name"], {}).get("cpu"),
            "mem": st.get(c["name"], {}).get("mem"),
            "update": bool(u.get("available")),
            "updatable": c["service"] in updatable,
            "self": c["service"] == settings.SELF_SERVICE,
        })
    running = {k: jobs.running(k).to_dict() for k in ("update-check", "update-all") if jobs.running(k)}
    return {"services": out, "updates_checked": state.get("updates_checked"), "jobs": running}


@app.get("/api/services/{name}/logs", dependencies=auth)
async def service_logs(name: str, tail: int = 60):
    return PlainTextResponse(await dockerops.logs(check_name(name), min(max(tail, 10), 1000)))


@app.post("/api/services/{name}/restart", dependencies=auth)
async def service_restart(name: str):
    rc, msg = await dockerops.restart(check_name(name))
    if rc != 0:
        raise HTTPException(500, msg or "Neustart fehlgeschlagen")
    monitor.updated = 0
    return {"ok": True}


@app.post("/api/services/{name}/start", dependencies=auth)
async def service_start(name: str):
    rc, msg = await dockerops.power(check_name(name), True)
    if rc != 0:
        raise HTTPException(500, msg or "Starten fehlgeschlagen")
    monitor.updated = 0
    return {"ok": True}


@app.post("/api/services/{name}/stop", dependencies=auth)
async def service_stop(name: str):
    rc, msg = await dockerops.power(check_name(name), False)
    if rc != 0:
        raise HTTPException(500, msg or "Ausschalten fehlgeschlagen")
    monitor.updated = 0
    return {"ok": True}


@app.post("/api/services/{svc}/update", dependencies=auth)
async def service_update(svc: str):
    check_name(svc)

    async def run(job):
        await dockerops.apply_update(job, svc)
        await dockerops.refresh_update_flags()
        monitor.updated = 0
        return f"{svc} aktualisiert"

    return job_response(jobs.start(f"Update: {svc}", f"update-{svc}", run))


@app.post("/api/updates/check", dependencies=auth)
async def updates_check():
    return job_response(jobs.start("Nach Updates suchen", "update-check", dockerops.check_updates))


@app.post("/api/updates/apply", dependencies=auth)
async def updates_apply():
    async def run(job):
        msg = await dockerops.apply_all(job)
        await dockerops.prune_images(job)
        monitor.updated = 0
        return msg

    return job_response(jobs.start("Alle Updates installieren", "update-all", run))


# ---------------------------------------------------------------------------
# Backups
# ---------------------------------------------------------------------------
@app.get("/api/backups", dependencies=auth)
async def backups():
    snap = await monitor.get(max_age=5)
    return {**snap["backup"], "next": (snap["host"].get("backup") or {}).get("next"), "offsite": snap.get("offsite_backup"),
            "pc_copy": snap.get("pc_copy"), "pc_copy_enabled": snap.get("pc_copy_enabled")}


class PcReport(BaseModel):
    state: str
    message: str = ""
    computer: str = ""
    finished: str | None = None
    duration_s: int | None = None
    copied_bytes: int | None = None
    repo_bytes: int | None = None
    target_bytes: int | None = None
    free_bytes: int | None = None
    files: int | None = None


@app.post("/api/backups/pc-report")
async def pc_report(body: PcReport, request: Request):
    """Meldung der PC-Kopie (Token statt Login, da sie von einer geplanten Aufgabe kommt)."""
    token = request.headers.get("x-report-token", "")
    if not settings.PC_REPORT_TOKEN or not hmac.compare_digest(token.encode(), settings.PC_REPORT_TOKEN.encode()):
        raise HTTPException(401, "Ungültiges Token")
    if body.state not in ("ok", "error", "skipped"):
        raise HTTPException(400, "Unbekannter Zustand")
    prev = state.get("pc_copy") or {}
    data = body.model_dump()
    data["message"] = data["message"][:500]
    data["received"] = time.time()
    data["last_success"] = data["received"] if body.state == "ok" else prev.get("last_success")
    if body.state != "ok":
        for k in ("target_bytes", "free_bytes", "repo_bytes", "files"):
            if data.get(k) is None:
                data[k] = prev.get(k)
    state.set("pc_copy", data)
    monitor.updated = 0
    return {"ok": True}


@app.post("/api/backups/run", dependencies=auth)
async def backup_run():
    rc, out, err = await host.helper("backup-start")
    if rc != 0:
        raise HTTPException(500, (err or out or "Start fehlgeschlagen").strip())
    host.invalidate("status")
    monitor.updated = 0
    return {"ok": True}


@app.get("/api/backups/log", dependencies=auth)
async def backup_log():
    rc, out, err = await host.helper("backup-log")
    return PlainTextResponse(out if rc == 0 else (err or "Log nicht verfügbar"))


# ---------------------------------------------------------------------------
# Pi-hole
# ---------------------------------------------------------------------------
def ph_error(exc: Exception) -> HTTPException:
    return HTTPException(502, str(exc))


@app.get("/api/pihole", dependencies=auth)
async def pihole_overview():
    snap = await monitor.get()
    result: dict = {"error": None}
    try:
        summary, blocking, lists, blocked = await asyncio.gather(
            pihole.summary(), pihole.blocking(), pihole.lists(), pihole.recent_blocked()
        )
    except PiHoleError as exc:
        return {"error": str(exc)}
    groups: list = []
    clients: list = []
    domains: list = []
    suggestions: list = []
    try:
        groups, clients, domains, suggestions = await asyncio.gather(
            pihole.groups(), pihole.clients(), pihole.domains(), pihole.client_suggestions()
        )
    except PiHoleError as exc:
        result["clients_error"] = str(exc)
    cmap = {c["client"]: c for c in clients}
    devices = []
    ts = snap.get("tailscale") or {}
    ts_ips = set()
    for d in ts.get("devices", []):
        if not d.get("ip"):
            continue
        ts_ips.add(d["ip"])
        c = cmap.get(d["ip"])
        devices.append({"client": d["ip"], "name": d.get("name") or d["ip"], "online": d.get("online"),
                        "source": "tailscale", "groups": c["groups"] if c else [0]})
    for c in clients:
        if c["client"] in ts_ips:
            continue
        name = c["comment"].removesuffix(" (Panel)") or c["name"] or c["client"]
        devices.append({"client": c["client"], "name": name, "online": None, "source": "manual", "groups": c["groups"]})
    seen = set(cmap) | ts_ips
    suggestions = sorted(
        (s for s in suggestions
         if s["mac"] not in seen and not any(ip in seen or ip in ("127.0.0.1", "::1") for ip in s["ips"]) and s["ips"]),
        key=lambda s: -(s["last"] or 0),
    )[:20]
    known = {r["address"]: r["name"] for r in RECOMMENDED}
    for l in lists:
        if l["address"] in known:
            l["comment"] = known[l["address"]]
        elif l["comment"].startswith("Migrated from"):
            l["comment"] = ""
    addresses = {l["address"] for l in lists}
    recs = [{**r, "added": r["address"] in addresses} for r in RECOMMENDED]
    gravity_job = jobs.running("gravity")
    result.update({
        "summary": summary, "blocking": blocking, "lists": lists, "blocked": blocked,
        "devices": devices, "recommended": recs, "groups": groups, "domains": domains, "suggestions": suggestions,
        "unfiltered_group": UNFILTERED_GROUP, "lan_ip": (snap.get("host") or {}).get("lan_ip"),
        "gravity_job": gravity_job.to_dict() if gravity_job else None,
    })
    return result


class ListBody(BaseModel):
    address: str
    comment: str = ""


@app.post("/api/pihole/lists", dependencies=auth)
async def pihole_add_list(body: ListBody):
    if not re.match(r"^https?://", body.address):
        raise HTTPException(400, "Bitte eine http(s)-Adresse angeben")
    try:
        await pihole.add_list(body.address, body.comment or "Über das Panel hinzugefügt")
    except PiHoleError as exc:
        raise ph_error(exc)
    job = jobs.start("Blocklisten aktualisieren", "gravity", pihole.gravity)
    return {"ok": True, **job_response(job)}


@app.delete("/api/pihole/lists", dependencies=auth)
async def pihole_delete_list(address: str):
    try:
        await pihole.delete_list(address)
    except PiHoleError as exc:
        raise ph_error(exc)
    return {"ok": True}


@app.post("/api/pihole/gravity", dependencies=auth)
async def pihole_gravity():
    return job_response(jobs.start("Blocklisten aktualisieren", "gravity", pihole.gravity))


class DomainBody(BaseModel):
    domain: str


@app.post("/api/pihole/allow", dependencies=auth)
async def pihole_allow(body: DomainBody):
    if not re.match(r"^[A-Za-z0-9.-]{1,253}$", body.domain):
        raise HTTPException(400, "Ungültige Domain")
    try:
        await pihole.allow(body.domain)
    except PiHoleError as exc:
        raise ph_error(exc)
    return {"ok": True}


class BlockingBody(BaseModel):
    enabled: bool
    seconds: int | None = None


@app.post("/api/pihole/blocking", dependencies=auth)
async def pihole_blocking(body: BlockingBody):
    try:
        await pihole.set_blocking(body.enabled, None if body.enabled else (body.seconds or 300))
    except PiHoleError as exc:
        raise ph_error(exc)
    return {"ok": True}


CLIENT_RE = re.compile(r"^[0-9a-fA-F:.]{2,45}(/\d{1,3})?$")
MAC_RE = re.compile(r"^([0-9a-fA-F]{2}[:-]){5}[0-9a-fA-F]{2}$")
GROUP_RE = re.compile(r"^[\w .+-]{1,40}$")
DOMAIN_RE = re.compile(r"^(?=.{1,253}$)[a-z0-9_]([a-z0-9_-]*[a-z0-9_])?(\.[a-z0-9_]([a-z0-9_-]*[a-z0-9_])?)*$")


def check_client(value: str) -> str:
    value = value.strip()
    if MAC_RE.match(value):
        return value.lower().replace("-", ":")
    if not CLIENT_RE.match(value):
        raise HTTPException(400, "Bitte eine IP-Adresse (z. B. 192.168.178.40) oder MAC-Adresse angeben")
    return value


class DeviceBody(BaseModel):
    client: str
    name: str = ""
    group: int  # -1 = Gruppe „ungefiltert“ (wird bei Bedarf angelegt)


@app.post("/api/pihole/device", dependencies=auth)
async def pihole_device(body: DeviceBody):
    client = check_client(body.client)
    name = body.name.strip()[:60]
    try:
        gid = await pihole.unfiltered_group_id() if body.group == -1 else body.group
        await pihole.set_client(client, name or client, [gid])
    except PiHoleError as exc:
        raise ph_error(exc)
    return {"ok": True}


@app.delete("/api/pihole/device", dependencies=auth)
async def pihole_device_delete(client: str):
    try:
        await pihole.delete_client(check_client(client))
    except PiHoleError as exc:
        raise ph_error(exc)
    return {"ok": True}


class GroupBody(BaseModel):
    name: str
    comment: str = ""
    template: int | None = None


def check_group_name(name: str) -> str:
    name = name.strip()
    if not GROUP_RE.match(name):
        raise HTTPException(400, "Name: 1 bis 40 Zeichen, nur Buchstaben, Ziffern, Leerzeichen, - _ . +")
    return name


@app.post("/api/pihole/groups", dependencies=auth)
async def pihole_group_create(body: GroupBody):
    try:
        gid = await pihole.create_group(check_group_name(body.name), body.comment.strip()[:200], body.template)
    except PiHoleError as exc:
        raise ph_error(exc)
    return {"ok": True, "id": gid}


@app.put("/api/pihole/groups/{gid}", dependencies=auth)
async def pihole_group_update(gid: int, body: GroupBody):
    try:
        await pihole.update_group(gid, check_group_name(body.name), body.comment.strip()[:200])
    except PiHoleError as exc:
        raise ph_error(exc)
    return {"ok": True}


@app.delete("/api/pihole/groups/{gid}", dependencies=auth)
async def pihole_group_delete(gid: int):
    try:
        await pihole.delete_group(gid)
    except PiHoleError as exc:
        raise ph_error(exc)
    return {"ok": True}


class GroupListBody(BaseModel):
    address: str
    member: bool


@app.post("/api/pihole/groups/{gid}/lists", dependencies=auth)
async def pihole_group_list(gid: int, body: GroupListBody):
    try:
        await pihole.set_list_group(body.address, gid, body.member)
    except PiHoleError as exc:
        raise ph_error(exc)
    return {"ok": True}


class EntryBody(BaseModel):
    domain: str
    action: str  # deny | allow
    wildcard: bool = False
    group: int


def normalize_domain(raw: str) -> tuple[str, bool]:
    d = raw.strip().lower()
    d = re.sub(r"^[a-z]+://", "", d).split("/", 1)[0].split(":", 1)[0].rstrip(".")
    wildcard = d.startswith("*.")
    d = d.removeprefix("*.")
    if not DOMAIN_RE.match(d):
        raise HTTPException(400, "Ungültige Domain, z. B. werbung.example.com")
    return d, wildcard


@app.post("/api/pihole/domains", dependencies=auth)
async def pihole_entry_add(body: EntryBody):
    if body.action not in ("deny", "allow"):
        raise HTTPException(400, "Unbekannte Aktion")
    domain, star = normalize_domain(body.domain)
    if body.wildcard or star:
        domain, kind = r"(\.|^)" + domain.replace(".", r"\.") + "$", "regex"
    else:
        kind = "exact"
    try:
        await pihole.add_domain(domain, body.action, kind, [body.group], "Über das Panel hinzugefügt")
    except PiHoleError as exc:
        raise ph_error(exc)
    return {"ok": True}


@app.delete("/api/pihole/domains", dependencies=auth)
async def pihole_entry_delete(domain: str, type: str, kind: str, group: int | None = None):  # noqa: A002
    if type not in ("deny", "allow") or kind not in ("exact", "regex"):
        raise HTTPException(400, "Ungültiger Eintrag")
    try:
        await pihole.remove_domain(domain, type, kind, group)
    except PiHoleError as exc:
        raise ph_error(exc)
    return {"ok": True}


# ---------------------------------------------------------------------------
# System
# ---------------------------------------------------------------------------
@app.get("/api/system", dependencies=auth)
async def system():
    snap = await monitor.get(max_age=5)
    return {
        "host": snap["host"], "apt": snap.get("apt"), "tailscale": snap.get("tailscale"),
        "nas_name": snap.get("nas_name"), "nas_note": snap.get("nas_note"), "links": snap.get("links"),
        "host_user": snap.get("host_user"),
        "apt_job": (jobs.running("apt") or None) and jobs.running("apt").to_dict(),
    }


@app.post("/api/system/apt", dependencies=auth)
async def system_apt(upgrade: bool = False):
    async def run(job):
        try:
            rc = await host.helper_stream(job, "apt-update", timeout=900)
            if rc != 0:
                raise RuntimeError("apt-get update fehlgeschlagen")
            if upgrade:
                rc = await host.helper_stream(job, "apt-upgrade", timeout=3600)
                if rc != 0:
                    raise RuntimeError("apt-get full-upgrade fehlgeschlagen")
        finally:
            # Status auch nach einem Fehler neu einlesen, es kann ja schon etwas installiert worden sein
            host.invalidate("apt-status")
            host.invalidate("status")
            snap = await monitor.force_refresh()
        apt = snap.get("apt") or {}
        job.log("")
        if not apt:
            job.log("Updatestatus konnte nicht neu gelesen werden.")
        elif apt.get("upgradable"):
            job.log(f"Noch ausstehend ({apt['upgradable']}): {', '.join(apt.get('packages') or [])}")
        else:
            job.log("Keine Updates mehr ausstehend.")
        if apt.get("held"):
            job.log(f"Gesperrt (apt-mark hold), werden nicht aktualisiert: {', '.join(apt['held'])}")
        if apt.get("reboot_required"):
            job.log("Ein Neustart ist nötig, damit Kernel/Firmware-Updates aktiv werden.")
        if not upgrade:
            n = apt.get("upgradable") or 0
            return f"{n} Systemupdate{'s' if n != 1 else ''} verfügbar" if n else "System ist aktuell"
        msg = "Systemupdates installiert"
        if apt.get("upgradable"):
            msg += f", {apt['upgradable']} noch ausstehend (siehe Protokoll)"
        if apt.get("reboot_required"):
            msg += " · Neustart nötig"
        return msg

    title = "Systemupdates installieren" if upgrade else "Nach Systemupdates suchen"
    return job_response(jobs.start(title, "apt", run))


class PowerBody(BaseModel):
    action: str
    confirm: bool = False


@app.post("/api/system/power", dependencies=auth)
async def system_power(body: PowerBody):
    if body.action not in ("reboot", "poweroff") or not body.confirm:
        raise HTTPException(400, "Bitte bestätigen")
    busy = next((j for j in jobs.active() if job_group(j.kind) == "system"), None)
    if busy:
        raise HTTPException(409, f"Es läuft gerade: {busy.title}. Bitte warten, bis es fertig ist.")
    rc, out, err = await host.helper(body.action, timeout=15)
    return {"ok": True, "message": (out or err).strip()}


@app.get("/api/git", dependencies=auth)
async def git_status(fetch: bool = False):
    data = await gitops.status(fetch)
    job = jobs.running("git")
    return {**data, "job": job.to_dict() if job else None}


@app.post("/api/git/update", dependencies=auth)
async def git_update():
    return job_response(jobs.start("Alles aktualisieren", "git", gitops.update_all))


@app.post("/api/git/deploy", dependencies=auth)
async def git_deploy():
    return job_response(jobs.start("Panel neu bauen", "git", gitops.deploy))


@app.get("/api/system/pubkey", dependencies=auth)
async def pubkey():
    return {"pubkey": ensure_key(), "host_error": host.last_error}


# ---------------------------------------------------------------------------
# Terminal
# ---------------------------------------------------------------------------
@app.websocket("/api/terminal")
async def terminal(ws: WebSocket):
    origin = ws.headers.get("origin", "")
    host_hdr = ws.headers.get("host", "")
    if not ws.session.get("auth") or (origin and origin.split("://", 1)[-1] != host_hdr):
        await ws.close(code=4401)
        return
    await ws.accept()
    cols = int(ws.query_params.get("cols", 100))
    rows = int(ws.query_params.get("rows", 30))
    session = TerminalSession(cols, rows)
    try:
        await session.start()
    except Exception as exc:  # noqa: BLE001
        await ws.send_text(json.dumps({"type": "error", "message": f"Verbindung zum Pi fehlgeschlagen: {exc}"}))
        await ws.close()
        return

    async def pump_out() -> None:
        while True:
            data = await session.read()
            if not data:
                break
            await ws.send_bytes(data)
        await ws.close()

    out_task = asyncio.create_task(pump_out())
    try:
        while True:
            msg = await ws.receive_text()
            try:
                m = json.loads(msg)
            except ValueError:
                continue
            if m.get("type") == "input":
                session.write(m.get("data", "").encode())
            elif m.get("type") == "resize":
                session.resize(int(m.get("cols", 80)), int(m.get("rows", 24)))
    except (WebSocketDisconnect, RuntimeError):
        pass
    finally:
        out_task.cancel()
        try:
            await out_task
        except (asyncio.CancelledError, Exception):  # noqa: BLE001
            pass
        await session.close()


# ---------------------------------------------------------------------------
# Oberfläche
# ---------------------------------------------------------------------------
@app.exception_handler(HTTPException)
async def http_error(request: Request, exc: HTTPException):
    return JSONResponse({"error": exc.detail}, status_code=exc.status_code)


@app.exception_handler(Exception)
async def unexpected_error(request: Request, exc: Exception):
    """Unerwartete Fehler mit Ursache melden statt nur „Fehler 500“ (der volle Traceback steht im Log)."""
    msg = str(exc).strip() or "ohne Meldung"
    return JSONResponse({"error": f"Interner Fehler ({type(exc).__name__}): {msg[:300]}"}, status_code=500)


@app.exception_handler(JobBusy)
async def job_busy(request: Request, exc: JobBusy):
    job = {k: v for k, v in exc.job.to_dict().items() if k != "log"}
    return JSONResponse({"error": str(exc), "job": job}, status_code=409)


app.mount("/", StaticFiles(directory=STATIC_DIR, html=True), name="static")
