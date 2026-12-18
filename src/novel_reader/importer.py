"""Local TXT and EPUB novel importer."""

from __future__ import annotations

import hashlib
import posixpath
import re
import zipfile
from pathlib import Path
from urllib.parse import unquote
from xml.etree import ElementTree as ET

from bs4 import BeautifulSoup

from novel_reader.cleaner import clean_chapter_text
from novel_reader.models import ChapterContent, ChapterInfo, NovelInfo

CHAPTER_HEADING_RE = re.compile(
    r"^\s*(?:"
    r"第\s*[零一二三四五六七八九十百千萬兩两0-9]+\s*[章回節节卷集話话篇部][^\n]{0,40}"
    r"|(?:Chapter|CHAPTER)\s+\d+[^\n]{0,40}"
    r"|(?:序章|楔子|前言|尾聲|番外)[^\n]{0,30}"
    r")\s*$"
)


def _score_decoded_text(text: str) -> int:
    sample = text[:4000]
    score = 0
    for ch in sample:
        code = ord(ch)
        if ch in "，。！？；：「」『』、\n\r\t ":
            score += 8
        elif 0x4E00 <= code <= 0x9FFF:
            score += 1
        elif 0xE000 <= code <= 0xF8FF:
            score -= 50
        elif code < 32:
            score -= 20
    return score


def decode_local_bytes(raw: bytes) -> str:
    """Decode local text bytes trying UTF-8 variants and scored CJK legacy encodings."""
    for encoding in ("utf-8-sig", "utf-8"):
        try:
            return raw.decode(encoding)
        except UnicodeDecodeError:
            continue

    candidates: list[tuple[int, str]] = []
    for encoding in ("big5", "gb18030"):
        try:
            decoded = raw.decode(encoding)
            candidates.append((_score_decoded_text(decoded), decoded))
        except UnicodeDecodeError:
            continue

    if candidates:
        candidates.sort(key=lambda item: item[0], reverse=True)
        return candidates[0][1]

    return raw.decode("utf-8", errors="replace")


def _link_chapter_contents(
    chapters: list[ChapterInfo],
    contents: list[ChapterContent],
) -> None:
    total = len(contents)
    for i, item in enumerate(contents):
        item.prev_url = chapters[i - 1].url if i > 0 else None
        item.next_url = chapters[i + 1].url if i + 1 < total else None


def split_txt_chapters(
    text: str,
    book_title: str,
    base_url: str,
) -> tuple[list[ChapterInfo], list[ChapterContent]]:
    """Split a plain-text novel into ChapterInfo and ChapterContent lists."""
    normalized = text.replace("\r\n", "\n").replace("\r", "\n")
    lines = normalized.split("\n")

    matches: list[tuple[int, str]] = []
    for idx, line in enumerate(lines):
        stripped = line.strip()
        if stripped and CHAPTER_HEADING_RE.match(stripped):
            matches.append((idx, stripped))

    chapters: list[ChapterInfo] = []
    contents: list[ChapterContent] = []

    if len(matches) >= 2:
        first_idx = matches[0][0]
        if first_idx > 0:
            prologue = "\n".join(lines[:first_idx]).strip()
            paras = clean_chapter_text(prologue, chapter_title="前言")
            if paras:
                ch_idx = len(chapters)
                url = f"{base_url}/ch/{ch_idx}"
                chapters.append(ChapterInfo(index=ch_idx, title="前言", url=url))
                contents.append(ChapterContent(title="前言", url=url, paragraphs=paras))

        for m_i, (line_idx, heading) in enumerate(matches):
            end_idx = matches[m_i + 1][0] if m_i + 1 < len(matches) else len(lines)
            body = "\n".join(lines[line_idx + 1 : end_idx]).strip()
            paras = clean_chapter_text(body, chapter_title=heading)
            if not paras:
                paras = ["（本章暫無內容）"]
            ch_idx = len(chapters)
            url = f"{base_url}/ch/{ch_idx}"
            chapters.append(ChapterInfo(index=ch_idx, title=heading, url=url))
            contents.append(ChapterContent(title=heading, url=url, paragraphs=paras))
    else:
        all_paras = clean_chapter_text(normalized)
        if not all_paras:
            all_paras = ["（無可讀取內容）"]
        buckets: list[list[str]] = []
        current: list[str] = []
        char_acc = 0
        for p in all_paras:
            current.append(p)
            char_acc += len(p)
            if char_acc >= 3500:
                buckets.append(current)
                current = []
                char_acc = 0
        if current:
            buckets.append(current)

        for idx, bucket in enumerate(buckets):
            title = book_title if len(buckets) == 1 else f"第{idx + 1}節"
            url = f"{base_url}/ch/{idx}"
            chapters.append(ChapterInfo(index=idx, title=title, url=url))
            contents.append(ChapterContent(title=title, url=url, paragraphs=bucket))

    _link_chapter_contents(chapters, contents)
    return chapters, contents


