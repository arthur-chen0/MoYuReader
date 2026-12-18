"""HTML ad stripping and Chinese novel text cleaning utilities."""

from __future__ import annotations

import copy
import re
from bs4 import BeautifulSoup, Tag

UNWANTED_TAGS = (
    "script",
    "style",
    "noscript",
    "iframe",
    "ins",
    "aside",
    "nav",
    "header",
    "footer",
    "form",
    "button",
    "svg",
    "object",
    "embed",
)

HIDDEN_STYLE_RE = re.compile(
    r"(?:display\s*:\s*none|visibility\s*:\s*hidden|opacity\s*:\s*0(?:\D|$)|"
    r"font-size\s*:\s*0(?:px|em|rem|%)?(?:\s*;|$)|color\s*:\s*transparent|"
    r"left\s*:\s*-\d{3,})",
    re.IGNORECASE,
)

AD_ATTR_RE = re.compile(
    r"(?:^|[-_])(ad|ads|advert|adsense|adblock|gadblock|clickforceads|onead|"
    r"banner|sponsor|popup|modal|recommend|related|comment|share|social|"
    r"copyright|notice|tips|announce|chapter[-_]?nav|page[-_]?nav|bottem\d*|"
    r"bookmark|qrcode|tuijian|guanggao|hidden|sr-only)(?:$|[-_])",
    re.IGNORECASE,
)

BLOCK_TAGS = {"p", "div", "li", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote", "section", "article"}

INVISIBLE_CHARS_RE = re.compile(r"[\u200b-\u200f\u202a-\u202e\ufeff\u00ad]")

INLINE_AD_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(r"[（(]\s*本章未完[^）)]*[）)]"),
    re.compile(r"[（(]\s*(?:未完待續|未完待续)[^）)]*[）)]"),
    re.compile(r"【[^】]*(?:最新章節|最新章节|免費閱讀|免费阅读|無彈窗|无弹窗|筆趣閣|笔趣阁|手機閱讀|手机阅读)[^】]*】"),
    re.compile(r"[（(]\s*(?:https?://|www\.)[^\s）)]+\s*[）)]", re.IGNORECASE),
    re.compile(r"(?:請記住本站域名|请记住本站域名|本站永久域名|永久網址|永久网址)[:：]?\s*[a-zA-Z0-9.\-/:]+"),
    re.compile(r"(?:手機用戶請瀏覽|手机用户请浏览|手機閱讀請訪問|手机阅读请访问)[^\n。]*。?"),
    re.compile(r"(?:點此報錯|点此报错|章節錯誤|章节错误|加入書架|加入书架|投推薦票|投推荐票)[^\n。]*[。！!]?"),
)

AD_LINE_PATTERNS: tuple[re.Pattern[str], ...] = (
    # URLs and obfuscated domains
    re.compile(r"https?://\S+", re.IGNORECASE),
    re.compile(r"www\.\S+", re.IGNORECASE),
    re.compile(r"w\s*w\s*w\s*[\.。·]\s*[a-z0-9\-]+\s*[\.。·]", re.IGNORECASE),
    re.compile(r"^[a-z0-9\-]{2,}\.(?:com|net|org|cc|tw|la|me|xyz|vip|info|club|icu|top)\b", re.IGNORECASE),
    re.compile(r"(?:網址|网址|域名|網站|网站|地址)[:：]?\s*[a-z0-9\-]+[\.。·][a-z]{2,}", re.IGNORECASE),
    # Site watermarks & promos
    re.compile(
        r"(?:筆趣閣|笔趣阁|飄天|飘天|小說狂人|小说狂人|69書吧|69书吧|頂點|顶点|起點|起点|UU看書|uu看书)"
        r".{0,25}(?:最快|最新|無彈窗|无弹窗|免費|免费|首發|首发|閱讀|阅读|提供|更新|網|网|com|cc|net|org)?",
        re.IGNORECASE,
    ),
    re.compile(r"(?:一秒記住|一秒记住|天才一秒記住|天才一秒记住|最快更新|無彈窗閱讀|无弹窗阅读|無廣告|无广告|正版閱讀|正版阅读|支持正版)"),
    re.compile(r"(?:最新章節首發|最新章节首发|全本小說網|全本小说网|提供.*?最新章節|請收藏本站|请收藏本站)"),
    # Reader prompts & boilerplate
    re.compile(r"^(?:求推薦票|求推荐票|求月票|求訂閱|求订阅|求收藏|求打賞|求打赏|投推薦票|投推荐票|大家記得收藏|喜歡.*?請大家收藏|喜欢.*?请大家收藏)"),
    re.compile(r"(?:推薦票|推荐票|月票|訂閱|订阅|打賞|打赏).{0,15}(?:謝謝|谢谢|感謝|感谢|支持|加更|拜託|拜托)"),
    re.compile(r"^(?:溫馨提示|温馨提示|小提示|提示|PS|ps|P\.S|聲明|声明)\s*[:：]"),
    re.compile(r"^(?:章節錯誤|章节错误|點此報錯|点此报错|點擊下一頁|点击下一页|本章未完|未完待續|未完待续|[（(]?本章完[）)]?|上一章|下一章|返回目錄|返回目录|加入書架|加入书架)\s*$"),
    re.compile(r"^(?:手機用戶|手机用户|PC用戶|pc用户|閱讀體驗|阅读体验).*?(?:瀏覽|浏览|收藏|書簽|书签)"),
    # Decorative divider lines
    re.compile(r"^[\s=\-*_~—─═·•●★☆◆◇■□▲△▼▽+#]{4,}$"),
)


