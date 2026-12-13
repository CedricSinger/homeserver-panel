"""Pi-hole v6 REST-API (Doku auf dem eigenen Pi-hole unter /api/docs)."""
import time
from urllib.parse import quote

import httpx

from . import settings
from .settings import state
from .util import Job

UNFILTERED_GROUP = "ungefiltert"

BLOCKED_STATUSES = {
    "GRAVITY", "REGEX", "DENYLIST", "GRAVITY_CNAME", "REGEX_CNAME", "DENYLIST_CNAME",
    "EXTERNAL_BLOCKED_IP", "EXTERNAL_BLOCKED_NULL", "EXTERNAL_BLOCKED_NXRA", "EXTERNAL_BLOCKED_EDE15",
    "SPECIAL_DOMAIN",
}

RECOMMENDED = [
    {"id": "hagezi-pro", "name": "HaGeZi Multi Pro", "note": "Werbung, Tracking, Telemetrie (ausgewogen)",
     "address": "https://cdn.jsdelivr.net/gh/hagezi/dns-blocklists@latest/adblock/pro.txt"},
    {"id": "hagezi-tif", "name": "HaGeZi Threat Intelligence", "note": "Malware, Phishing, Betrug",
     "address": "https://cdn.jsdelivr.net/gh/hagezi/dns-blocklists@latest/adblock/tif.txt"},
    {"id": "oisd-big", "name": "OISD Big", "note": "breite Werbe- und Tracking-Liste (überschneidet sich mit HaGeZi)",
     "address": "https://big.oisd.nl"},
    {"id": "stevenblack", "name": "StevenBlack Hosts", "note": "Pi-hole-Standardliste",
     "address": "https://raw.githubusercontent.com/StevenBlack/hosts/master/hosts"},
]


class PiHoleError(RuntimeError):
    pass


