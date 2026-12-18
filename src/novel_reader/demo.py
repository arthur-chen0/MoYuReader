"""Built-in offline demo novel for testing ad stripping, formatting, and TUI features."""

from __future__ import annotations

from bs4 import BeautifulSoup

from novel_reader.cleaner import clean_chapter_text, clean_html_element
from novel_reader.models import ChapterContent, ChapterInfo, NovelInfo

DEMO_NOVEL_URL = "demo://starlight-chronicles"

_DEMO_RAW_CHAPTERS: list[dict[str, str]] = [
    {
        "title": "第一章 星海初醒",
        "url": "demo://starlight-chronicles/1",
        "html": """
        <div id="content">
            <h1>第一章 星海初醒</h1>
            <p class="tips">溫馨提示：請記住本站域名 www.biquge-demo.cc，手機用戶請瀏覽 m.biquge-demo.cc！</p>
            <p>夜风吹过天台，林墨手里握着那枚已经冷却的青铜罗盘，抬头望向被云层遮蔽的星空。<span style="display:none">這是隱藏亂碼防盜文字</span></p>
            <p>三年前，祖父将这枚罗盘交给他时，只说过一句话：“当指针不再指向北方，就是旧秩序崩塌的开始。”</p>
            <div class="ad-banner">筆趣閣最快更新，無彈窗免費閱讀！點擊下一頁繼續閱讀</div>
            <p>就在刚才，盘面上沉寂了三十年的星纹突然亮起微光，一道只有他能听见的低鸣在脑海深处回荡。（本章未完，請點擊下一頁繼續閱讀）</p>
            <p>（https://www.fake-novel-ads.com/promo）林墨深吸一口气，推开铁门，沿着老旧的楼梯走了下去。</p>
            <p>求推薦票！求收藏！加入書架方便下次閱讀！</p>
        </div>
        """,
    },
    {
        "title": "第二章 舊城書店的密室",
        "url": "demo://starlight-chronicles/2",
        "html": """
        <div id="content">
            <p>一秒記住本站地址：https://www.example-novel.net 無彈窗閱讀！</p>
            <p>穿过两条弥漫着潮湿青苔气味的巷弄，林墨来到那间招牌早已褪色的「拾光书屋」。</p>
            <p>柜台后的老人抬起老花镜，目光在青铜罗盘上停留了足足三秒，随后默默按下了书架角落的木榫。<span aria-hidden="true">隱藏水軍廣告</span></p>
            <p>「喀哒」一声轻响，整面红木书墙缓缓向内滑开，露出一条通往地下的石阶，空气里飘来陈年纸墨与淡淡松香的味道。</p>
            <p>【最新章節首發，支持正版閱讀】</p>
            <p>“你比我预想的来得更早，”老人起身整理着袖口，“既然星盘已经苏醒，今晚你必须记住三件事：第一，不要相信没有影子的人；第二，在午夜十二点前离开钟楼；第三，保护好你的笔记本。”</p>
        </div>
        """,
    },
    {
        "title": "第三章 午夜鐘聲與星圖",
        "url": "demo://starlight-chronicles/3",
        "html": """
        <div id="content">
            <p>地下密室的穹顶镶嵌着数百枚大小不一的水晶，在煤油灯的映照下，宛如将整片银河微缩于方寸之间。</p>
            <p>林墨将青铜罗盘嵌入石台中央的凹槽，刹那间，光影流转，七条银色丝线自罗盘延伸而出，精准地指向城市边缘的七座古老建筑。</p>
            <div class="bottem2"><a href="#">上一章</a> <a href="#">返回目錄</a> <a href="#">下一章</a></div>
            <p>“那是……七座观星台的旧址？”林墨轻声自语，指尖微微发颤。</p>
            <p>老人点头道：“没错。二十四小时之后，第一座星门就会在城南钟楼开启。去吧，属于你的旅途，现在才真正开始。”</p>
            <p>（本章完）</p>
        </div>
        """,
    },
]


def get_demo_novel() -> NovelInfo:
    """Return the built-in offline 3-chapter demo novel."""
    chapters = [
        ChapterInfo(index=idx, title=item["title"], url=item["url"])
        for idx, item in enumerate(_DEMO_RAW_CHAPTERS)
    ]
    return NovelInfo(
        title="星海漫遊記（示範小說）",
        author="系統示範",
        url=DEMO_NOVEL_URL,
        source="內建示範",
        chapters=chapters,
        summary="內建離線示範小說，包含真實網站常見廣告、簡體段落與標點，用於測試去廣告與排版效果。",
    )


def get_demo_chapter(url: str, custom_ad_rules: list[str] | None = None) -> ChapterContent | None:
    """Parse and clean one of the demo chapters on the fly."""
    for idx, item in enumerate(_DEMO_RAW_CHAPTERS):
        if item["url"] == url:
            soup = BeautifulSoup(item["html"], "html.parser")
            content_el = soup.select_one("#content")
            raw_text = clean_html_element(content_el) if content_el else ""
            paragraphs = clean_chapter_text(
                raw_text,
                chapter_title=item["title"],
                custom_patterns=custom_ad_rules,
            )
            prev_url = _DEMO_RAW_CHAPTERS[idx - 1]["url"] if idx > 0 else None
            next_url = (
                _DEMO_RAW_CHAPTERS[idx + 1]["url"]
                if idx + 1 < len(_DEMO_RAW_CHAPTERS)
                else None
            )
            return ChapterContent(
                title=item["title"],
                url=url,
                paragraphs=paragraphs,
                prev_url=prev_url,
                next_url=next_url,
            )
    return None
