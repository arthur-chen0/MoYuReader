"""Tests for HTML ad stripping and Chinese novel text cleaning."""

from bs4 import BeautifulSoup

from novel_reader.cleaner import clean_chapter_text, clean_html_element


def test_clean_html_element_removes_ads_and_hidden_nodes():
    html = """
    <div id="content">
        <script>alert('bad')</script>
        <style>.x{}</style>
        <div class="ad-banner">廣告橫幅</div>
        <p>第一段正文。<span style="display:none">防盜亂碼文字</span></p>
        <p>第二段正文。<span aria-hidden="true">隱藏文字</span></p>
        <span style="font-size:0px">零字體大小文字</span>
        <div class="bottem2"><a href="#">下一章</a></div>
    </div>
    """
    soup = BeautifulSoup(html, "html.parser")
    text = clean_html_element(soup.select_one("#content"))
    assert "alert" not in text
    assert "廣告橫幅" not in text
    assert "防盜亂碼文字" not in text
    assert "隱藏文字" not in text
    assert "零字體大小文字" not in text
    assert "下一章" not in text
    assert "第一段正文。" in text
    assert "第二段正文。" in text


def test_clean_html_element_preserves_br_breaks():
    html = '<div id="content">甲行<br/>乙行<br>丙行</div>'
    soup = BeautifulSoup(html, "html.parser")
    text = clean_html_element(soup.select_one("#content"))
    lines = [line.strip() for line in text.splitlines() if line.strip()]
    assert lines == ["甲行", "乙行", "丙行"]


def test_clean_chapter_text_strips_promos_urls_and_duplicate_title():
    raw = """
    第一章 初入江湖
    溫馨提示：請記住本站域名 www.biquge123.cc
    筆趣閣最快更新，無彈窗免費閱讀！
    　　清晨的霧氣尚未散去，少年背起行囊踏上青石路。（本章未完，請點擊下一頁繼續閱讀）
    （https://www.spam-site.com/123）遠處鐘聲響起，他回頭望了一眼故鄉。
    ========
    求推薦票！求收藏！
    （本章完）
    """
    paras = clean_chapter_text(raw, chapter_title="第一章 初入江湖")
    assert len(paras) == 2
    assert paras[0] == "清晨的霧氣尚未散去，少年背起行囊踏上青石路。"
    assert paras[1] == "遠處鐘聲響起，他回頭望了一眼故鄉。"


def test_clean_chapter_text_supports_custom_regex_and_ignores_invalid():
    raw = """
    這是正常段落。
    專屬水印：XYZ-999
    這是另一段正常內容。
    """
    paras = clean_chapter_text(raw, custom_patterns=[r"XYZ-\d+", r"[unclosed("])
    assert paras == ["這是正常段落。", "這是另一段正常內容。"]


def test_clean_novel543_ad_blocks_and_spaced_tips():
    html = """
    <div class="content py-5">
        <div class="gadBlock" data-ad="clickforce-336x280">
            <ins class="clickforceads" data-ad-zone="17003"></ins>
            <script>var x=1;</script>
        </div>
        <p>風雪夜歸人，推開了木門。</p>
        <div class="adBlock" data-ad="ad2-banner1"><div>廣告內容</div></div>
        <div><p><span>溫馨提示: </span>大家遇到 「你是真人嗎」 這樣的廣告, 無需理會, 關閉即可!</p></div>
    </div>
    """
    soup = BeautifulSoup(html, "html.parser")
    raw = clean_html_element(soup.select_one(".content"))
    paras = clean_chapter_text(raw)
    assert paras == ["風雪夜歸人，推開了木門。"]
