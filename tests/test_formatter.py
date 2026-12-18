"""Tests for CJK display-width wrapping and OpenCC conversion."""

from novel_reader.formatter import (
    convert_chinese,
    format_chapter,
    text_display_width,
    wrap_cjk_paragraph,
)
from novel_reader.models import ReaderSettings


def test_convert_chinese_modes():
    simp = "这是一段测试文字，里面有软件和网络。"
    tw = convert_chinese(simp, "s2twp")
    assert "這是一段測試文字" in tw
    assert "軟體" in tw
    assert "網路" in tw

    back = convert_chinese(tw, "t2s")
    assert "测试" in back

    assert convert_chinese(simp, "none") == simp


def test_wrap_cjk_paragraph_respects_display_width_and_indent():
    para = "在古老的山谷深處，有一座被雲霧長年籠罩的圖書館，裡面收藏著無數失傳已久的典籍與星圖。"
    lines = wrap_cjk_paragraph(para, max_width=40, indent_chars=2)
    assert len(lines) >= 2
    assert lines[0].startswith("\u3000\u3000")
    for line in lines:
        # Allow +2 only when CJK punctuation prohibition keeps a trailing mark
        assert text_display_width(line) <= 42


def test_wrap_cjk_punctuation_prohibition():
    # Ensure a closing comma/period does not begin the second line
    para = "甲" * 18 + "，乙丙丁戊己。"
    lines = wrap_cjk_paragraph(para, max_width=40, indent_chars=2)
    assert not lines[1].startswith("，")
    assert not lines[1].startswith("。")


def test_wrap_mixed_cjk_and_ascii_does_not_split_words():
    para = "這是一個測試 PythonTerminalReader 排版寬度的段落，確保英文單字不會被隨意切斷。"
    lines = wrap_cjk_paragraph(para, max_width=36, indent_chars=2)
    joined = "\n".join(lines)
    assert "PythonTerminalReader" in joined


def test_format_chapter_applies_spacing_and_conversion():
    settings = ReaderSettings(line_width=50, indent_chars=2, paragraph_spacing=2, zh_convert="s2twp")
    out = format_chapter("第一章 启程", ["第一段内容。", "第二段内容。"], settings)
    assert "啟程" in out
    assert "內容" in out
    assert "\n\n\n" in out
