"""Build standalone Windows MoYuReader.exe, zip bundle, and SHA256SUMS.txt."""

from __future__ import annotations

import hashlib
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DIST_DIR = ROOT / "dist"
BUILD_DIR = ROOT / "build"
ENTRY = ROOT / "src" / "novel_reader" / "desktop" / "main.py"
UI_SRC = ROOT / "src" / "novel_reader" / "desktop" / "ui"


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def main() -> None:
    if BUILD_DIR.exists():
        shutil.rmtree(BUILD_DIR)
    DIST_DIR.mkdir(parents=True, exist_ok=True)

    add_data_sep = ";" if sys.platform == "win32" else ":"
    cmd = [
        sys.executable,
        "-m",
        "PyInstaller",
        "--noconfirm",
        "--clean",
        "--onefile",
        "--noconsole",
        "--name",
        "MoYuReader",
        "--paths",
        str(ROOT / "src"),
        "--add-data",
        f"{UI_SRC}{add_data_sep}novel_reader/desktop/ui",
        "--collect-data",
        "opencc",
        "--collect-submodules",
        "webview",
        "--hidden-import",
        "clr_loader",
        "--hidden-import",
        "pythonnet",
        str(ENTRY),
    ]
    print("Running:", " ".join(cmd))
    subprocess.run(cmd, cwd=ROOT, check=True)

    exe_name = "MoYuReader.exe" if sys.platform == "win32" else "MoYuReader"
    exe_path = DIST_DIR / exe_name
    if not exe_path.exists():
        raise FileNotFoundError(f"Expected built executable not found: {exe_path}")

    zip_path = DIST_DIR / "MoYuReader-windows-x64.zip"
    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.write(exe_path, arcname=exe_name)
        readme = ROOT / "README.md"
        if readme.exists():
            zf.write(readme, arcname="README.md")

    sums_path = DIST_DIR / "SHA256SUMS.txt"
    lines = [
        f"{sha256_file(exe_path)}  {exe_path.name}",
        f"{sha256_file(zip_path)}  {zip_path.name}",
    ]
    sums_path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print("Artifacts ready:")
    for line in lines:
        print(" ", line)


if __name__ == "__main__":
    main()
