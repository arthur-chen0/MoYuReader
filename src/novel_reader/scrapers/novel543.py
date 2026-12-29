"""Novel543 (稷下書院 novel543.com) site adapter."""

from __future__ import annotations

import re
from urllib.parse import quote, urlparse

from novel_reader.cleaner import clean_chapter_text, clean_html_element
from novel_reader.models import ChapterContent, ChapterInfo, NovelInfo, SearchResult
from novel_reader.scrapers.base import (
    AntiBotError,
    BaseSiteAdapter,
    HttpClient,
    ScraperError,
    make_soup,
    normalize_url,
)

CHAPTER_URL_RE = re.compile(r"^/(\d+)/(\d+_\d+)(?:_(\d+))?\.html?$", re.IGNORECASE)
BOOK_ID_RE = re.compile(r"^/(\d+)(?:/.*)?$")
TITLE_PAGE_SUFFIX_RE = re.compile(r"\s*\(\s*\d+\s*/\s*\d+\s*\)\s*$")
PREV_TEXT_RE = re.compile(r"上一[章節节]")
NEXT_TEXT_RE = re.compile(r"下一[章節节]")


class Novel543Adapter(BaseSiteAdapter):
    """Adapter for https://www.novel543.com/."""

    key = "novel543"
    name = "稷下書院 (novel543)"
    domains = ("novel543.com",)
    supports_search = True
    base_url = "https://www.novel543.com"

    def is_chapter_url(self, url: str) -> bool:
        return bool(CHAPTER_URL_RE.match(urlparse(url).path))

    async def search(self, keyword: str, client: HttpClient) -> list[SearchResult]:
        search_url = f"{self.base_url}/search/{quote(keyword.strip())}"
        try:
            final_url, html = await client.get_html(search_url, referer=self.base_url)
        except AntiBotError as exc:
            raise AntiBotError(
                "稷下書院搜尋頁啟用人工驗證，請直接貼上 novel543.com 小說網址開啟"
            ) from exc

        soup = make_soup(html)
        results: list[SearchResult] = []
        for item in soup.select(".search-list li, ul.list li, .media"):
            link = item.select_one("h3 a, h4 a, .title a, a")
            if not link:
                continue
            href = normalize_url(final_url, link.get("href"))
            if not href:
                continue
            title = link.get_text(strip=True)
            author_el = item.select_one(".author, .meta, span")
            author = author_el.get_text(strip=True) if author_el else "未知"
            author = re.sub(r"^作者[:：]?\s*", "", author)
            results.append(
                SearchResult(
                    title=title,
                    author=author,
                    url=href,
                    source=self.name,
                )
            )
        return results

    async def fetch_novel(self, url: str, client: HttpClient) -> NovelInfo:
        path = urlparse(url).path
        m_book = BOOK_ID_RE.match(path)
        if not m_book:
            raise ScraperError(f"無法識別 novel543 小說編號：{url}")

        book_id = m_book.group(1)
        info_url = f"{self.base_url}/{book_id}/"
        dir_url = f"{self.base_url}/{book_id}/dir"

        final_info_url, info_html = await client.get_html(info_url, referer=self.base_url)
        info_soup = make_soup(info_html)

        title = ""
        h1 = info_soup.select_one("h1")
        if h1:
            title = h1.get_text(strip=True)
        if not title:
            og_title = info_soup.find("meta", attrs={"property": "og:title"})
            if og_title and og_title.get("content"):
                title = str(og_title["content"]).strip()
        title = title or "未命名小說"

        author = "未知"
        og_author = info_soup.find("meta", attrs={"property": "og:novel:author"}) or info_soup.find(
            "meta", attrs={"name": "og:novel:author"}
        )
        if og_author and og_author.get("content"):
            author = str(og_author["content"]).strip()

        summary = ""
        desc_meta = info_soup.find("meta", attrs={"name": "description"})
        if desc_meta and desc_meta.get("content"):
            summary = str(desc_meta["content"]).strip()

        final_dir_url, dir_html = await client.get_html(dir_url, referer=final_info_url)
        dir_soup = make_soup(dir_html)

        links = dir_soup.select("ul.all li a") or dir_soup.select(".all li a") or dir_soup.select(".all a")
        chapters: list[ChapterInfo] = []
        seen_urls: set[str] = set()
        for a in links:
            href = normalize_url(final_dir_url, a.get("href"))
            if not href or href in seen_urls:
                continue
            ch_title = a.get_text(strip=True)
            if not ch_title:
                continue
            seen_urls.add(href)
            chapters.append(ChapterInfo(index=len(chapters), title=ch_title, url=href))

        if not chapters:
            raise ScraperError(f"在稷下書院找不到章節目錄：{final_dir_url}")

        return NovelInfo(
            title=title,
            author=author,
            url=info_url,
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
        m_url = CHAPTER_URL_RE.match(urlparse(url).path)
        book_id = m_url.group(1) if m_url else ""
        base_stem = m_url.group(2) if m_url else ""

        all_paragraphs: list[str] = []
        curr_url = url
        visited: set[str] = set()
        clean_title = ""
        first_prev: str | None = None
        final_next: str | None = None
        prev_referer: str = f"{self.base_url}/{book_id}/dir" if book_id else self.base_url

        for page_idx in range(10):
            if curr_url in visited:
                break
            visited.add(curr_url)

            final_url, html = await client.get_html(curr_url, referer=prev_referer)
            prev_referer = final_url
            soup = make_soup(html)

            if page_idx == 0:
                h1 = soup.select_one("h1")
                raw_title = h1.get_text(strip=True) if h1 else "無題"
                clean_title = TITLE_PAGE_SUFFIX_RE.sub("", raw_title).strip() or raw_title

            content_el = soup.select_one(".content") or soup.select_one(".chapter-content")
            if content_el is None:
                if page_idx == 0:
                    raise ScraperError(f"找不到稷下書院章節正文：{final_url}")
                break

            raw_text = clean_html_element(content_el)
            page_paras = clean_chapter_text(
                raw_text,
                chapter_title=clean_title,
                custom_patterns=custom_ad_rules,
            )

            if page_idx == 0 and page_paras and clean_title:
                first_para = page_paras[0]
                if first_para.startswith(clean_title) and len(first_para) > len(clean_title):
                    trimmed = first_para[len(clean_title) :].lstrip(" :：\u3000")
                    if trimmed:
                        page_paras[0] = trimmed

            all_paragraphs.extend(page_paras)

            prev_href, next_href = self._extract_nav(soup, final_url)
            if page_idx == 0:
                first_prev = prev_href

            if not next_href or next_href.endswith("/end.html") or next_href.endswith("/dir"):
                final_next = None
                break

            m_next = CHAPTER_URL_RE.match(urlparse(next_href).path)
            if (
                m_next
                and book_id
                and base_stem
                and m_next.group(1) == book_id
                and m_next.group(2) == base_stem
                and m_next.group(3) is not None
                and next_href not in visited
            ):
                curr_url = next_href
                continue

            final_next = next_href
            break

        return ChapterContent(
            title=clean_title or "無題",
            url=url,
            paragraphs=all_paragraphs,
            prev_url=first_prev,
            next_url=final_next,
        )

    @staticmethod
    def _extract_nav(soup, base_url: str) -> tuple[str | None, str | None]:
        prev_href: str | None = None
        next_href: str | None = None
        for a in soup.find_all("a", href=True):
            txt = a.get_text(strip=True)
            href = normalize_url(base_url, str(a["href"]))
            if not href:
                continue
            if prev_href is None and PREV_TEXT_RE.search(txt):
                if not href.endswith(("/dir", "/end.html")):
                    prev_href = href
            elif next_href is None and NEXT_TEXT_RE.search(txt):
                next_href = href
        return prev_href, next_href