class PiHole:
    def __init__(self) -> None:
        self.client = httpx.AsyncClient(base_url=f"{settings.PIHOLE_URL}/api", timeout=20)
        self.sid: str | None = None

    async def _auth(self) -> None:
        if not settings.PIHOLE_PASSWORD:
            self.sid = None
            return
        r = await self.client.post("/auth", json={"password": settings.PIHOLE_PASSWORD})
        if r.status_code != 200:
            raise PiHoleError(f"Anmeldung bei Pi-hole fehlgeschlagen ({r.status_code})")
        sess = r.json().get("session") or {}
        if not sess.get("valid"):
            raise PiHoleError("Pi-hole hat das Passwort nicht akzeptiert")
        self.sid = sess.get("sid")

    async def req(self, method: str, path: str, **kw):
        for attempt in (1, 2):
            if self.sid is None and settings.PIHOLE_PASSWORD:
                await self._auth()
            headers = {"X-FTL-SID": self.sid} if self.sid else {}
            try:
                r = await self.client.request(method, path, headers=headers, **kw)
            except httpx.HTTPError as exc:
                raise PiHoleError(f"Pi-hole nicht erreichbar: {exc}") from exc
            if r.status_code == 401 and attempt == 1:
                self.sid = None
                continue
            if r.status_code >= 400:
                try:
                    detail = r.json().get("error", {})
                    msg = detail.get("message") or detail.get("key") or r.text
                    hint = detail.get("hint")
                except ValueError:
                    msg, hint = r.text, None
                raise PiHoleError(f"Pi-hole: {msg}" + (f" ({hint})" if hint else ""))
            if r.status_code == 204 or not r.content:
                return {}
            return r.json()
        raise PiHoleError("Pi-hole: Anmeldung abgelaufen")

    # --- Lesen -------------------------------------------------------------
    async def summary(self) -> dict:
        s = await self.req("GET", "/stats/summary")
        q = s.get("queries") or {}
        g = s.get("gravity") or {}
        return {
            "queries": q.get("total", 0),
            "blocked": q.get("blocked", 0),
            "percent": round(q.get("percent_blocked", 0.0), 1),
            "domains": g.get("domains_being_blocked", 0),
            "gravity_updated": g.get("last_update"),
        }

    async def blocking(self) -> dict:
        b = await self.req("GET", "/dns/blocking")
        return {"enabled": b.get("blocking") in (True, "enabled"), "timer": b.get("timer")}

    async def lists(self) -> list[dict]:
        data = await self.req("GET", "/lists", params={"type": "block"})
        history = state.get("pihole_lists", {})
        result = []
        changed = False
        for item in data.get("lists", []):
            addr = item.get("address", "")
            number = item.get("number") or 0
            updated = item.get("date_updated") or 0
            h = history.get(addr)
            if h is None:
                history[addr] = {"updated": updated, "number": number, "delta": None}
                changed = True
            elif h.get("updated") != updated:
                history[addr] = {"updated": updated, "number": number, "delta": number - (h.get("number") or 0)}
                changed = True
            result.append({
                "id": item.get("id"), "address": addr, "comment": item.get("comment") or "",
                "enabled": item.get("enabled", True), "number": number, "updated": updated,
                "status": item.get("status"), "delta": history[addr].get("delta"),
                "invalid": item.get("invalid_domains", 0),
            })
        if changed:
            state.set("pihole_lists", history)
        return result

    async def recent_blocked(self, limit: int = 12) -> list[dict]:
        try:
            data = await self.req("GET", "/queries", params={"length": 400})
            agg: dict[str, dict] = {}
            for q in data.get("queries", []):
                if q.get("status") not in BLOCKED_STATUSES:
                    continue
                dom = q.get("domain", "")
                client = q.get("client") or {}
                a = agg.setdefault(dom, {"domain": dom, "count": 0, "last": 0, "client": ""})
                a["count"] += 1
                if (q.get("time") or 0) > a["last"]:
                    a["last"] = q.get("time") or 0
                    a["client"] = client.get("name") or client.get("ip") or ""
            items = sorted(agg.values(), key=lambda x: x["last"], reverse=True)
            return items[:limit]
        except PiHoleError:
            data = await self.req("GET", "/stats/recent_blocked", params={"count": limit})
            return [{"domain": d, "count": None, "last": None, "client": ""} for d in data.get("blocked", [])]

    # --- Gruppen / Geräte ---------------------------------------------------
    async def _unfiltered_group_id(self) -> int:
        data = await self.req("GET", "/groups")
        for g in data.get("groups", []):
            if g.get("name") == UNFILTERED_GROUP:
                return g["id"]
        await self.req("POST", "/groups", json={
            "name": UNFILTERED_GROUP, "comment": "Vom Panel angelegt: Geräte ohne Filter", "enabled": True,
        })
        data = await self.req("GET", "/groups")
        for g in data.get("groups", []):
            if g.get("name") == UNFILTERED_GROUP:
                return g["id"]
        raise PiHoleError("Gruppe 'ungefiltert' konnte nicht angelegt werden")

    async def client_filters(self) -> dict[str, bool]:
        """IP → wird gefiltert? (Geräte ohne Eintrag werden gefiltert)"""
        data = await self.req("GET", "/clients")
        groups = await self.req("GET", "/groups")
        unf = next((g["id"] for g in groups.get("groups", []) if g.get("name") == UNFILTERED_GROUP), None)
        result = {}
        for c in data.get("clients", []):
            gids = c.get("groups") or []
            result[c.get("client", "")] = not (unf is not None and unf in gids and 0 not in gids)
        return result

    async def set_client_filter(self, ip: str, name: str, enabled: bool) -> None:
        unf = await self._unfiltered_group_id()
        groups = [0] if enabled else [unf]
        existing = await self.req("GET", "/clients")
        known = {c.get("client") for c in existing.get("clients", [])}
        body = {"comment": f"{name} (Panel)", "groups": groups}
        if ip in known:
            await self.req("PUT", f"/clients/{quote(ip, safe='')}", json=body)
        else:
            await self.req("POST", "/clients", json={"client": ip, **body})

    # --- Aktionen -------------------------------------------------------------
    async def add_list(self, address: str, comment: str) -> None:
        await self.req("POST", "/lists", params={"type": "block"},
                       json={"address": address, "comment": comment, "groups": [0], "enabled": True})

    async def delete_list(self, address: str) -> None:
        await self.req("DELETE", f"/lists/{quote(address, safe='')}", params={"type": "block"})

    async def allow(self, domain: str) -> None:
        await self.req("POST", "/domains/allow/exact",
                       json={"domain": domain, "comment": "Über das Panel erlaubt", "groups": [0], "enabled": True})

    async def set_blocking(self, enabled: bool, timer: int | None = None) -> None:
        await self.req("POST", "/dns/blocking", json={"blocking": enabled, "timer": timer})

    async def gravity(self, job: Job) -> str:
        if self.sid is None and settings.PIHOLE_PASSWORD:
            await self._auth()
        headers = {"X-FTL-SID": self.sid} if self.sid else {}
        job.log("Lade alle Blocklisten neu (kann einige Minuten dauern) …")
        async with self.client.stream("POST", "/action/gravity", headers=headers, timeout=None) as r:
            if r.status_code >= 400:
                raise PiHoleError(f"Pi-hole: Aktualisierung abgelehnt ({r.status_code})")
            async for line in r.aiter_lines():
                clean = line.replace("\r", "").strip()
                if clean:
                    job.log(clean)
        state.set("gravity_run", time.time())
        return "Blocklisten aktualisiert"


pihole = PiHole()
