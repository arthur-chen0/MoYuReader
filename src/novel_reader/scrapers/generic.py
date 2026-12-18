"""Generic heuristic novel scraper for arbitrary novel URLs."""

from __future__ import annotations

import re
from urllib.parse import urlparse

from bs4 import BeautifulSoup, Tag

from novel_reader.cleaner import clean_chapter_text, clean_html_element
from novel_reader.models import ChapterContent, ChapterInfo, NovelInfo
from novel_reader.scrapers.base import (
    BaseSiteAdapter,
    HttpClient,
    ScraperError,
    make_soup,
    normalize_url,
)

CONTENT_SELECTORS = (
    "#content",
    "#chaptercontent",
    "#TextContent",
    "#booktxt",
    "#BookText",
    ".read-content",
    ".chapter-content",
    ".txtnav",
    "article",
    "main",
    ".content",
)

CHAPTER_TITLE_RE = re.compile(r"(?:第\s*[0-9零一二三四五六七八九十百千萬兩]+\s*[章回節节卷話话]|Chapter\s+\d+)", re.IGNORECASE)
PREV_LINK_RE = re.compile(r"(?:上一[章節节]|Prev(?:ious)?)", re.IGNORECASE)
NEXT_LINK_RE = re.compile(r"(?:下一[章節节]|Next)", re.IGNORECASE)
NEXT_SUBPAGE_RE = re.compile(r"下一[頁页]")
CJK_RE = re.compile(r"[\u4e00-\u9fff]")


