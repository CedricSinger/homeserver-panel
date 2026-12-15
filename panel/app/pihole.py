"""Pi-hole v6 REST-API (Doku auf dem eigenen Pi-hole unter /api/docs)."""
import json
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

    @staticmethod
    def _json(r: httpx.Response, path: str):
        # Pi-hole reicht Gerätenamen aus dem Netz ungeprüft durch; die sind nicht immer gültiges
        # UTF-8 (z. B. Latin-1 aus DHCP/mDNS). Dann ungültige Bytes ersetzen statt abzustürzen.
        try:
            return r.json()
        except UnicodeDecodeError:
            pass
        except ValueError as exc:
            raise PiHoleError(f"Pi-hole: unlesbare Antwort auf {path}") from exc
        try:
            return json.loads(r.content.decode("utf-8", errors="replace"))
        except ValueError as exc:
            raise PiHoleError(f"Pi-hole: unlesbare Antwort auf {path}") from exc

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
            return self._json(r, path)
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
                "invalid": item.get("invalid_domains", 0), "groups": item.get("groups") or [],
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

    # --- Gruppen -------------------------------------------------------------
    async def groups(self) -> list[dict]:
        data = await self.req("GET", "/groups")
        return [{"id": g.get("id"), "name": g.get("name", ""), "comment": g.get("comment") or "",
                 "enabled": g.get("enabled", True)} for g in data.get("groups", [])]

    async def _group_id(self, name: str) -> int | None:
        return next((g["id"] for g in await self.groups() if g["name"] == name), None)

    async def unfiltered_group_id(self) -> int:
        gid = await self._group_id(UNFILTERED_GROUP)
        if gid is None:
            gid = await self.create_group(UNFILTERED_GROUP, "Vom Panel angelegt: Geräte ohne Filter")
        return gid

    async def create_group(self, name: str, comment: str = "", template: int | None = None) -> int:
        await self.req("POST", "/groups", json={"name": name, "comment": comment, "enabled": True})
        gid = await self._group_id(name)
        if gid is None:
            raise PiHoleError(f"Gruppe '{name}' konnte nicht angelegt werden")
        if template is not None:
            # Listen und eigene Einträge der Vorlage übernehmen
            for item in await self._raw_lists():
                if template in (item.get("groups") or []):
                    await self._put_list(item, sorted(set(item.get("groups") or []) | {gid}))
            for d in await self._raw_domains():
                if template in (d.get("groups") or []):
                    await self._put_domain(d, sorted(set(d.get("groups") or []) | {gid}))
        return gid

    async def _group_name(self, gid: int) -> str:
        g = next((g for g in await self.groups() if g["id"] == gid), None)
        if g is None:
            raise PiHoleError("Unbekannte Gruppe")
        return g["name"]

    async def update_group(self, gid: int, name: str, comment: str) -> None:
        old = await self._group_name(gid)
        await self.req("PUT", f"/groups/{quote(old, safe='')}", json={"name": name, "comment": comment, "enabled": True})

    async def delete_group(self, gid: int) -> None:
        if gid == 0:
            raise PiHoleError("Die Standardgruppe kann nicht gelöscht werden")
        name = await self._group_name(gid)
        # Geräte, die nur in dieser Gruppe sind, landen wieder in der Standardgruppe
        for c in (await self.req("GET", "/clients")).get("clients", []):
            gids = c.get("groups") or []
            if gid in gids:
                rest = [g for g in gids if g != gid] or [0]
                await self.req("PUT", f"/clients/{quote(c['client'], safe='')}",
                               json={"comment": c.get("comment") or "", "groups": rest})
        # Eigene Einträge, die nur zu dieser Gruppe gehören, entfernen
        for d in await self._raw_domains():
            if (d.get("groups") or []) == [gid]:
                await self._delete_domain(d)
        await self.req("DELETE", f"/groups/{quote(name, safe='')}")

    # --- Geräte (Clients) -------------------------------------------------------
    async def clients(self) -> list[dict]:
        data = await self.req("GET", "/clients")
        return [{"client": c.get("client", ""), "comment": c.get("comment") or "", "name": c.get("name") or "",
                 "groups": c.get("groups") or []} for c in data.get("clients", [])]

    async def client_suggestions(self) -> list[dict]:
        """Geräte, die Pi-hole schon gesehen hat, aber noch nicht eingetragen sind."""
        try:
            data = await self.req("GET", "/clients/_suggestions")
        except PiHoleError:
            return []

        def split(v) -> list[str]:
            if isinstance(v, list):
                return [str(x) for x in v if x]
            return [x for x in str(v or "").split(",") if x]

        out = []
        for c in data.get("clients", []):
            mac = c.get("hwaddr") or ""
            if mac.startswith("ip-"):  # Pi-hole kennt die MAC nicht (z. B. Docker-Bridge)
                mac = ""
            out.append({
                "mac": mac, "vendor": c.get("macVendor") or "",
                "ips": split(c.get("addresses")), "names": split(c.get("names")),
                "last": c.get("lastQuery") or 0,
            })
        return out

    async def set_client(self, client: str, name: str, groups: list[int]) -> None:
        body = {"comment": f"{name} (Panel)" if name else "", "groups": groups or [0]}
        known = {c["client"] for c in await self.clients()}
        if client in known:
            await self.req("PUT", f"/clients/{quote(client, safe='')}", json=body)
        else:
            await self.req("POST", "/clients", json={"client": client, **body})

    async def delete_client(self, client: str) -> None:
        await self.req("DELETE", f"/clients/{quote(client, safe='')}")

    # --- Blocklisten ------------------------------------------------------------
    async def _raw_lists(self) -> list[dict]:
        return (await self.req("GET", "/lists", params={"type": "block"})).get("lists", [])

    async def _put_list(self, item: dict, groups: list[int]) -> None:
        await self.req("PUT", f"/lists/{quote(item['address'], safe='')}", params={"type": "block"}, json={
            "comment": item.get("comment") or "", "type": "block", "groups": groups,
            "enabled": item.get("enabled", True),
        })

    async def set_list_group(self, address: str, gid: int, member: bool) -> None:
        item = next((l for l in await self._raw_lists() if l.get("address") == address), None)
        if item is None:
            raise PiHoleError("Liste nicht gefunden")
        groups = set(item.get("groups") or [])
        groups = groups | {gid} if member else groups - {gid}
        await self._put_list(item, sorted(groups))

    async def add_list(self, address: str, comment: str, groups: list[int] | None = None) -> None:
        await self.req("POST", "/lists", params={"type": "block"},
                       json={"address": address, "comment": comment, "groups": groups or [0], "enabled": True})

    async def delete_list(self, address: str) -> None:
        await self.req("DELETE", f"/lists/{quote(address, safe='')}", params={"type": "block"})

    # --- Eigene Einträge (erlauben / blockieren) --------------------------------
    async def _raw_domains(self) -> list[dict]:
        return (await self.req("GET", "/domains")).get("domains", [])

    @staticmethod
    def _domain_path(d: dict) -> str:
        return f"/domains/{d['type']}/{d['kind']}/{quote(d['domain'], safe='')}"

    async def _put_domain(self, d: dict, groups: list[int]) -> None:
        await self.req("PUT", self._domain_path(d), json={
            "type": d["type"], "kind": d["kind"], "comment": d.get("comment") or "",
            "groups": groups, "enabled": d.get("enabled", True),
        })

    async def _delete_domain(self, d: dict) -> None:
        await self.req("DELETE", self._domain_path(d))

    async def domains(self) -> list[dict]:
        return [{"id": d.get("id"), "domain": d.get("domain", ""), "type": d.get("type"), "kind": d.get("kind"),
                 "comment": d.get("comment") or "", "groups": d.get("groups") or [], "enabled": d.get("enabled", True)}
                for d in await self._raw_domains()]

    async def add_domain(self, domain: str, type_: str, kind: str, groups: list[int], comment: str) -> None:
        """Eintrag anlegen oder, falls es ihn schon gibt, um die Gruppen erweitern."""
        existing = next((d for d in await self._raw_domains()
                         if d.get("domain") == domain and d.get("type") == type_ and d.get("kind") == kind), None)
        if existing:
            await self._put_domain(existing, sorted(set(existing.get("groups") or []) | set(groups)))
        else:
            await self.req("POST", f"/domains/{type_}/{kind}",
                           json={"domain": domain, "comment": comment, "groups": groups, "enabled": True})

    async def remove_domain(self, domain: str, type_: str, kind: str, gid: int | None) -> None:
        """Aus einer Gruppe nehmen; gehört der Eintrag danach zu keiner Gruppe mehr, wird er gelöscht."""
        d = next((d for d in await self._raw_domains()
                  if d.get("domain") == domain and d.get("type") == type_ and d.get("kind") == kind), None)
        if d is None:
            return
        rest = [g for g in (d.get("groups") or []) if g != gid] if gid is not None else []
        if rest:
            await self._put_domain(d, rest)
        else:
            await self._delete_domain(d)

    async def allow(self, domain: str) -> None:
        """Aus „Zuletzt blockiert“: gilt für alle Gruppen."""
        gids = [g["id"] for g in await self.groups()] or [0]
        await self.add_domain(domain, "allow", "exact", gids, "Über das Panel erlaubt")

    # --- Aktionen -------------------------------------------------------------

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
