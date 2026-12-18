"""Tests for SQLite bookshelf, chapter cache, and settings persistence."""

from novel_reader.models import ChapterContent, ChapterInfo, NovelInfo, ReaderSettings
from novel_reader.storage import Storage


def test_storage_bookshelf_and_progress_persistence(tmp_path):
    store = Storage(data_dir=tmp_path)
    novel = NovelInfo(
        title="測試小說",
        author="測試作者",
        url="https://example.com/book/1",
        source="測試站",
        chapters=[
            ChapterInfo(index=0, title="第一章", url="https://example.com/book/1/1"),
            ChapterInfo(index=1, title="第二章", url="https://example.com/book/1/2"),
        ],
    )
    entry = store.upsert_novel(novel)
    assert entry.total_chapters == 2
    assert entry.current_chapter_index == 0

    store.update_progress(entry.book_id, 1, "第二章", scroll_y=42.5)
    # Re-updating TOC preserves reading progress
    novel.chapters.append(ChapterInfo(index=2, title="第三章", url="https://example.com/book/1/3"))
    updated = store.upsert_novel(novel)
    assert updated.current_chapter_index == 1
    assert updated.current_chapter_title == "第二章"
    assert updated.scroll_y == 42.5
    assert updated.total_chapters == 3

    chapters = store.get_chapters(entry.book_id)
    assert [c.title for c in chapters] == ["第一章", "第二章", "第三章"]

    books = store.list_books()
    assert len(books) == 1

    store.delete_book(entry.book_id)
    assert store.list_books() == []
    assert store.get_chapters(entry.book_id) == []


def test_storage_chapter_cache_settings_and_ad_rules(tmp_path):
    store = Storage(data_dir=tmp_path)
    ch = ChapterContent(
        title="第一章",
        url="https://example.com/1.html",
        paragraphs=["段一", "段二"],
        prev_url=None,
        next_url="https://example.com/2.html",
    )
    store.save_cached_chapter(ch)
    loaded = store.get_cached_chapter("https://example.com/1.html")
    assert loaded == ch

    store.delete_cached_chapter("https://example.com/1.html")
    assert store.get_cached_chapter("https://example.com/1.html") is None

    settings = ReaderSettings(line_width=80, indent_chars=4, theme="dark", zh_convert="t2s")
    store.save_settings(settings)
    assert store.load_settings() == settings

    store.ad_rules_path.write_text("# comment\n\n廣告詞\n^Promo.*\n", encoding="utf-8")
    assert store.load_custom_ad_rules() == ["廣告詞", "^Promo.*"]
