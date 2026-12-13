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

from . import dockerops, settings
from .hostops import TerminalSession, ensure_key, host
from .monitor import monitor
from .pihole import RECOMMENDED, PiHoleError, pihole
from .settings import state
from .util import jobs

STATIC_DIR = Path(__file__).resolve().parent.parent / "static"


@asynccontextmanager
async def lifespan(app: FastAPI):
    if not settings.PANEL_PASSWORD or not settings.PANEL_SECRET:
        raise SystemExit("PANEL_PASSWORD und PANEL_SECRET müssen gesetzt sein")
    pub = ensure_key()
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
    return {"auth": bool(request.session.get("auth"))}


auth = [Depends(require_auth)]


def job_response(job) -> dict:
    return {"job": job.to_dict()}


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
    conts = await dockerops.containers()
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
    filters: dict = {}
    try:
        filters = await pihole.client_filters()
    except PiHoleError as exc:
        result["clients_error"] = str(exc)
    devices = []
    ts = snap.get("tailscale") or {}
    for d in ts.get("devices", []):
        if not d.get("ip"):
            continue
        devices.append({**d, "filtered": filters.get(d["ip"], True)})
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
        "devices": devices, "recommended": recs,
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


class DeviceBody(BaseModel):
    ip: str
    name: str = ""
    filtered: bool


@app.post("/api/pihole/device", dependencies=auth)
async def pihole_device(body: DeviceBody):
    if not re.match(r"^[0-9a-fA-F:.]{2,45}$", body.ip):
        raise HTTPException(400, "Ungültige Adresse")
    try:
        await pihole.set_client_filter(body.ip, body.name or body.ip, body.filtered)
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
        rc = await host.helper_stream(job, "apt-update", timeout=900)
        if rc != 0:
            raise RuntimeError("apt-get update fehlgeschlagen")
        if upgrade:
            rc = await host.helper_stream(job, "apt-upgrade", timeout=3600)
            if rc != 0:
                raise RuntimeError("apt-get upgrade fehlgeschlagen")
        host.invalidate("apt-status")
        monitor.updated = 0
        return "Systemupdates installiert" if upgrade else "Paketlisten aktualisiert"

    title = "Systemupdates installieren" if upgrade else "Nach Systemupdates suchen"
    return job_response(jobs.start(title, "apt", run))


class PowerBody(BaseModel):
    action: str
    confirm: bool = False


@app.post("/api/system/power", dependencies=auth)
async def system_power(body: PowerBody):
    if body.action not in ("reboot", "poweroff") or not body.confirm:
        raise HTTPException(400, "Bitte bestätigen")
    rc, out, err = await host.helper(body.action, timeout=15)
    return {"ok": True, "message": (out or err).strip()}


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


app.mount("/", StaticFiles(directory=STATIC_DIR, html=True), name="static")
