"""Desktop window entry point for the Claude-styled novel reader application."""

from __future__ import annotations

import argparse
import ctypes
import os
import sys
import traceback
from collections.abc import Sequence
from pathlib import Path

from novel_reader import __version__
from novel_reader.desktop.api import DesktopApi
from novel_reader.storage import get_data_dir


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="novel-reader-app",
        description="仿 Claude 桌面介面的中文小說閱讀器應用程式（所有功能集中於左側欄）。",
    )
    parser.add_argument(
        "url",
        nargs="?",
        help="啟動時直接開啟指定的小說目錄或章節網址",
    )
    parser.add_argument(
        "--demo",
        action="store_true",
        help="載入內建離線示範小說",
    )
    parser.add_argument(
        "-v",
        "--version",
        action="version",
        version=f"%(prog)s {__version__}",
    )
    return parser


def _resolve_ui_index() -> Path:
    """Resolve desktop UI index.html for both source and PyInstaller frozen builds."""
    if getattr(sys, "frozen", False):
        meipass = getattr(sys, "_MEIPASS", None)
        if meipass:
            frozen_index = Path(meipass) / "novel_reader" / "desktop" / "ui" / "index.html"
            if frozen_index.exists():
                return frozen_index
    return Path(__file__).resolve().parent / "ui" / "index.html"


def _show_error_dialog(message: str) -> None:
    if sys.platform == "win32":
        try:
            ctypes.windll.user32.MessageBoxW(None, message, "Novel Reader 啟動失敗", 0x10)
        except Exception:
            pass


def main(argv: Sequence[str] | None = None) -> None:
    parser = build_parser()
    args = parser.parse_args(argv)

    is_gui_proc = (
        getattr(sys, "frozen", False)
        or sys.stderr is None
        or "pythonw.exe" in sys.executable.lower()
    )
    if sys.stdout is None:
        sys.stdout = open(os.devnull, "w", encoding="utf-8")
    if sys.stderr is None:
        sys.stderr = open(os.devnull, "w", encoding="utf-8")

    try:
        import webview

        api = DesktopApi(initial_url=args.url, demo=args.demo)
        ui_index = _resolve_ui_index()

        win = webview.create_window(
            "Claude",
            url=ui_index.as_uri(),
            js_api=api,
            width=1280,
            height=820,
            min_size=(880, 560),
            frameless=True,
            easy_drag=False,
            resizable=True,
            shadow=True,
            text_select=True,
            background_color="#1f1f1e",
            on_top=False,
        )
        api._set_window(win)
        try:
            webview.start(gui="edgechromium")
        except Exception:
            webview.start()
    except Exception:
        log_path = get_data_dir() / "desktop_error.log"
        tb = traceback.format_exc()
        try:
            log_path.write_text(tb, encoding="utf-8")
        except OSError:
            pass

        if is_gui_proc:
            _show_error_dialog(f"應用程式啟動失敗，錯誤紀錄已儲存至：\n{log_path}\n\n{tb[-600:]}")
            sys.exit(1)
        raise


if __name__ == "__main__":
    main()
