"""Base scraper abstractions, HTTP client, encoding detection, and anti-bot checks."""

from __future__ import annotations

import asyncio
import re
from abc import ABC, abstractmethod
from urllib.parse import urljoin

import httpx
from bs4 import BeautifulSoup

from novel_reader.models import ChapterContent, NovelInfo, SearchResult


class ScraperError(Exception):
    """Raised when scraping or parsing a novel site fails."""


class AntiBotError(ScraperError):
    """Raised when a site presents a CAPTCHA or anti-bot verification challenge."""


DEFAULT_HEADERS: dict[str, str] = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) "
        "Chrome/131.0.0.0 Safari/537.36"
    ),
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "zh-TW,zh;q=0.9,zh-CN;q=0.8,en;q=0.7",
}

CHARSET_HEADER_RE = re.compile(r"charset=([a-zA-Z0-9_\-]+)", re.IGNORECASE)
CHARSET_META_RE = re.compile(
    rb"<meta[^>]+charset\s*=\s*[\"']?\s*([a-zA-Z0-9_\-]+)",
    re.IGNORECASE,
)

ANTIBOT_MARKERS = (
    "cf-browser-verification",
    "challenges.cloudflare.com",
    "just a moment...",
    "checking your browser before accessing",
    "g-recaptcha",
    "hcaptcha.com",
    "cf-turnstile",
)


def _normalize_encoding_name(enc: str) -> str:
    low = enc.strip().lower()
    if low in ("gb2312", "gbk", "x-gbk", "cp936"):
        return "gb18030"
    if low in ("big5-hkscs", "x-big5"):
        return "big5"
    if low in ("utf8", "utf-8"):
        return "utf-8"
    return low


def detect_and_decode(content: bytes, content_type: str = "") -> str:
    """Detect HTML byte encoding from headers, meta tags, or fallback heuristics."""
    candidates: list[str] = []

    if content_type:
        m = CHARSET_HEADER_RE.search(content_type)
        if m:
            candidates.append(_normalize_encoding_name(m.group(1)))

    head = content[:4096]
    m_meta = CHARSET_META_RE.search(head)
    if m_meta:
        try:
            candidates.append(_normalize_encoding_name(m_meta.group(1).decode("ascii")))
        except UnicodeDecodeError:
            pass

    for fallback in ("utf-8", "gb18030", "big5"):
        if fallback not in candidates:
            candidates.append(fallback)

    for enc in candidates:
        try:
            return content.decode(enc)
        except (UnicodeDecodeError, LookupError):
            continue

    return content.decode("utf-8", errors="replace")


def is_antibot_page(status_code: int, html: str) -> bool:
    """Check whether an HTTP response is an anti-bot or CAPTCHA challenge page."""
    low = html[:8192].lower()
    if any(marker in low for marker in ANTIBOT_MARKERS):
        return True
    if status_code in (403, 503) and ("cloudflare" in low or "verify you are human" in low):
        return True
    return False


def make_soup(html: str) -> BeautifulSoup:
    """Parse HTML string using the pure-Python html.parser backend."""
    return BeautifulSoup(html, "html.parser")


def normalize_url(base_url: str, href: str | None) -> str | None:
    """Resolve relative or protocol-relative URLs cleanly."""
    if not href:
        return None
    cleaned = href.strip()
    if not cleaned or cleaned.startswith(("#", "javascript:", "mailto:")):
        return None
    if cleaned.startswith("//"):
        return "https:" + cleaned
    return urljoin(base_url, cleaned)


class HttpClient:
    """Shared async HTTP client with retry and encoding detection."""

    def __init__(self, timeout: float = 15.0, transport: httpx.AsyncBaseTransport | None = None) -> None:
        self._client = httpx.AsyncClient(
            headers=DEFAULT_HEADERS,
            follow_redirects=True,
            timeout=timeout,
            transport=transport,
        )

    async def aclose(self) -> None:
        await self._client.aclose()

    async def __aenter__(self) -> HttpClient:
        return self

    async def __aexit__(self, *args: object) -> None:
        await self.aclose()

    async def get_html(self, url: str, referer: str | None = None) -> tuple[str, str]:
        """Fetch URL and return (final_url, decoded_html)."""
        headers = {"Referer": referer} if referer else {}
        last_exc: Exception | None = None

        for attempt in range(3):
            try:
                resp = await self._client.get(url, headers=headers)
                html = detect_and_decode(resp.content, resp.headers.get("content-type", ""))
                if is_antibot_page(resp.status_code, html):
                    raise AntiBotError(
                        f"網站啟用了反爬蟲 / 人工驗證 ({resp.status_code})，無法自動爬取：{url}"
                    )
                if resp.status_code >= 500 and attempt < 2:
                    await asyncio.sleep(0.4 * (attempt + 1))
                    continue
                if resp.status_code >= 400:
                    raise ScraperError(f"HTTP {resp.status_code} 讀取失敗：{url}")
                return str(resp.url), html
            except AntiBotError:
                raise
            except (httpx.TimeoutException, httpx.TransportError) as exc:
                last_exc = exc
                if attempt < 2:
                    await asyncio.sleep(0.4 * (attempt + 1))
                    continue
                raise ScraperError(f"連線逾時或網路錯誤 ({exc})：{url}") from exc

        raise ScraperError(f"無法連線至 {url}: {last_exc}")


class BaseSiteAdapter(ABC):
    """Abstract base class for novel site adapters."""

    key: str = ""
    name: str = ""
    domains: tuple[str, ...] = ()
    supports_search: bool = False

    def can_handle(self, url: str) -> bool:
        """Return True if this adapter matches the given URL."""
        low = url.lower()
        return any(domain in low for domain in self.domains)

    def is_chapter_url(self, url: str) -> bool:
        """Return True if the URL points directly to a chapter rather than a TOC."""
        return False

    async def search(self, keyword: str, client: HttpClient) -> list[SearchResult]:
        """Search novels by keyword. Optional for non-searchable adapters."""
        return []

    @abstractmethod
    async def fetch_novel(self, url: str, client: HttpClient) -> NovelInfo:
        """Fetch novel metadata and ordered table of contents."""

    @abstractmethod
    async def fetch_chapter(
        self,
        url: str,
        client: HttpClient,
        custom_ad_rules: list[str] | None = None,
    ) -> ChapterContent:
        """Fetch and clean a single chapter's text and navigation links."""
