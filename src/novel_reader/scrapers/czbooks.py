"""CZBooks (小說狂人 czbooks.net) site adapter."""

from __future__ import annotations

import re
from urllib.parse import quote, urlparse

from novel_reader.cleaner import clean_chapter_text, clean_html_element
from novel_reader.models import ChapterContent, ChapterInfo, NovelInfo, SearchResult
from novel_reader.scrapers.base import (
    BaseSiteAdapter,
    HttpClient,
    ScraperError,
    make_soup,
    normalize_url,
)

CHAPTER_PATH_RE = re.compile(r"^/n/[^/]+/[^/]+/?$")


class CZBooksAdapter(BaseSiteAdapter):
    """Adapter for czbooks.net."""

    key = "czbooks"
    name = "小說狂人"
    domains = ("czbooks.net",)
    supports_search = True
    base_url = "https://czbooks.net"

    def is_chapter_url(self, url: str) -> bool:
        path = urlparse(url).path
        return bool(CHAPTER_PATH_RE.match(path))

    async def search(self, keyword: str, client: HttpClient) -> list[SearchResult]:
        search_url = f"{self.base_url}/s/{quote(keyword.strip())}"
        final_url, html = await client.get_html(search_url, referer=self.base_url)
        soup = make_soup(html)

        results: list[SearchResult] = []
        for item in soup.select(".novel-item"):
            title_el = item.select_one("a.novel-item-title") or item.select_one(".novel-item-title a")
            if not title_el:
                continue
            href = normalize_url(final_url, title_el.get("href"))
            if not href:
                continue
            title = title_el.get_text(strip=True)
            author_el = item.select_one(".novel-item-author a") or item.select_one(".novel-item-author")
            author = author_el.get_text(strip=True).replace("作者：", "").replace("作者:", "") if author_el else "未知"
            latest_el = item.select_one(".novel-item-newest-chapter a") or item.select_one(".novel-item-newest-chapter")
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
        return results

    async def fetch_novel(self, url: str, client: HttpClient) -> NovelInfo:
        final_url, html = await client.get_html(url, referer=self.base_url)
        soup = make_soup(html)

        title_el = soup.select_one("span.title") or soup.select_one(".novel-detail .title") or soup.select_one("h1")
        title = title_el.get_text(strip=True) if title_el else "未命名小說"
        title = re.sub(r"^《|》$", "", title)

        author_el = soup.select_one("span.author a") or soup.select_one("span.author")
        author = author_el.get_text(strip=True) if author_el else "未知"
        author = re.sub(r"^作者[:：]?\s*", "", author)

        desc_el = soup.select_one("div.description") or soup.select_one(".description")
        summary = desc_el.get_text(" ", strip=True) if desc_el else ""

        chapters: list[ChapterInfo] = []
        seen_urls: set[str] = set()
        for li in soup.select("ul.nav.chapter-list li, ul.chapter-list li"):
            if "volume" in (li.get("class") or []):
                continue
            link = li.find("a")
            if not link:
                continue
            href = normalize_url(final_url, link.get("href"))
            if not href or href in seen_urls:
                continue
            seen_urls.add(href)
            ch_title = link.get_text(strip=True)
            if ch_title:
                chapters.append(ChapterInfo(index=len(chapters), title=ch_title, url=href))

        if not chapters:
            raise ScraperError(f"在小說狂人找不到章節目錄：{final_url}")

        return NovelInfo(
            title=title,
            author=author,
            url=final_url,
            source=self.name,
            chapters=chapters,
            summary=summary,
        )

    async def fetch_chapter(
        self,
        url: str,
        client: HttpClient,
        custom_ad_rules: list[str] | None = None,
    ) -> ChapterContent:
        final_url, html = await client.get_html(url, referer=self.base_url)
        soup = make_soup(html)

        title_el = (
            soup.select_one(".chapter-detail .name")
            or soup.select_one("h1.chapter-name")
            or soup.select_one("h1")
        )
        title = title_el.get_text(strip=True) if title_el else "無題"

        content_el = soup.select_one("div.content") or soup.select_one("#chapter-content")
        if not content_el:
            raise ScraperError(f"找不到小說狂人章節正文：{final_url}")

        raw_text = clean_html_element(content_el)
        paragraphs = clean_chapter_text(raw_text, chapter_title=title, custom_patterns=custom_ad_rules)

        prev_el = soup.select_one("a.prev-chapter") or soup.find("a", string=re.compile(r"上一章"))
        next_el = soup.select_one("a.next-chapter") or soup.find("a", string=re.compile(r"下一章"))

        return ChapterContent(
            title=title,
            url=final_url,
            paragraphs=paragraphs,
            prev_url=normalize_url(final_url, prev_el.get("href")) if prev_el else None,
            next_url=normalize_url(final_url, next_el.get("href")) if next_el else None,
        )
