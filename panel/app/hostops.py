"""Zugriff auf den Pi selbst: per SSH (Produktion) oder lokal (Test).

Für Aktionen ruft das Panel ausschließlich den root-eigenen Helper
/usr/local/sbin/homeserver-helper über sudo auf. Das Terminal öffnet
eine normale Shell als der eingestellte SSH-Benutzer.
"""
import asyncio
import json
import os
import time
from pathlib import Path
from typing import Optional

import asyncssh

from . import settings
from .util import Job, run_cmd

SSH_DIR = settings.DATA_DIR / "ssh"
KEY_PATH = SSH_DIR / "id_ed25519"
KNOWN_HOSTS = SSH_DIR / "known_hosts"


def ensure_key() -> str:
    """Legt beim ersten Start ein eigenes SSH-Schlüsselpaar an und gibt den öffentlichen Schlüssel zurück."""
    SSH_DIR.mkdir(parents=True, exist_ok=True)
    if not KEY_PATH.exists():
        key = asyncssh.generate_private_key("ssh-ed25519", comment="homeserver-panel")
        key.write_private_key(str(KEY_PATH))
        key.write_public_key(str(KEY_PATH) + ".pub")
        os.chmod(KEY_PATH, 0o600)
    return Path(str(KEY_PATH) + ".pub").read_text().strip()


class Host:
    def __init__(self) -> None:
        self._conn: Optional[asyncssh.SSHClientConnection] = None
        self._lock = asyncio.Lock()
        self._cache: dict[str, tuple[float, object]] = {}
        self._gen: dict[str, int] = {}
        self.last_error: Optional[str] = None

    @staticmethod
    def config_error() -> Optional[str]:
        if settings.HOST_MODE != "local" and not settings.HOST_SSH_USER:
            return ('SSH-Benutzer unbekannt: im panel-Block der docker-compose.yml fehlt HOST_SSH_USER '
                    '(z. B. HOST_SSH_USER: "${HOST_USER}" mit HOST_USER=dein-benutzer in der .env). '
                    "Danach das Panel neu erstellen: docker compose up -d panel")
        return None

    async def _connect(self) -> asyncssh.SSHClientConnection:
        if (msg := self.config_error()):
            raise RuntimeError(msg)
        known = str(KNOWN_HOSTS) if KNOWN_HOSTS.exists() else None
        conn = await asyncssh.connect(
            settings.HOST_SSH_HOST,
            port=settings.HOST_SSH_PORT,
            username=settings.HOST_SSH_USER,
            client_keys=[str(KEY_PATH)],
            known_hosts=known,
            connect_timeout=8,
            keepalive_interval=30,
        )
        if known is None:
            # Erster Kontakt: Hostschlüssel merken (trust on first use)
            host_key = conn.get_server_host_key()
            if host_key is not None:
                line = host_key.export_public_key("openssh").decode().strip()
                name = settings.HOST_SSH_HOST if settings.HOST_SSH_PORT == 22 else f"[{settings.HOST_SSH_HOST}]:{settings.HOST_SSH_PORT}"
                KNOWN_HOSTS.write_text(f"{name} {line}\n")
        return conn

    async def conn(self) -> asyncssh.SSHClientConnection:
        async with self._lock:
            if self._conn is None or self._conn.is_closed():
                self._conn = await self._connect()
            return self._conn

    async def run(self, command: str, timeout: float = 60) -> tuple[int, str, str]:
        if settings.HOST_MODE == "local":
            return await run_cmd(["bash", "-c", command], timeout=timeout)
        if (msg := self.config_error()):
            self.last_error = msg
            return 255, "", msg
        for attempt in (1, 2):
            try:
                c = await self.conn()
                res = await asyncio.wait_for(c.run(command, check=False), timeout)
                self.last_error = None
                return res.exit_status or 0, str(res.stdout or ""), str(res.stderr or "")
            except (OSError, asyncssh.Error, asyncio.TimeoutError) as exc:
                self.last_error = f"SSH zum Pi fehlgeschlagen: {exc}"
                self._conn = None
                if attempt == 2:
                    return 255, "", self.last_error
        return 255, "", "unbekannt"

    def helper_cmd(self, sub: str) -> str:
        if settings.HOST_MODE == "local":
            return f"{settings.HELPER} {sub}"
        return f"sudo -n {settings.HELPER} {sub}"

    async def helper(self, sub: str, timeout: float = 60) -> tuple[int, str, str]:
        return await self.run(self.helper_cmd(sub), timeout=timeout)

    async def helper_json(self, sub: str, ttl: float = 0, timeout: float = 60):
        now = time.time()
        if ttl and sub in self._cache and now - self._cache[sub][0] < ttl:
            return self._cache[sub][1]
        gen = self._gen.get(sub, 0)
        rc, out, err = await self.helper(sub, timeout=timeout)
        if rc != 0:
            raise RuntimeError((err or out or f"Exit-Code {rc}").strip()[:400])
        data = json.loads(out)
        # Wurde der Cache währenddessen verworfen (z. B. nach Systemupdates), ist diese Antwort
        # womöglich veraltet: zurückgeben, aber nicht speichern
        if self._gen.get(sub, 0) == gen:
            self._cache[sub] = (now, data)
        return data

    def invalidate(self, sub: str) -> None:
        self._cache.pop(sub, None)
        self._gen[sub] = self._gen.get(sub, 0) + 1

    async def helper_stream(self, job: Job, sub: str, timeout: float = 3600) -> int:
        """Helper-Befehl ausführen und Ausgabe live ins Job-Log schreiben."""
        return await self.stream(job, self.helper_cmd(sub), timeout=timeout)

    async def stream(self, job: Job, command: str, timeout: float = 3600, label: str | None = None) -> int:
        """Befehl als SSH-Benutzer auf dem Host ausführen und Ausgabe live ins Job-Log schreiben."""
        job.log(f"$ {label or command}")
        if settings.HOST_MODE == "local":
            proc = await asyncio.create_subprocess_exec(
                "bash", "-c", command, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.STDOUT
            )
            assert proc.stdout is not None
            async for raw in proc.stdout:
                job.log(raw.decode(errors="replace"))
            return await proc.wait()
        c = await self.conn()
        async with c.create_process(command, stderr=asyncssh.STDOUT) as proc:
            async def pump() -> None:
                async for line in proc.stdout:
                    job.log(line)
            await asyncio.wait_for(pump(), timeout)
            await proc.wait()
            return proc.exit_status or 0


