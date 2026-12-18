"""Piaotia (飄天文學 piaotia.com / ptwxz.com) site adapter."""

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

CHAPTER_URL_RE = re.compile(r"/html/\d+/\d+/\d+\.html?$", re.IGNORECASE)
BOOKINFO_URL_RE = re.compile(r"/bookinfo/\d+/\d+\.html?$", re.IGNORECASE)


class PiaotiaAdapter(BaseSiteAdapter):
    """Adapter for piaotia.com / piaotian.com / ptwxz.com."""

    key = "piaotia"
    name = "飄天文學"
    domains = ("piaotia.com", "piaotian.com", "ptwxz.com")
    supports_search = True
    base_url = "https://www.piaotia.com"

    def is_chapter_url(self, url: str) -> bool:
        return bool(CHAPTER_URL_RE.search(urlparse(url).path))

    async def search(self, keyword: str, client: HttpClient) -> list[SearchResult]:
        try:
            encoded = quote(keyword.strip().encode("gb18030"))
        except UnicodeEncodeError:
            encoded = quote(keyword.strip())
        search_url = f"{self.base_url}/modules/article/search.php?searchtype=articlename&searchkey={encoded}"
        final_url, html = await client.get_html(search_url, referer=self.base_url)
        soup = make_soup(html)

        results: list[SearchResult] = []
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

        author = "未知"
        summary = ""
        title = "未命名小說"

        # If bookinfo page, extract metadata and follow TOC link to /html/x/xxxx/index.html
        if BOOKINFO_URL_RE.search(urlparse(final_url).path):
            h1 = soup.select_one("h1") or soup.select_one("#content span")
            if h1:
                title = h1.get_text(strip=True)
            text_all = soup.get_text(" ", strip=True)
            m_author = re.search(r"作\s*者[:：]\s*(\S+)", text_all)
            if m_author:
                author = m_author.group(1)

            toc_link = None
            for a in soup.find_all("a", href=True):
                href_str = str(a["href"])
                if "/html/" in href_str and ("點擊閱讀" in a.get_text() or "index.html" in href_str):
                    toc_link = normalize_url(final_url, href_str)
                    break
            if toc_link:
                final_url, html = await client.get_html(toc_link, referer=final_url)
                soup = make_soup(html)

        h1 = soup.select_one("h1")
        if h1:
            raw_h1 = h1.get_text(strip=True)
            raw_h1 = re.sub(r"最新章[節节].*$", "", raw_h1).strip()
            if raw_h1:
                title = raw_h1

        if author == "未知":
            info_text = soup.select_one(".list") or soup.select_one("#info") or soup
            m_author = re.search(r"作\s*者[:：]\s*(\S+)", info_text.get_text(" ", strip=True))
            if m_author:
                author = m_author.group(1)

        container = soup.select_one("div.centent") or soup.select_one("div.mainbody") or soup
        chapters: list[ChapterInfo] = []
        seen_urls: set[str] = set()
        for a in container.select("ul li a"):
            href = normalize_url(final_url, a.get("href"))
            if not href or href in seen_urls:
                continue
            if not href.lower().endswith((".html", ".htm")):
                continue
            seen_urls.add(href)
            ch_title = a.get_text(strip=True)
            if ch_title:
                chapters.append(ChapterInfo(index=len(chapters), title=ch_title, url=href))

        if not chapters:
            raise ScraperError(f"在飄天文學找不到章節目錄：{final_url}")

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

        title_el = soup.select_one("h1")
        title = title_el.get_text(strip=True) if title_el else "無題"

        content_el = (
            soup.select_one("#content")
            or soup.select_one("div.mainbody")
            or soup.select_one("#BookText")
            or soup.find("body")
        )
        if not content_el:
            raise ScraperError(f"找不到飄天文學章節正文：{final_url}")

        raw_text = clean_html_element(content_el)
        paragraphs = clean_chapter_text(raw_text, chapter_title=title, custom_patterns=custom_ad_rules)

        prev_url: str | None = None
        next_url: str | None = None
        for a in soup.find_all("a", href=True):
            txt = a.get_text(strip=True)
            href = normalize_url(final_url, str(a["href"]))
            if not href:
                continue
            if prev_url is None and re.search(r"上一[章頁页]", txt):
                prev_url = href
            elif next_url is None and re.search(r"下一[章頁页]", txt):
                next_url = href

        return ChapterContent(
            title=title,
            url=final_url,
            paragraphs=paragraphs,
            prev_url=prev_url,
            next_url=next_url,
        )
