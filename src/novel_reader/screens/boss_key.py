"""Boss Key overlay screen disguising the reader as terminal developer logs."""

from __future__ import annotations

import random

from textual.app import ComposeResult
from textual.binding import Binding
from textual.screen import ModalScreen
from textual.widgets import RichLog


class BossKeyScreen(ModalScreen[None]):
    """Full-screen decoy terminal screen."""

    BINDINGS = [
        Binding("escape", "dismiss_boss", "返回閱讀", priority=True),
        Binding("f12", "dismiss_boss", "返回閱讀", priority=True),
        Binding("ctrl+b", "dismiss_boss", "返回閱讀", priority=True),
    ]

    def __init__(self, style: str = "pytest") -> None:
        super().__init__()
        self.style = style
        self._tick_count = 0

    def compose(self) -> ComposeResult:
        yield RichLog(id="boss-log", highlight=False, markup=True, wrap=True)

    def on_mount(self) -> None:
        log = self.query_one("#boss-log", RichLog)
        for line in self._initial_lines():
            log.write(line)
        self.set_interval(1.2, self._append_tick_line)

    def _initial_lines(self) -> list[str]:
        if self.style == "build":
            return [
                "[bold cyan]$ docker compose build --no-cache api-gateway[/]",
                "#1 [internal] load build definition from Dockerfile",
                "#2 [internal] load metadata for docker.io/library/python:3.12-slim",
                "#3 [stage-1 1/6] FROM docker.io/library/python:3.12-slim@sha256:9f2c8d...",
                "#4 [stage-1 2/6] WORKDIR /app",
                "#5 [stage-1 3/6] COPY pyproject.toml uv.lock ./",
                "[green]#6 [stage-1 4/6] RUN uv sync --frozen --no-dev (done in 4.82s)[/]",
                "#7 [stage-1 5/6] COPY src/ ./src/",
                "Building wheel for service-core (pyproject.toml)... done",
            ]
        if self.style == "server":
            return [
                "[bold green]INFO[/]:     Will watch for changes in these directories: ['/srv/app']",
                "[bold green]INFO[/]:     Uvicorn running on http://127.0.0.1:8080 (Press CTRL+C to quit)",
                "[bold green]INFO[/]:     Started reloader process [28412] using StatReload",
                "[bold green]INFO[/]:     Application startup complete.",
                'INFO:     127.0.0.1:53102 - "GET /api/v1/health HTTP/1.1" 200 OK',
                'INFO:     127.0.0.1:53108 - "POST /api/v1/auth/verify HTTP/1.1" 200 OK',
                'INFO:     127.0.0.1:53115 - "GET /api/v1/metrics/summary HTTP/1.1" 200 OK',
            ]
        # Default: pytest
        return [
            "[bold]$ uv run pytest -v --cov=core_service[/]",
            "============================= test session starts =============================",
            "platform win32 -- Python 3.12.13, pytest-8.3.4, pluggy-1.5.0",
            "cachedir: .pytest_cache",
            "rootdir: /workspace/core-service",
            "collected 142 items",
            "",
            "tests/unit/test_tokenizer.py::test_utf8_stream [green]PASSED[/]                 [  4%]",
            "tests/unit/test_scheduler.py::test_backoff_retry [green]PASSED[/]               [ 11%]",
            "tests/integration/test_cache.py::test_lru_eviction [green]PASSED[/]             [ 19%]",
            "tests/integration/test_pipeline.py::test_batch_flush [green]PASSED[/]           [ 26%]",
        ]

    def _append_tick_line(self) -> None:
        self._tick_count += 1
        log = self.query_one("#boss-log", RichLog)
        if self.style == "build":
            modules = ("auth_mw", "rate_limiter", "metrics_exporter", "db_pool", "grpc_stub")
            mod = modules[self._tick_count % len(modules)]
            ms = random.randint(120, 640)
            log.write(f"[dim]Compiling module {mod}.py -> bytecode cache ({ms}ms)...[/] [green]OK[/]")
        elif self.style == "server":
            endpoints = ("/api/v1/jobs", "/api/v1/users/me", "/api/v1/health", "/api/v1/events/stream")
            ep = endpoints[self._tick_count % len(endpoints)]
            port = 53200 + self._tick_count
            log.write(f'INFO:     127.0.0.1:{port} - "GET {ep} HTTP/1.1" 200 OK')
        else:
            tests = (
                "tests/unit/test_serializer.py::test_roundtrip",
                "tests/unit/test_validator.py::test_schema_bounds",
                "tests/integration/test_worker.py::test_graceful_shutdown",
                "tests/integration/test_storage.py::test_wal_checkpoint",
            )
            tname = tests[self._tick_count % len(tests)]
            pct = min(99, 28 + self._tick_count * 4)
            log.write(f"{tname} [green]PASSED[/] [{pct:3d}%]")

    def action_dismiss_boss(self) -> None:
        self.dismiss(None)
