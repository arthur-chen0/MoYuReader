"""Tests for site adapters, charset decoding, anti-bot detection, and registry routing."""

import httpx
import pytest

from novel_reader.scrapers.base import AntiBotError, HttpClient, detect_and_decode
from novel_reader.scrapers.biquge import BiqugeAdapter
from novel_reader.scrapers.czbooks import CZBooksAdapter
from novel_reader.scrapers.generic import GenericAdapter
from novel_reader.scrapers.novel543 import Novel543Adapter
from novel_reader.scrapers.piaotia import PiaotiaAdapter
from novel_reader.scrapers.registry import ScraperRegistry


def test_detect_and_decode_gbk_and_utf8():
    gbk_html = '<html><head><meta charset="gb2312"></head><body>筆趣閣測試內容</body></html>'.encode("gb18030")
    assert "筆趣閣測試內容" in detect_and_decode(gbk_html)

    utf8_html = "<html><body>繁體中文測試</body></html>".encode("utf-8")
    assert "繁體中文測試" in detect_and_decode(utf8_html, "text/html; charset=utf-8")


@pytest.mark.asyncio
async def test_antibot_raises_clean_error():
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            403,
            text="<html><title>Just a moment...</title><div>cf-browser-verification</div></html>",
        )

    transport = httpx.MockTransport(handler)
    async with HttpClient(transport=transport) as client:
        with pytest.raises(AntiBotError):
            await client.get_html("https://example.com/blocked")


