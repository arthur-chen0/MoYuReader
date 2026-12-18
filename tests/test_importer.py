"""Tests for local TXT and EPUB novel importer."""

import zipfile
from pathlib import Path

import pytest

from novel_reader.importer import decode_local_bytes, import_local_file


def test_import_local_txt_with_chapters(tmp_path):
    txt_file = tmp_path / "星際遠航.txt"
    content = (
        "故事序言，這一段在第一章之前。\n\n"
        "第一章 啟程\n"
        "飛船離開了太空港。\n"
        "船員開始檢查引擎。\n\n"
        "第二章 躍遷\n"
        "導航電腦完成座標計算。\n"
    )
    txt_file.write_text(content, encoding="utf-8")

    novel, contents = import_local_file(txt_file)
    assert novel.title == "星際遠航"
    assert novel.source == "本地匯入"
    assert novel.url.startswith("local://")
    assert [c.title for c in novel.chapters] == ["前言", "第一章 啟程", "第二章 躍遷"]
    assert len(contents) == 3
    assert contents[0].prev_url is None
    assert contents[0].next_url == contents[1].url
    assert contents[1].prev_url == contents[0].url
    assert contents[2].next_url is None
    assert "飛船離開了太空港。" in contents[1].paragraphs


def test_import_local_txt_big5_and_chunk_fallback(tmp_path):
    txt_file = tmp_path / "短篇隨筆.txt"
    body = "\n".join([f"第{i}段測試文字。" * 80 for i in range(1, 10)])
    txt_file.write_bytes(body.encode("big5"))

    decoded = decode_local_bytes(txt_file.read_bytes())
    assert "測試文字" in decoded

    gb_decoded = decode_local_bytes("第1段简体测试文字，看看解码是否正常。".encode("gb18030"))
    assert "简体测试文字" in gb_decoded

    novel, contents = import_local_file(txt_file)
    assert novel.title == "短篇隨筆"
    assert len(contents) >= 2
    assert contents[0].title == "第1節"


def test_import_local_epub(tmp_path):
    epub_path = tmp_path / "demo_book.epub"
    with zipfile.ZipFile(epub_path, "w") as zf:
        zf.writestr("mimetype", "application/epub+zip")
        zf.writestr(
            "META-INF/container.xml",
            '<?xml version="1.0"?><container version="1.0" '
            'xmlns="urn:oasis:names:tc:opendocument:xmlns:container">'
            "<rootfiles><rootfile full-path=\"OEBPS/content.opf\" "
            'media-type="application/oebps-package+xml"/></rootfiles></container>',
        )
        zf.writestr(
            "OEBPS/content.opf",
            '<?xml version="1.0" encoding="utf-8"?>'
            '<package xmlns="http://www.idpf.org/2007/opf" version="2.0">'
            '<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">'
            "<dc:title>量子之海</dc:title><dc:creator>林測試</dc:creator>"
            "</metadata>"
            "<manifest>"
            '<item id="ch1" href="ch1.xhtml" media-type="application/xhtml+xml"/>'
            '<item id="ch2" href="ch2.xhtml" media-type="application/xhtml+xml"/>'
            "</manifest>"
            '<spine><itemref idref="ch1"/><itemref idref="ch2"/></spine>'
            "</package>",
        )
        zf.writestr(
            "OEBPS/ch1.xhtml",
            "<html><body><h1>第1章 潮汐</h1>"
            "<p>海面泛起微弱的藍光，測繪儀器開始運作並紀錄深度數據。</p></body></html>",
        )
        zf.writestr(
            "OEBPS/ch2.xhtml",
            "<html><body><h1>第2章 深潛</h1>"
            "<p>潛水艇進入兩千公尺深處，所有外殼感測器維持綠燈正常。</p></body></html>",
        )

    novel, contents = import_local_file(epub_path)
    assert novel.title == "量子之海"
    assert novel.author == "林測試"
    assert len(novel.chapters) == 2
    assert novel.chapters[0].title == "第1章 潮汐"
    assert "測繪儀器" in contents[0].paragraphs[0]
    assert contents[0].next_url == contents[1].url


def test_import_local_file_rejects_unsupported(tmp_path):
    bad = tmp_path / "notes.md"
    bad.write_text("# hello", encoding="utf-8")
    with pytest.raises(ValueError):
        import_local_file(bad)
