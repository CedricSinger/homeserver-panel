"""Hilfsfunktionen: Prozesse starten, Jobs verwalten."""
import asyncio
import itertools
import time
from typing import Awaitable, Callable, Optional


async def run_cmd(args: list[str], timeout: float = 60, stdin: Optional[bytes] = None) -> tuple[int, str, str]:
    proc = await asyncio.create_subprocess_exec(
        *args,
        stdin=asyncio.subprocess.PIPE if stdin is not None else asyncio.subprocess.DEVNULL,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
    )
    try:
        out, err = await asyncio.wait_for(proc.communicate(stdin), timeout)
    except asyncio.TimeoutError:
        proc.kill()
        await proc.wait()
        return 124, "", f"Zeitüberschreitung nach {timeout:.0f} s"
    return proc.returncode or 0, out.decode(errors="replace"), err.decode(errors="replace")


class Job:
    def __init__(self, jid: str, title: str, kind: str) -> None:
        self.id = jid
        self.title = title
        self.kind = kind
        self.state = "running"
        self.lines: list[str] = []
        self.started = time.time()
        self.finished: Optional[float] = None
        self.result: Optional[str] = None

    def log(self, line: str) -> None:
        for part in line.rstrip("\n").split("\n"):
            self.lines.append(part)
        if len(self.lines) > 2000:
            self.lines = self.lines[-2000:]

    def to_dict(self) -> dict:
        return {
            "id": self.id, "title": self.title, "kind": self.kind, "state": self.state,
            "log": self.lines[-400:], "started": self.started, "finished": self.finished,
            "result": self.result,
        }


class JobManager:
    def __init__(self) -> None:
        self.jobs: dict[str, Job] = {}
        self._ids = itertools.count(1)

    def running(self, kind: str) -> Optional[Job]:
        for job in self.jobs.values():
            if job.kind == kind and job.state == "running":
                return job
        return None

    def start(self, title: str, kind: str, fn: Callable[[Job], Awaitable[Optional[str]]]) -> Job:
        existing = self.running(kind)
        if existing:
            return existing
        job = Job(f"{int(time.time())}-{next(self._ids)}", title, kind)
        self.jobs[job.id] = job
        # alte Jobs aufräumen
        if len(self.jobs) > 50:
            for old in sorted(self.jobs.values(), key=lambda j: j.started)[:-50]:
                if old.state != "running":
                    self.jobs.pop(old.id, None)

        async def runner() -> None:
            try:
                job.result = await fn(job)
                job.state = "ok"
            except Exception as exc:  # noqa: BLE001 – Fehler landen im Job-Log
                job.log(f"FEHLER: {exc}")
                job.state = "error"
            finally:
                job.finished = time.time()

        asyncio.create_task(runner())
        return job


async def stream_cmd(job: Job, args: list[str], timeout: float = 3600) -> int:
    """Startet einen Befehl und schreibt seine Ausgabe zeilenweise ins Job-Log."""
    job.log("$ " + " ".join(args))
    proc = await asyncio.create_subprocess_exec(
        *args, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.STDOUT
    )
    assert proc.stdout is not None

    async def pump() -> None:
        while True:
            raw = await proc.stdout.readline()
            if not raw:
                break
            job.log(raw.decode(errors="replace"))

    try:
        await asyncio.wait_for(pump(), timeout)
    except asyncio.TimeoutError:
        proc.kill()
        job.log("Zeitüberschreitung, Befehl abgebrochen")
    return await proc.wait()


jobs = JobManager()
