"""Console-free launcher for the Claude-styled desktop reader using .venv packages."""

from __future__ import annotations

import os
import site
import sys
from pathlib import Path


def _bootstrap_venv_and_run() -> None:
    root = Path(__file__).resolve().parent
    venv_dir = root / ".venv"
    site_packages = venv_dir / "Lib" / "site-packages"
    src_dir = root / "src"

    if str(src_dir) not in sys.path:
        sys.path.insert(0, str(src_dir))
    if site_packages.is_dir():
        site.addsitedir(str(site_packages))

    scripts_dir = venv_dir / "Scripts"
    if scripts_dir.is_dir():
        os.environ["PATH"] = str(scripts_dir) + os.pathsep + os.environ.get("PATH", "")
    os.environ["VIRTUAL_ENV"] = str(venv_dir)

    if sys.stdout is None:
        sys.stdout = open(os.devnull, "w", encoding="utf-8")
    if sys.stderr is None:
        sys.stderr = open(os.devnull, "w", encoding="utf-8")

    from novel_reader.desktop.main import main

    main()


if __name__ == "__main__":
    _bootstrap_venv_and_run()
