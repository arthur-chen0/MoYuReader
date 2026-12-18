"""Scraper registry routing URLs and running concurrent searches."""

from __future__ import annotations

import asyncio

from novel_reader.models import SearchResult
from novel_reader.scrapers.base import BaseSiteAdapter, HttpClient
from novel_reader.scrapers.biquge import BiqugeAdapter
from novel_reader.scrapers.czbooks import CZBooksAdapter
from novel_reader.scrapers.generic import GenericAdapter
from novel_reader.scrapers.novel543 import Novel543Adapter
from novel_reader.scrapers.piaotia import PiaotiaAdapter


class ScraperRegistry:
    """Routes novel/chapter URLs to matching site adapters and aggregates search."""

    def __init__(self, biquge_base_url: str = "https://www.bqgui.cc") -> None:
        self.biquge = BiqugeAdapter(base_url=biquge_base_url)
        self.adapters: list[BaseSiteAdapter] = [
            Novel543Adapter(),
            CZBooksAdapter(),
            PiaotiaAdapter(),
            self.biquge,
            GenericAdapter(),
        ]

    def update_biquge_base_url(self, base_url: str) -> None:
        self.biquge.base_url = base_url.rstrip("/")

    def get_adapter(self, url: str) -> BaseSiteAdapter:
        """Return the highest-priority adapter that handles the given URL."""
        for adapter in self.adapters:
            if adapter.can_handle(url):
                return adapter
        return self.adapters[-1]

    async def search_all(
        self,
        keyword: str,
        client: HttpClient,
    ) -> tuple[list[SearchResult], list[str]]:
        """Search all searchable adapters concurrently, returning results and error notices."""
        searchable = [a for a in self.adapters if a.supports_search]
        tasks = [a.search(keyword, client) for a in searchable]
        outcomes = await asyncio.gather(*tasks, return_exceptions=True)

        results: list[SearchResult] = []
        errors: list[str] = []
        for adapter, outcome in zip(searchable, outcomes):
            if isinstance(outcome, Exception):
                errors.append(f"{adapter.name}：{outcome}")
            else:
                results.extend(outcome)
        return results, errors
