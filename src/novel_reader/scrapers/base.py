"""Base scraper abstractions, HTTP client, encoding detection, and anti-bot checks."""

from __future__ import annotations

import asyncio
import random
import re
import threading
import time
from abc import ABC, abstractmethod
from urllib.parse import urljoin, urlparse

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
    "Accept": (
        "text/html,application/xhtml+xml,application/xml;q=0.9,"
        "image/avif,image/webp,*/*;q=0.8"
    ),
    "Accept-Language": "zh-TW,zh;q=0.9,zh-CN;q=0.8,en;q=0.7",
    "Upgrade-Insecure-Requests": "1",
    "Sec-Fetch-Dest": "document",
    "Sec-Fetch-Mode": "navigate",
    "Sec-Fetch-User": "?1",
    "Sec-CH-UA": '"Google Chrome";v="131", "Chromium";v="131", "Not_A Brand";v="24"',
    "Sec-CH-UA-Mobile": "?0",
    "Sec-CH-UA-Platform": '"Windows"',
}

_HOST_LOCK = threading.Lock()
_HOST_NEXT_ALLOWED: dict[str, float] = {}


async def _wait_host_slot(url: str, min_interval: float) -> None:
    """Serialize requests to the same host with a polite minimum interval + jitter."""
    if min_interval <= 0:
        return
    host = (urlparse(url).hostname or "").lower()
    if not host:
        return
    with _HOST_LOCK:
        now = time.monotonic()
        next_ok = _HOST_NEXT_ALLOWED.get(host, 0.0)
        wait_for = max(0.0, next_ok - now)
        spacing = min_interval + random.uniform(0.1, 0.55)
        _HOST_NEXT_ALLOWED[host] = max(now, next_ok) + spacing
    if wait_for > 0:
        await asyncio.sleep(wait_for)


def _sec_fetch_site(url: str, referer: str | None) -> str:
    if not referer:
        return "none"
    u_host = (urlparse(url).hostname or "").lower()
    r_host = (urlparse(referer).hostname or "").lower()
    if u_host and r_host and u_host == r_host:
        return "same-origin"
    return "cross-site"


def _parse_retry_after(value: str | None, attempt: int) -> float:
    if value:
        try:
            secs = float(value.strip())
            return max(1.0, min(60.0, secs))
        except ValueError:
            pass
    return min(60.0, 2.5 * (attempt + 1))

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
    """Shared async HTTP client with session cookies, polite spacing, retry, and encoding detection."""

    def __init__(
        self,
        timeout: float = 15.0,
        transport: httpx.AsyncBaseTransport | None = None,
        cookies: httpx.Cookies | None = None,
        min_interval: float = 0.9,
    ) -> None:
        self._has_mock_transport = transport is not None
        self._min_interval = 0.0 if self._has_mock_transport else max(0.0, float(min_interval))
        self._client = httpx.AsyncClient(
            headers=DEFAULT_HEADERS,
            cookies=cookies,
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
        headers: dict[str, str] = {"Sec-Fetch-Site": _sec_fetch_site(url, referer)}
        if referer:
            headers["Referer"] = referer
        last_exc: Exception | None = None

        for attempt in range(3):
            await _wait_host_slot(url, self._min_interval)
            try:
                resp = await self._client.get(url, headers=headers)
                html = detect_and_decode(resp.content, resp.headers.get("content-type", ""))
                if is_antibot_page(resp.status_code, html):
                    raise AntiBotError(
                        f"網站啟用了反爬蟲 / 人工驗證 ({resp.status_code})，無法自動爬取：{url}"
                    )
                if resp.status_code == 429 and attempt < 2:
                    if not self._has_mock_transport:
                        await asyncio.sleep(_parse_retry_after(resp.headers.get("retry-after"), attempt))
                    continue
                if resp.status_code >= 500 and attempt < 2:
                    if not self._has_mock_transport:
                        await asyncio.sleep(0.6 * (attempt + 1))
                    continue
                if resp.status_code >= 400:
                    raise ScraperError(f"HTTP {resp.status_code} 讀取失敗：{url}")
                return str(resp.url), html
            except AntiBotError:
                raise
            except (httpx.TimeoutException, httpx.TransportError) as exc:
                last_exc = exc
                if attempt < 2:
                    if not self._has_mock_transport:
                        await asyncio.sleep(0.6 * (attempt + 1))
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