def _is_hidden_style(style: str) -> bool:
    return bool(style and HIDDEN_STYLE_RE.search(style))


def _has_ad_attr(tag: Tag) -> bool:
    if not isinstance(tag, Tag) or tag.attrs is None:
        return False
    if str(tag.get("aria-hidden", "")).lower() == "true":
        return True
    if tag.has_attr("hidden") or tag.has_attr("data-ad") or tag.has_attr("data-ad-zone"):
        return True
    style = str(tag.get("style", ""))
    if _is_hidden_style(style):
        return True
    tokens: list[str] = []
    tag_id = tag.get("id")
    if isinstance(tag_id, str):
        tokens.append(tag_id)
    classes = tag.get("class")
    if isinstance(classes, list):
        tokens.extend(str(c) for c in classes)
    elif isinstance(classes, str):
        tokens.append(classes)
    return any(AD_ATTR_RE.search(tok) for tok in tokens if tok)


def clean_html_element(element: Tag) -> str:
    """Strip ad/hidden DOM nodes and extract newline-preserved text from a Tag."""
    soup_copy = BeautifulSoup(str(element), "html.parser")
    root = soup_copy.find()
    if root is None:
        return ""

    for tag_name in UNWANTED_TAGS:
        for node in root.find_all(tag_name):
            node.decompose()

    # Collect matching ad/hidden tags first to avoid mutating while iterating children
    to_remove = [node for node in root.find_all(True) if _has_ad_attr(node)]
    for node in to_remove:
        if node.parent is not None:
            node.decompose()

    for br in root.find_all("br"):
        br.replace_with("\n")

    for block in root.find_all(BLOCK_TAGS):
        block.append("\n")

    return root.get_text()


def _normalize_title_compare(text: str) -> str:
    return re.sub(r"[\s\u3000:：\-—_·.,。！？!?()（）【】\[\]]+", "", text).lower()


def _compile_custom_rules(custom_patterns: list[str] | None) -> list[re.Pattern[str]]:
    if not custom_patterns:
        return []
    compiled: list[re.Pattern[str]] = []
    for raw in custom_patterns:
        try:
            compiled.append(re.compile(raw, re.IGNORECASE))
        except re.error:
            continue
    return compiled


def clean_chapter_text(
    raw_text: str,
    chapter_title: str = "",
    custom_patterns: list[str] | None = None,
) -> list[str]:
    """Clean extracted chapter text into a list of ad-free paragraphs."""
    if not raw_text:
        return []

    text = INVISIBLE_CHARS_RE.sub("", raw_text)
    text = text.replace("\r\n", "\n").replace("\r", "\n").replace("\xa0", " ")

    # Split giant single-block paragraphs separated by full-width double indents
    raw_lines: list[str] = []
    for line in text.split("\n"):
        if "\u3000\u3000" in line and len(line) > 120:
            parts = re.split(r"(?:\u3000\u3000)+", line)
            raw_lines.extend(parts)
        else:
            raw_lines.append(line)

    custom_compiled = _compile_custom_rules(custom_patterns)
    norm_title = _normalize_title_compare(chapter_title) if chapter_title else ""

    cleaned_paragraphs: list[str] = []
    for idx, raw_line in enumerate(raw_lines):
        line = re.sub(r"[ \t\u3000]+", " ", raw_line).strip()
        if not line:
            continue

        for pat in INLINE_AD_PATTERNS:
            line = pat.sub("", line).strip()

        if not line:
            continue

        if any(pat.search(line) for pat in AD_LINE_PATTERNS):
            continue

        if any(pat.search(line) for pat in custom_compiled):
            continue

        # Remove duplicated chapter title on the first non-empty line(s)
        if norm_title and len(cleaned_paragraphs) == 0 and idx < 3:
            if _normalize_title_compare(line) == norm_title:
                continue

        # Collapse repeated spaces left by inline removals
        line = re.sub(r" {2,}", " ", line).strip()
        if line:
            cleaned_paragraphs.append(line)

    return cleaned_paragraphs