@pytest.mark.asyncio
async def test_czbooks_search_toc_and_chapter():
    def handler(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        if "/s/" in url:
            return httpx.Response(
                200,
                text="""
                <div class="novel-item">
                    <a class="novel-item-title" href="//czbooks.net/n/abc123">星辰變</a>
                    <div class="novel-item-author"><a href="#">我吃西紅柿</a></div>
                    <div class="novel-item-newest-chapter"><a href="#">第100章 結局</a></div>
                </div>
                """,
            )
        if url.endswith("/n/abc123"):
            return httpx.Response(
                200,
                text="""
                <span class="title">《星辰變》</span>
                <span class="author"><a href="#">我吃西紅柿</a></span>
                <div class="description">一部奇幻修真小說。</div>
                <ul class="nav chapter-list">
                    <li class="volume">第一卷</li>
                    <li><a href="//czbooks.net/n/abc123/c1">第一章 秦羽</a></li>
                    <li><a href="//czbooks.net/n/abc123/c2">第二章 潛修</a></li>
                </ul>
                """,
            )
        return httpx.Response(
            200,
            text="""
            <div class="chapter-detail"><span class="name">第一章 秦羽</span></div>
            <div class="content">
                小說狂人最快更新！<br/>
                雲霧山莊的清晨十分寧靜。<br/>
                秦羽正在院中練劍。
            </div>
            <a class="next-chapter" href="//czbooks.net/n/abc123/c2">下一章</a>
            """,
        )

    adapter = CZBooksAdapter()
    assert adapter.is_chapter_url("https://czbooks.net/n/abc123/c1")
    assert not adapter.is_chapter_url("https://czbooks.net/n/abc123")

    async with HttpClient(transport=httpx.MockTransport(handler)) as client:
        hits = await adapter.search("星辰變", client)
        assert len(hits) == 1
        assert hits[0].title == "星辰變"
        assert hits[0].url == "https://czbooks.net/n/abc123"

        novel = await adapter.fetch_novel("https://czbooks.net/n/abc123", client)
        assert novel.title == "星辰變"
        assert len(novel.chapters) == 2

        ch = await adapter.fetch_chapter("https://czbooks.net/n/abc123/c1", client)
        assert ch.paragraphs == ["雲霧山莊的清晨十分寧靜。", "秦羽正在院中練劍。"]
        assert ch.next_url == "https://czbooks.net/n/abc123/c2"


@pytest.mark.asyncio
async def test_biquge_toc_skips_latest_dt_and_stitches_multipage():
    def handler(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        if url.endswith("/book/1/"):
            return httpx.Response(
                200,
                text="""
                <div id="info"><h1>劍來</h1><p>作 者：烽火戲諸侯</p></div>
                <div id="list"><dl>
                    <dt>最新章節</dt>
                    <dd><a href="/book/1/999.html">第999章 終章</a></dd>
                    <dt>正文目錄</dt>
                    <dd><a href="/book/1/1.html">第一章 驚蟄</a></dd>
                    <dd><a href="/book/1/2.html">第二章 春分</a></dd>
                </dl></div>
                """,
            )
        if url.endswith("/book/1/1.html"):
            return httpx.Response(
                200,
                text="""
                <div class="bookname"><h1>第一章 驚蟄</h1></div>
                <div id="content">
                    <p>小鎮泥瓶巷裡住著一個少年。</p>
                    <p>（本章未完，請點擊下一頁繼續閱讀）</p>
                </div>
                <div class="bottem2">
                    <a href="/book/1/">目錄</a>
                    <a href="/book/1/1_2.html">下一頁</a>
                </div>
                """,
            )
        return httpx.Response(
            200,
            text="""
            <div class="bookname"><h1>第一章 驚蟄</h1></div>
            <div id="content">
                <p>這是接續的後半段正文內容。</p>
                <p>筆趣閣 www.bqgui.cc 無彈窗！</p>
            </div>
            <div class="bottem2">
                <a href="/book/1/1.html">上一頁</a>
                <a href="/book/1/2.html">下一章</a>
            </div>
            """,
        )

    adapter = BiqugeAdapter(base_url="https://www.bqgui.cc")
    async with HttpClient(transport=httpx.MockTransport(handler)) as client:
        novel = await adapter.fetch_novel("https://www.bqgui.cc/book/1/", client)
        assert novel.author == "烽火戲諸侯"
        assert [c.title for c in novel.chapters] == ["第一章 驚蟄", "第二章 春分"]

        ch = await adapter.fetch_chapter("https://www.bqgui.cc/book/1/1.html", client)
        assert ch.paragraphs == ["小鎮泥瓶巷裡住著一個少年。", "這是接續的後半段正文內容。"]
        assert ch.next_url == "https://www.bqgui.cc/book/1/2.html"


@pytest.mark.asyncio
async def test_piaotia_gbk_parsing():
    def handler(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        if url.endswith("/html/1/100/index.html"):
            body = """
            <html><head><meta charset="gbk"></head><body>
            <h1>凡人修仙傳</h1>
            <div class="list">作者：忘語</div>
            <div class="centent"><ul>
                <li><a href="1001.html">第一章 山邊小村</a></li>
                <li><a href="1002.html">第二章 青牛鎮</a></li>
            </ul></div></body></html>
            """.encode("gb18030")
            return httpx.Response(200, content=body)
        body = """
        <html><head><meta charset="gbk"></head><body>
        <h1>第一章 山邊小村</h1>
        <div id="content">二愣子睜開眼睛，望向屋頂的茅草。<br/>飄天文學 www.piaotia.com</div>
        <a href="1002.html">下一章</a>
        </body></html>
        """.encode("gb18030")
        return httpx.Response(200, content=body)

    adapter = PiaotiaAdapter()
    async with HttpClient(transport=httpx.MockTransport(handler)) as client:
        novel = await adapter.fetch_novel("https://www.piaotia.com/html/1/100/index.html", client)
        assert novel.author == "忘語"
        assert len(novel.chapters) == 2

        ch = await adapter.fetch_chapter("https://www.piaotia.com/html/1/100/1001.html", client)
        assert ch.paragraphs == ["二愣子睜開眼睛，望向屋頂的茅草。"]
        assert ch.next_url == "https://www.piaotia.com/html/1/100/1002.html"


@pytest.mark.asyncio
async def test_generic_adapter_heuristic_extraction_and_registry():
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            text="""
            <html><head><title>某自架站 - 第一章 測試</title></head>
            <body>
                <div class="sidebar"><a href="/a">導覽1</a><a href="/b">導覽2</a></div>
                <div class="story-body-box">
                    <h1>第一章 風起青萍</h1>
                    <p>這是一段足夠長的小說正文內容，用來測試通用解析器的啟發式演算法是否能正確定位正文區塊。風從窗外吹入，燭火微微搖曳，書桌上的羊皮卷緩緩展開，露出古老的星象符號與密語。</p>
                    <p>第二段正文內容同樣清晰乾淨，沒有任何多餘的導覽列連結干擾評分結果。</p>
                </div>
                <a href="/ch/0.html">上一章</a>
                <a href="/ch/2.html">下一章</a>
            </body></html>
            """,
        )

    registry = ScraperRegistry()
    assert isinstance(registry.get_adapter("https://czbooks.net/n/123"), CZBooksAdapter)
    assert isinstance(registry.get_adapter("https://www.piaotia.com/html/1/1/1.html"), PiaotiaAdapter)
    assert isinstance(registry.get_adapter("https://www.xbiquge.tw/book/1/"), BiqugeAdapter)
    assert isinstance(registry.get_adapter("https://unknown-blog.example.org/ch/1.html"), GenericAdapter)

    adapter = registry.get_adapter("https://unknown-blog.example.org/ch/1.html")
    async with HttpClient(transport=httpx.MockTransport(handler)) as client:
        ch = await adapter.fetch_chapter("https://unknown-blog.example.org/ch/1.html", client)
        assert ch.title == "第一章 風起青萍"
        assert len(ch.paragraphs) == 2
        assert ch.prev_url == "https://unknown-blog.example.org/ch/0.html"
        assert ch.next_url == "https://unknown-blog.example.org/ch/2.html"


@pytest.mark.asyncio
async def test_novel543_toc_multipage_chapter_and_ad_cleanup():
    def handler(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        if "/search/" in url:
            return httpx.Response(
                403,
                text="<html><title>Just a moment...</title><div>cf-browser-verification</div></html>",
            )
        if url.endswith("/0205713425/"):
            return httpx.Response(
                200,
                text="""
                <html><head>
                    <meta property="og:novel:author" content="拽著尾巴的魚"/>
                    <meta name="description" content="靈氣復甦小說簡介"/>
                </head><body><h1>靈氣復甦：返鄉帶家族橫推萬族</h1></body></html>
                """,
            )
        if url.endswith("/0205713425/dir"):
            return httpx.Response(
                200,
                text="""
                <html><body>
                    <ul class="chaplist">
                        <li><a href="/0205713425/8096_385.html">第385章 北冥之樞</a></li>
                    </ul>
                    <ul class="all">
                        <li><a href="/0205713425/8096_1.html">第1章 血路歸鄉</a></li>
                        <li><a href="/0205713425/8096_385.html">第385章 北冥之樞</a></li>
                    </ul>
                </body></html>
                """,
            )
        if url.endswith("/0205713425/8096_385.html"):
            return httpx.Response(
                200,
                text="""
                <html><body>
                    <h1>第385章 北冥之樞 (1/2)</h1>
                    <div class="content py-5">
                        <div class="gadBlock" data-ad="clickforce-336x280">廣告</div>
                        <p>第385章 北冥之樞三日期限，第一天，老趙領獵隊先出門。</p>
                    </div>
                    <a href="/0205713425/8096_384.html">上一章</a>
                    <a href="/0205713425/dir">目錄</a>
                    <a href="/0205713425/8096_385_2.html">下一章</a>
                </body></html>
                """,
            )
        return httpx.Response(
            200,
            text="""
            <html><body>
                <h1>第385章 北冥之樞 (2/2)</h1>
                <div class="content py-5">
                    <p>獵隊沿著北冥雪原推進，火把在風裡搖曳。</p>
                    <div class="adBlock" data-ad="ad2-banner1">橫幅廣告</div>
                    <div><p><span>溫馨提示: </span>大家遇到 「你是真人嗎」 這樣的廣告, 無需理會!</p></div>
                </div>
                <a href="/0205713425/8096_385.html">上一章</a>
                <a href="/0205713425/end.html">下一章</a>
            </body></html>
            """,
        )

    registry = ScraperRegistry()
    adapter = registry.get_adapter("https://www.novel543.com/0205713425/dir")
    assert isinstance(adapter, Novel543Adapter)
    assert adapter.is_chapter_url("https://www.novel543.com/0205713425/8096_385.html")
    assert not adapter.is_chapter_url("https://www.novel543.com/0205713425/dir")

    async with HttpClient(transport=httpx.MockTransport(handler)) as client:
        with pytest.raises(AntiBotError) as exc_info:
            await adapter.search("靈氣", client)
        assert "novel543.com" in str(exc_info.value)

        novel = await adapter.fetch_novel("https://www.novel543.com/0205713425/dir", client)
        assert novel.title == "靈氣復甦：返鄉帶家族橫推萬族"
        assert novel.author == "拽著尾巴的魚"
        assert [c.title for c in novel.chapters] == ["第1章 血路歸鄉", "第385章 北冥之樞"]

        ch = await adapter.fetch_chapter("https://www.novel543.com/0205713425/8096_385.html", client)
        assert ch.title == "第385章 北冥之樞"
        assert ch.paragraphs == [
            "三日期限，第一天，老趙領獵隊先出門。",
            "獵隊沿著北冥雪原推進，火把在風裡搖曳。",
        ]
        assert ch.prev_url == "https://www.novel543.com/0205713425/8096_384.html"
        assert ch.next_url is None


@pytest.mark.asyncio
async def test_httpclient_429_retry_sec_fetch_and_novel543_referer_chain():
    attempts = {"n": 0}
    seen_headers: list[dict[str, str]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        attempts["n"] += 1
        seen_headers.append(
            {
                "url": str(request.url),
                "referer": request.headers.get("referer", ""),
                "sec_fetch_site": request.headers.get("sec-fetch-site", ""),
                "sec_fetch_dest": request.headers.get("sec-fetch-dest", ""),
            }
        )
        if attempts["n"] == 1:
            return httpx.Response(429, headers={"Retry-After": "1"}, text="Too Many Requests")
        if str(request.url).endswith("/0205713425/8096_10.html"):
            return httpx.Response(
                200,
                text=(
                    '<h1>第10章 測試 (1/2)</h1>'
                    '<div class="content"><p>第一頁。</p></div>'
                    '<a href="/0205713425/8096_10_2.html">下一章</a>'
                ),
            )
        return httpx.Response(
            200,
            text=(
                '<h1>第10章 測試 (2/2)</h1>'
                '<div class="content"><p>第二頁。</p></div>'
                '<a href="/0205713425/end.html">下一章</a>'
            ),
        )

    adapter = Novel543Adapter()
    async with HttpClient(transport=httpx.MockTransport(handler)) as client:
        ch = await adapter.fetch_chapter("https://www.novel543.com/0205713425/8096_10.html", client)
        assert ch.paragraphs == ["第一頁。", "第二頁。"]

    assert attempts["n"] == 3
    assert seen_headers[0]["referer"] == "https://www.novel543.com/0205713425/dir"
    assert seen_headers[0]["sec_fetch_site"] == "same-origin"
    assert seen_headers[0]["sec_fetch_dest"] == "document"
    assert seen_headers[2]["referer"] == "https://www.novel543.com/0205713425/8096_10.html"
    assert seen_headers[2]["sec_fetch_site"] == "same-origin"