class GenericAdapter(BaseSiteAdapter):
    """Fallback heuristic adapter that extracts TOC or chapter text from any site."""

    key = "generic"
    name = "通用網址解析"
    domains = ()
    supports_search = False

    def can_handle(self, url: str) -> bool:
        return True

    async def fetch_novel(self, url: str, client: HttpClient) -> NovelInfo:
        final_url, html = await client.get_html(url)
        soup = make_soup(html)

        title = self._extract_book_title(soup)
        author = self._extract_author(soup)
        chapters = self._extract_toc_chapters(soup, final_url)

        if not chapters:
            # Treat as a single direct-chapter novel entry
            chapter = self._parse_chapter_soup(soup, final_url)
            if not chapter.paragraphs:
                raise ScraperError(f"無法從該網址解析目錄或章節正文：{final_url}")
            chapters = [ChapterInfo(index=0, title=chapter.title or title, url=final_url)]

        return NovelInfo(
            title=title,
            author=author,
            url=final_url,
            source=self.name,
            chapters=chapters,
        )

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

        for page_idx in range(5):
            if curr_url in visited:
                break
            visited.add(curr_url)
            final_url, html = await client.get_html(curr_url)
            soup = make_soup(html)
            parsed = self._parse_chapter_soup(soup, final_url, custom_ad_rules=custom_ad_rules)

            if page_idx == 0:
                first_title = parsed.title
                first_prev = parsed.prev_url
                if not parsed.paragraphs:
                    raise ScraperError(f"無法從網頁擷取正文內容：{final_url}")

            all_paragraphs.extend(parsed.paragraphs)
            final_next = parsed.next_url

            next_subpage = self._find_next_subpage(soup, final_url)
            if next_subpage and next_subpage not in visited:
                curr_url = next_subpage
                final_next = parsed.next_url or next_subpage
                continue
            break

        return ChapterContent(
            title=first_title,
            url=url,
            paragraphs=all_paragraphs,
            prev_url=first_prev,
            next_url=final_next,
        )

    def _parse_chapter_soup(
        self,
        soup: BeautifulSoup,
        final_url: str,
        custom_ad_rules: list[str] | None = None,
    ) -> ChapterContent:
        h1 = soup.select_one("h1")
        title = h1.get_text(strip=True) if h1 else ""
        if not title and soup.title:
            title = soup.title.get_text(strip=True).split("_")[0].split("-")[0].strip()
        title = title or "無題"

        best_el = self._find_content_element(soup)
        paragraphs: list[str] = []
        if best_el is not None:
            raw_text = clean_html_element(best_el)
            paragraphs = clean_chapter_text(raw_text, chapter_title=title, custom_patterns=custom_ad_rules)

        prev_url: str | None = None
        next_url: str | None = None
        for a in soup.find_all("a", href=True):
            txt = a.get_text(strip=True)
            href = normalize_url(final_url, str(a["href"]))
            if not href:
                continue
            if prev_url is None and PREV_LINK_RE.search(txt):
                prev_url = href
            elif next_url is None and NEXT_LINK_RE.search(txt):
                next_url = href

        return ChapterContent(
            title=title,
            url=final_url,
            paragraphs=paragraphs,
            prev_url=prev_url,
            next_url=next_url,
        )

    @staticmethod
    def _find_next_subpage(soup: BeautifulSoup, base_url: str) -> str | None:
        for a in soup.find_all("a", href=True):
            if NEXT_SUBPAGE_RE.search(a.get_text(strip=True)):
                href = normalize_url(base_url, str(a["href"]))
                if href and re.search(r"(?:_\d+|/\d+)\.html?", href):
                    return href
        return None

    @staticmethod
    def _find_content_element(soup: BeautifulSoup) -> Tag | None:
        for selector in CONTENT_SELECTORS:
            el = soup.select_one(selector)
            if el is not None:
                txt = el.get_text(strip=True)
                if len(txt) >= 80:
                    return el

        # Readability-style fallback scoring across div / article / section
        best_score = 0.0
        best_node: Tag | None = None
        for node in soup.find_all(["div", "article", "section"]):
            text = node.get_text(" ", strip=True)
            text_len = len(text)
            if text_len < 80:
                continue
            link_len = sum(len(a.get_text(strip=True)) for a in node.find_all("a"))
            link_density = link_len / max(1, text_len)
            if link_density > 0.45:
                continue
            cjk_count = len(CJK_RE.findall(text))
            para_bonus = (len(node.find_all("p")) + len(node.find_all("br"))) * 30
            score = (text_len * (1.0 - link_density)) + cjk_count * 0.5 + para_bonus
            # Slightly penalize very high-level wrappers like <body>'s immediate container if a tighter child exists
            if score > best_score:
                best_score = score
                best_node = node
        return best_node

    @staticmethod
    def _extract_book_title(soup: BeautifulSoup) -> str:
        for prop in ("og:novel:book_name", "og:title"):
            meta = soup.find("meta", attrs={"property": prop})
            if meta and meta.get("content"):
                return str(meta["content"]).strip()
        h1 = soup.select_one("h1")
        if h1 and h1.get_text(strip=True):
            return h1.get_text(strip=True)
        if soup.title:
            return soup.title.get_text(strip=True).split("_")[0].split("-")[0].strip()
        return "未命名小說"

    @staticmethod
    def _extract_author(soup: BeautifulSoup) -> str:
        meta = soup.find("meta", attrs={"property": "og:novel:author"})
        if meta and meta.get("content"):
            return str(meta["content"]).strip()
        m = re.search(r"作\s*者[:：]\s*([^\s/|]+)", soup.get_text(" ", strip=True)[:2000])
        return m.group(1) if m else "未知"

    @staticmethod
    def _extract_toc_chapters(soup: BeautifulSoup, base_url: str) -> list[ChapterInfo]:
        base_host = urlparse(base_url).netloc
        best_links: list[tuple[str, str]] = []
        best_score = 0

        for container in soup.find_all(["div", "ul", "dl", "section"]):
            # Skip containers that have a nested container with almost all the same links
            links = container.find_all("a", href=True)
            if len(links) < 5:
                continue
            candidates: list[tuple[str, str]] = []
            chapter_hits = 0
            seen: set[str] = set()
            for a in links:
                href = normalize_url(base_url, str(a["href"]))
                if not href or href in seen:
                    continue
                if urlparse(href).netloc != base_host:
                    continue
                txt = a.get_text(strip=True)
                if not txt or len(txt) > 80:
                    continue
                seen.add(href)
                candidates.append((txt, href))
                if CHAPTER_TITLE_RE.search(txt):
                    chapter_hits += 1

            score = chapter_hits * 3 + len(candidates)
            if (chapter_hits >= 3 or len(candidates) >= 12) and score > best_score:
                # Prefer tighter container on equal score
                best_score = score
                best_links = candidates

        return [
            ChapterInfo(index=idx, title=title, url=href)
            for idx, (title, href) in enumerate(best_links)
        ]
