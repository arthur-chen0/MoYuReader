"""Command-line entry point for novel-reader."""

from __future__ import annotations

import argparse
from collections.abc import Sequence

from novel_reader import __version__
from novel_reader.app import NovelReaderApp


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="novel-reader",
        description="終端機中文小說閱讀器：支援多站爬取、廣告剔除、中文排版與老闆鍵。",
    )
    parser.add_argument(
        "url",
        nargs="?",
        help="直接開啟指定的小說目錄或章節網址",
    )
    parser.add_argument(
        "-s",
        "--search",
        metavar="KEYWORD",
        help="啟動時直接搜尋指定小說關鍵字",
    )
    parser.add_argument(
        "--demo",
        action="store_true",
        help="載入內建離線示範小說（含去廣告與排版展示）",
    )
    parser.add_argument(
        "-v",
        "--version",
        action="version",
        version=f"%(prog)s {__version__}",
    )
    return parser


def main(argv: Sequence[str] | None = None) -> None:
    parser = build_parser()
    args = parser.parse_args(argv)
    app = NovelReaderApp(
        url=args.url,
        search_query=args.search,
        demo=args.demo,
    )
    app.run()


if __name__ == "__main__":
    main()