def _local_name(tag: str) -> str:
    return tag.rsplit("}", 1)[-1] if "}" in tag else tag


def parse_epub_file(
    file_path: Path,
    base_url: str,
) -> tuple[str, str, list[ChapterInfo], list[ChapterContent]]:
    """Parse an EPUB archive into title, author, TOC, and chapter contents."""
    book_title = file_path.stem
    author = "未知"
    chapters: list[ChapterInfo] = []
    contents: list[ChapterContent] = []

    with zipfile.ZipFile(file_path, "r") as zf:
        names = set(zf.namelist())
        opf_path = ""
        if "META-INF/container.xml" in names:
            c_root = ET.fromstring(zf.read("META-INF/container.xml"))
            for elem in c_root.iter():
                if _local_name(elem.tag) == "rootfile":
                    opf_path = elem.attrib.get("full-path", "")
                    if opf_path:
                        break
        if not opf_path:
            opf_candidates = [n for n in names if n.lower().endswith(".opf")]
            if not opf_candidates:
                raise ValueError("EPUB 檔案缺少 OPF 目錄資訊。")
            opf_path = opf_candidates[0]

        opf_dir = posixpath.dirname(opf_path)
        opf_root = ET.fromstring(zf.read(opf_path))

        manifest: dict[str, tuple[str, str]] = {}
        spine_ids: list[str] = []

        for elem in opf_root.iter():
            lname = _local_name(elem.tag)
            if lname == "title" and elem.text and elem.text.strip():
                book_title = elem.text.strip()
            elif lname == "creator" and elem.text and elem.text.strip():
                author = elem.text.strip()
            elif lname == "item":
                item_id = elem.attrib.get("id", "")
                href = elem.attrib.get("href", "")
                media_type = elem.attrib.get("media-type", "")
                if item_id and href:
                    manifest[item_id] = (unquote(href), media_type)
            elif lname == "itemref":
                idref = elem.attrib.get("idref", "")
                if idref:
                    spine_ids.append(idref)

        for idref in spine_ids:
            if idref not in manifest:
                continue
            href, media_type = manifest[idref]
            if media_type and "html" not in media_type and not href.lower().endswith((".html", ".xhtml", ".htm")):
                continue
            full_member = posixpath.normpath(posixpath.join(opf_dir, href)) if opf_dir else href
            if full_member not in names:
                continue

            raw_html = decode_local_bytes(zf.read(full_member))
            soup = BeautifulSoup(raw_html, "html.parser")
            heading_el = soup.find(["h1", "h2", "h3"])
            title = heading_el.get_text(" ", strip=True) if heading_el else ""
            if not title and soup.title and soup.title.string:
                title = soup.title.string.strip()

            body = soup.body or soup
            p_tags = body.find_all(["p", "div"])
            if p_tags:
                raw_lines = [
                    tag.get_text(" ", strip=True)
                    for tag in p_tags
                    if not (tag.name == "div" and tag.find(["p", "div"]) is not None)
                ]
            else:
                raw_lines = body.get_text("\n").splitlines()

            joined = "\n".join(line for line in raw_lines if line.strip())
            paras = clean_chapter_text(joined, chapter_title=title)
            total_chars = sum(len(p) for p in paras)
            if total_chars < 15:
                continue

            ch_idx = len(chapters)
            final_title = title or f"第{ch_idx + 1}章"
            url = f"{base_url}/ch/{ch_idx}"
            chapters.append(ChapterInfo(index=ch_idx, title=final_title, url=url))
            contents.append(ChapterContent(title=final_title, url=url, paragraphs=paras))

    if not chapters:
        raise ValueError("EPUB 檔案中沒有可讀取的章節內容。")

    _link_chapter_contents(chapters, contents)
    return book_title, author, chapters, contents


def import_local_file(file_path: Path) -> tuple[NovelInfo, list[ChapterContent]]:
    """Import a local .txt or .epub file into NovelInfo and ChapterContent items."""
    path = Path(file_path)
    if not path.exists() or not path.is_file():
        raise ValueError(f"找不到檔案：{path}")

    suffix = path.suffix.lower()
    if suffix not in {".txt", ".epub"}:
        raise ValueError("僅支援 .txt 與 .epub 格式的小說檔案。")

    digest = hashlib.sha256(str(path.resolve()).encode("utf-8")).hexdigest()[:12]
    base_url = f"local://{digest}"

    if suffix == ".txt":
        raw_text = decode_local_bytes(path.read_bytes())
        title = path.stem
        author = "本地文件"
        chapters, contents = split_txt_chapters(raw_text, title, base_url)
    else:
        title, author, chapters, contents = parse_epub_file(path, base_url)

    novel = NovelInfo(
        title=title,
        author=author,
        url=base_url,
        source="本地匯入",
        chapters=chapters,
        summary=f"匯入自 {path.name}",
    )
    return novel, contents
