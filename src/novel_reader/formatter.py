"""CJK typography formatter and Traditional/Simplified Chinese converter."""

from __future__ import annotations

from functools import lru_cache
from wcwidth import wcwidth

from novel_reader.models import ReaderSettings

NO_LINE_START: frozenset[str] = frozenset("，。、！？；：）》」』】〕〉”’,.!?;:)]}%…—～")
NO_LINE_END: frozenset[str] = frozenset("（《「『【〔〈“‘([")


@lru_cache(maxsize=8)
def _get_opencc(mode: str):
    from opencc import OpenCC

    return OpenCC(mode)


def convert_chinese(text: str, mode: str) -> str:
    """Convert Chinese text according to OpenCC mode ('s2twp', 's2t', 't2s', or 'none')."""
    if not text or mode in ("none", "", None):
        return text
    if mode not in ("s2twp", "s2t", "t2s"):
        return text
    return _get_opencc(mode).convert(text)


def char_display_width(ch: str) -> int:
    """Return terminal display column width of a single character."""
    if ch == "\t":
        return 4
    w = wcwidth(ch)
    return w if w > 0 else 0


def text_display_width(text: str) -> int:
    """Return total terminal display width of a string."""
    return sum(char_display_width(ch) for ch in text)


def _is_ascii_word_char(ch: str) -> bool:
    return ch.isascii() and (ch.isalnum() or ch in ("'", "-", "_"))


def wrap_cjk_paragraph(
    paragraph: str,
    max_width: int = 68,
    indent_chars: int = 2,
) -> list[str]:
    """Wrap a paragraph to terminal display width with CJK indent and punctuation rules."""
    cleaned = paragraph.strip()
    if not cleaned:
        return []

    max_width = max(16, int(max_width))
    indent = "\u3000" * max(0, int(indent_chars))
    text = f"{indent}{cleaned}"

    lines: list[str] = []
    curr_chars: list[str] = []
    curr_width = 0
    i = 0
    n = len(text)

    while i < n:
        ch = text[i]
        if ch == "\n":
            lines.append("".join(curr_chars).rstrip())
            curr_chars = []
            curr_width = 0
            i += 1
            continue

        cw = char_display_width(ch)

        # Skip leading ASCII space at start of a wrapped line
        if not curr_chars and ch == " ":
            i += 1
            continue

        if curr_width + cw <= max_width:
            curr_chars.append(ch)
            curr_width += cw
            i += 1
            continue

        # Line would exceed max_width
        # Rule 1 (避頭點): Do not start next line with closing/pause punctuation;
        # allow slight overflow up to 2 columns if line isn't empty.
        if ch in NO_LINE_START and curr_chars and curr_width + cw <= max_width + 2:
            curr_chars.append(ch)
            curr_width += cw
            i += 1
            lines.append("".join(curr_chars).rstrip())
            curr_chars = []
            curr_width = 0
            continue

        # Rule 2 (避尾點): Do not end current line with an opening bracket/quote
        if curr_chars and curr_chars[-1] in NO_LINE_END and len(curr_chars) > 4:
            moved = curr_chars.pop()
            lines.append("".join(curr_chars).rstrip())
            curr_chars = [moved]
            curr_width = char_display_width(moved)
            continue

        # Rule 3: Avoid splitting ASCII words mid-word when reasonable
        if _is_ascii_word_char(ch) and curr_chars and _is_ascii_word_char(curr_chars[-1]):
            word_tail: list[str] = []
            scan = len(curr_chars) - 1
            while scan >= 0 and _is_ascii_word_char(curr_chars[scan]):
                word_tail.append(curr_chars[scan])
                scan -= 1
            # Only pull back if the ASCII fragment isn't almost the whole line
            if 0 < len(word_tail) < len(curr_chars) - 2:
                word_tail.reverse()
                del curr_chars[scan + 1 :]
                lines.append("".join(curr_chars).rstrip())
                curr_chars = word_tail
                curr_width = sum(char_display_width(c) for c in curr_chars)
                continue

        # Commit current line and start new one with ch
        if curr_chars:
            lines.append("".join(curr_chars).rstrip())
        if ch == " ":
            curr_chars = []
            curr_width = 0
            i += 1
        else:
            curr_chars = [ch]
            curr_width = cw
            i += 1

    if curr_chars:
        lines.append("".join(curr_chars).rstrip())

    return lines


def format_chapter(title: str, paragraphs: list[str], settings: ReaderSettings) -> str:
    """Format an entire chapter according to ReaderSettings."""
    conv_title = convert_chinese(title.strip(), settings.zh_convert)
    title_lines = wrap_cjk_paragraph(conv_title, max_width=settings.line_width, indent_chars=0)
    rule_len = min(settings.line_width, max(16, max((text_display_width(l) for l in title_lines), default=20)))
    header = "\n".join(title_lines) + "\n" + ("─" * rule_len)

    if not paragraphs:
        return f"{header}\n\n（本章暫無內容）"

    blocks: list[str] = [header]
    for para in paragraphs:
        conv_para = convert_chinese(para, settings.zh_convert)
        wrapped = wrap_cjk_paragraph(
            conv_para,
            max_width=settings.line_width,
            indent_chars=settings.indent_chars,
        )
        if wrapped:
            blocks.append("\n".join(wrapped))

    separator = "\n" * (1 + settings.paragraph_spacing)
    return separator.join(blocks)
