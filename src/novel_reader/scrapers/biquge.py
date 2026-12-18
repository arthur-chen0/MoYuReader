"""Biquge-family (筆趣閣系) site adapter."""

from __future__ import annotations

import re
from urllib.parse import quote, urlparse

from bs4 import Tag

from novel_reader.cleaner import clean_chapter_text, clean_html_element
from novel_reader.models import ChapterContent, ChapterInfo, NovelInfo, SearchResult
from novel_reader.scrapers.base import (
    BaseSiteAdapter,
    HttpClient,
    ScraperError,
    make_soup,
    normalize_url,
)

BIQUGE_HOST_KEYWORDS = (
    "biquge",
    "bqg",
    "xbiquge",
    "biqg",
    "biqudu",
    "biqu520",
    "shuquge",
    "ibiquge",
    "ddyueshu",
    "biquzw",
    "bqgui",
)

CHAPTER_URL_RE = re.compile(r"/\d+(?:_\d+)?\.html?$", re.IGNORECASE)
NEXT_PAGE_TEXT_RE = re.compile(r"下一[頁页]")
NEXT_CHAPTER_TEXT_RE = re.compile(r"下一[章節节]")
PREV_CHAPTER_TEXT_RE = re.compile(r"上一[章節节]")
MULTIPAGE_HREF_RE = re.compile(r"(?:_\d+|/\d+)\.html?$", re.IGNORECASE)