host = Host()


# ---------------------------------------------------------------------------
# Terminal
# ---------------------------------------------------------------------------
class TerminalSession:
    """Interaktive Shell auf dem Pi, verbunden mit einem WebSocket."""

    def __init__(self, cols: int, rows: int) -> None:
        self.cols, self.rows = cols, rows
        self._conn = None
        self._proc = None
        self._local = None
        self._master_fd = None

    async def start(self) -> None:
        if settings.HOST_MODE == "local":
            import pty
            import fcntl
            import struct
            import termios

            master, slave = pty.openpty()
            fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack("HHHH", self.rows, self.cols, 0, 0))
            self._local = await asyncio.create_subprocess_exec(
                "bash", "-l", stdin=slave, stdout=slave, stderr=slave, start_new_session=True,
                env={**os.environ, "TERM": "xterm-256color"},
            )
            os.close(slave)
            self._master_fd = master
            os.set_blocking(master, False)
            return
        self._conn = await host._connect()
        self._proc = await self._conn.create_process(
            term_type="xterm-256color", term_size=(self.cols, self.rows), encoding=None
        )

    async def read(self) -> bytes:
        if self._master_fd is not None:
            fd = self._master_fd
            loop = asyncio.get_running_loop()
            fut = loop.create_future()

            def ready() -> None:
                if not fut.done():
                    fut.set_result(None)

            loop.add_reader(fd, ready)
            try:
                await fut
            finally:
                if self._master_fd == fd:
                    loop.remove_reader(fd)
            try:
                return os.read(fd, 65536)
            except OSError:
                return b""
        assert self._proc is not None
        return await self._proc.stdout.read(65536)

    def write(self, data: bytes) -> None:
        if self._master_fd is not None:
            os.write(self._master_fd, data)
        elif self._proc is not None:
            self._proc.stdin.write(data)

    def resize(self, cols: int, rows: int) -> None:
        self.cols, self.rows = cols, rows
        if self._master_fd is not None:
            import fcntl
            import struct
            import termios
            fcntl.ioctl(self._master_fd, termios.TIOCSWINSZ, struct.pack("HHHH", rows, cols, 0, 0))
        elif self._proc is not None:
            self._proc.change_terminal_size(cols, rows)

    async def close(self) -> None:
        if self._local is not None:
            try:
                self._local.kill()
            except ProcessLookupError:
                pass
            if self._master_fd is not None:
                fd, self._master_fd = self._master_fd, None
                asyncio.get_running_loop().remove_reader(fd)  # erst abmelden, dann schließen
                os.close(fd)
        if self._proc is not None:
            self._proc.close()
        if self._conn is not None:
            self._conn.close()