class BiqugeAdapter(BaseSiteAdapter):
    """Adapter supporting Biquge-style sites and mirrors."""

    key = "biquge"
    name = "筆趣閣"
    domains = BIQUGE_HOST_KEYWORDS
    supports_search = True

    def __init__(self, base_url: str = "https://www.bqgui.cc") -> None:
        self.base_url = base_url.rstrip("/")

    def can_handle(self, url: str) -> bool:
        host = urlparse(url).netloc.lower()
        base_host = urlparse(self.base_url).netloc.lower()
        if base_host and base_host == host:
            return True
        return any(kw in host for kw in BIQUGE_HOST_KEYWORDS)

    def is_chapter_url(self, url: str) -> bool:
        path = urlparse(url).path
        return bool(CHAPTER_URL_RE.search(path)) and not path.lower().endswith("index.html")

    async def search(self, keyword: str, client: HttpClient) -> list[SearchResult]:
        encoded = quote(keyword.strip())
        search_candidates = [
            f"{self.base_url}/s?q={encoded}",
            f"{self.base_url}/search.php?q={encoded}",
        ]
        last_err: Exception | None = None
        for search_url in search_candidates:
            try:
                final_url, html = await client.get_html(search_url, referer=self.base_url)
                results = self._parse_search_results(final_url, html)
                if results:
                    return results
            except ScraperError as exc:
                last_err = exc
                continue
        if last_err:
            raise last_err
        return []

    def _parse_search_results(self, final_url: str, html: str) -> list[SearchResult]:
        soup = make_soup(html)
        results: list[SearchResult] = []

        # Layout 1: .bookbox / .result-item cards
        cards = soup.select(".bookbox, .result-item, .search-list li")
        for card in cards:
            link = (
                card.select_one("h4.bookname a")
                or card.select_one(".bookname a")
                or card.select_one("a.result-game-item-title-link")
                or card.find("a")
            )
            if not link:
                continue
            href = normalize_url(final_url, link.get("href"))
            if not href:
                continue
            title = link.get_text(strip=True)
            author_el = card.select_one(".author") or card.select_one(".result-game-item-info-tag")
            author = author_el.get_text(strip=True) if author_el else "未知"
            author = re.sub(r"^作者[:：]?\s*", "", author)
            latest_el = card.select_one(".update a") or card.select_one(".cat")
            latest = latest_el.get_text(strip=True) if latest_el else ""
            results.append(
                SearchResult(
                    title=title,
                    author=author,
                    url=href,
                    source=self.name,
                    latest_chapter=latest,
                )
            )

        if results:
            return results

        # Layout 2: table.grid rows
        for row in soup.select("table.grid tr")[1:]:
            cols = row.find_all("td")
            if len(cols) < 3:
                continue
            link = cols[0].find("a")
            if not link:
                continue
            href = normalize_url(final_url, link.get("href"))
            if not href:
                continue
            title = link.get_text(strip=True)
            latest = cols[1].get_text(strip=True)
            author = cols[2].get_text(strip=True)
            results.append(
                SearchResult(
                    title=title,
                    author=author,
                    url=href,
                    source=self.name,
                    latest_chapter=latest,
                )
            )
        return results

    async def fetch_novel(self, url: str, client: HttpClient) -> NovelInfo:
        final_url, html = await client.get_html(url, referer=self.base_url)
        soup = make_soup(html)

        title = self._extract_meta(soup, "og:novel:book_name") or self._extract_meta(soup, "og:title")
        if not title:
            h1 = soup.select_one("#info h1") or soup.select_one("h1")
            title = h1.get_text(strip=True) if h1 else "未命名小說"

        author = self._extract_meta(soup, "og:novel:author")
        if not author:
            for p in soup.select("#info p"):
                txt = p.get_text(" ", strip=True)
                m = re.search(r"作\s*者[:：]\s*(\S+)", txt)
                if m:
                    author = m.group(1)
                    break
        author = author or "未知"

        intro_el = soup.select_one("#intro") or soup.select_one(".intro")
        summary = intro_el.get_text(" ", strip=True) if intro_el else ""

        toc_container = (
            soup.select_one("#list dl")
            or soup.select_one(".listmain dl")
            or soup.select_one("#list")
            or soup.select_one(".listmain")
        )
        if not toc_container:
            raise ScraperError(f"找不到筆趣閣章節目錄容器：{final_url}")

        chapters = self._parse_toc_dl(toc_container, final_url)
        if not chapters:
            raise ScraperError(f"筆趣閣章節目錄為空：{final_url}")

        return NovelInfo(
            title=title,
            author=author,
            url=final_url,
            source=self.name,
            chapters=chapters,
            summary=summary,
        )

    @staticmethod
    def _extract_meta(soup: BeautifulSoup, prop: str) -> str:
        meta = soup.find("meta", attrs={"property": prop})
        if meta and meta.get("content"):
            return str(meta["content"]).strip()
        return ""

    @staticmethod
    def _parse_toc_dl(container: Tag, base_url: str) -> list[ChapterInfo]:
        """Parse <dl> TOC, skipping the leading 'latest chapters' <dt> block when two <dt> blocks exist."""
        dts = container.find_all("dt")
        dd_nodes: list[Tag] = []
        if len(dts) >= 2:
            # Take <dd> elements appearing after the second <dt>
            second_dt = dts[1]
            for sib in second_dt.find_next_siblings():
                if sib.name == "dd":
                    dd_nodes.append(sib)
                elif sib.name == "dt":
                    # Subsequent volume headers may follow; continue collecting dds
                    continue
        if not dd_nodes:
            dd_nodes = container.find_all("dd")
        if not dd_nodes:
            # Fallback to any links inside container
            links = container.find_all("a")
            return [
                ChapterInfo(index=idx, title=a.get_text(strip=True), url=u)
                for idx, (a, u) in enumerate(
                    (a, normalize_url(base_url, a.get("href"))) for a in links
                )
                if u and a.get_text(strip=True)
            ]

        chapters: list[ChapterInfo] = []
        seen_urls: set[str] = set()
        for dd in dd_nodes:
            link = dd.find("a")
            if not link:
                continue
            href = normalize_url(base_url, link.get("href"))
            if not href or href in seen_urls:
                continue
            seen_urls.add(href)
            ch_title = link.get_text(strip=True)
            if ch_title:
                chapters.append(ChapterInfo(index=len(chapters), title=ch_title, url=href))
        return chapters

    async def fetch_chapter(
        self,
        url: str,
        client: HttpClient,
        custom_ad_rules: list[str] | None = None,
    ) -> ChapterContent:
        all_paragraphs: list[str] = []
        curr_url = url
        visited: set[str] = set()
        first_title = ""
        first_prev: str | None = None
        final_next: str | None = None

        for page_num in range(5):
            if curr_url in visited:
                break
            visited.add(curr_url)

            final_url, html = await client.get_html(curr_url, referer=self.base_url)
            soup = make_soup(html)

            if page_num == 0:
                title_el = soup.select_one(".bookname h1") or soup.select_one("h1")
                first_title = title_el.get_text(strip=True) if title_el else "無題"

            content_el = (
                soup.select_one("#content")
                or soup.select_one("#chaptercontent")
                or soup.select_one("#booktxt")
                or soup.select_one("#BookText")
                or soup.select_one(".content")
            )
            if not content_el:
                if page_num == 0:
                    raise ScraperError(f"找不到筆趣閣章節正文：{final_url}")
                break

            raw_text = clean_html_element(content_el)
            page_paras = clean_chapter_text(
                raw_text,
                chapter_title=first_title,
                custom_patterns=custom_ad_rules,
            )
            all_paragraphs.extend(page_paras)

            prev_url, next_url, next_is_subpage = self._extract_nav_links(soup, final_url)
            if page_num == 0:
                first_prev = prev_url
            final_next = next_url

            if next_is_subpage and next_url and next_url not in visited:
                curr_url = next_url
                continue
            break

        return ChapterContent(
            title=first_title,
            url=url,
            paragraphs=all_paragraphs,
            prev_url=first_prev,
            next_url=final_next,
        )

    @staticmethod
    def _extract_nav_links(soup: BeautifulSoup, base_url: str) -> tuple[str | None, str | None, bool]:
        prev_url: str | None = None
        next_url: str | None = None
        next_is_subpage = False

        nav_links = soup.select(".bottem1 a, .bottem2 a, .page_chapter a, .section-opt a, a")
        for link in nav_links:
            text = link.get_text(strip=True)
            href = normalize_url(base_url, link.get("href"))
            if not href:
                continue
            if prev_url is None and PREV_CHAPTER_TEXT_RE.search(text):
                prev_url = href
            elif NEXT_PAGE_TEXT_RE.search(text) and MULTIPAGE_HREF_RE.search(href):
                next_url = href
                next_is_subpage = True
                break
            elif next_url is None and NEXT_CHAPTER_TEXT_RE.search(text):
                next_url = href

        return prev_url, next_url, next_is_subpage
