"""Tests for local-only disguise profile sync (Jira REST API + export folder)."""

from __future__ import annotations

import json
import zipfile
from pathlib import Path

import httpx

from novel_reader.desktop.api import DesktopApi
from novel_reader.disguise_sync import (
    fetch_jira_issues,
    read_xlsx_sheets,
    scan_export_dir,
    sync_disguise_profile,
)
from novel_reader.storage import Storage


def _write_minimal_xlsx(path: Path, sheets: list[tuple[str, list[list[str]]]], *, inline: bool = False) -> None:
    """Create a valid minimal ``.xlsx`` workbook for tests."""
    ns_main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
    ns_rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"

    shared: list[str] = []
    shared_idx: dict[str, int] = {}

    def intern(text: str) -> int:
        if text not in shared_idx:
            shared_idx[text] = len(shared)
            shared.append(text)
        return shared_idx[text]

    def col_letter(idx: int) -> str:
        res = ""
        n = idx + 1
        while n > 0:
            n, rem = divmod(n - 1, 26)
            res = chr(ord("A") + rem) + res
        return res

    with zipfile.ZipFile(path, "w") as zf:
        wb_sheets_xml = []
        rels_xml = []
        for s_num, (sname, rows) in enumerate(sheets, start=1):
            wb_sheets_xml.append(
                f'<sheet name="{sname}" sheetId="{s_num}" r:id="rId{s_num}"/>'
            )
            rels_xml.append(
                f'<Relationship Id="rId{s_num}" '
                f'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" '
                f'Target="worksheets/sheet{s_num}.xml"/>'
            )
            row_xml_parts = []
            for r_idx, row in enumerate(rows, start=1):
                cells = []
                for c_idx, val in enumerate(row):
                    ref = f"{col_letter(c_idx)}{r_idx}"
                    esc = (
                        val.replace("&", "&amp;")
                        .replace("<", "&lt;")
                        .replace(">", "&gt;")
                    )
                    if inline:
                        cells.append(f'<c r="{ref}" t="inlineStr"><is><t>{esc}</t></is></c>')
                    else:
                        sid = intern(val)
                        cells.append(f'<c r="{ref}" t="s"><v>{sid}</v></c>')
                row_xml_parts.append(f'<row r="{r_idx}">{"".join(cells)}</row>')
            sheet_xml = (
                f'<?xml version="1.0" encoding="UTF-8"?>'
                f'<worksheet xmlns="{ns_main}">'
                f'<sheetData>{"".join(row_xml_parts)}</sheetData>'
                f"</worksheet>"
            )
            zf.writestr(f"xl/worksheets/sheet{s_num}.xml", sheet_xml)

        wb_xml = (
            f'<?xml version="1.0" encoding="UTF-8"?>'
            f'<workbook xmlns="{ns_main}" xmlns:r="{ns_rel}">'
            f'<sheets>{"".join(wb_sheets_xml)}</sheets>'
            f"</workbook>"
        )
        zf.writestr("xl/workbook.xml", wb_xml)

        wb_rels = (
            '<?xml version="1.0" encoding="UTF-8"?>'
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            + "".join(rels_xml)
            + "</Relationships>"
        )
        zf.writestr("xl/_rels/workbook.xml.rels", wb_rels)

        if not inline:
            si_xml = "".join(
                "<si><t>"
                + s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
                + "</t></si>"
                for s in shared
            )
            ss_xml = (
                f'<?xml version="1.0" encoding="UTF-8"?>'
                f'<sst xmlns="{ns_main}" count="{len(shared)}" uniqueCount="{len(shared)}">'
                f"{si_xml}</sst>"
            )
            zf.writestr("xl/sharedStrings.xml", ss_xml)


def test_fetch_jira_issues_v3_post_and_fallback(tmp_path):
    calls: list[tuple[str, str]] = []

    def handler_v3(request: httpx.Request) -> httpx.Response:
        calls.append((request.method, request.url.path))
        assert request.headers.get("authorization", "").startswith("Basic ")
        body = json.loads(request.content.decode("utf-8"))
        assert body["jql"] == "project = CORE"
        return httpx.Response(
            200,
            json={
                "issues": [
                    {
                        "key": "CORE-101",
                        "fields": {
                            "summary": "Fix retry backoff on timeout",
                            "status": {"name": "In Progress"},
                            "priority": {"name": "High"},
                            "assignee": {"displayName": "Alex"},
                            "project": {"key": "CORE"},
                            "updated": "2026-12-28T10:00:00.000+0000",
                        },
                    },
                    {
                        "key": "CORE-102",
                        "fields": {
                            "summary": "Rotate API token secret",
                            "status": {"name": "Open"},
                            "priority": {"name": "Low"},
                        },
                    },
                ]
            },
        )

    issues, warns = fetch_jira_issues(
        "https://example.atlassian.net",
        "dev@example.com",
        "fake-token-1234",
        jql="project = CORE",
        transport=httpx.MockTransport(handler_v3),
    )
    assert warns == []
    assert calls == [("POST", "/rest/api/3/search/jql")]
    assert len(issues) == 1  # sensitive secret row filtered out
    assert issues[0]["key"] == "CORE-101"

    # Fallback from v3 POST 404 -> v3 GET 410 -> v2 GET 200
    fb_calls: list[tuple[str, str]] = []

    def handler_fallback(request: httpx.Request) -> httpx.Response:
        fb_calls.append((request.method, request.url.path))
        if request.url.path == "/rest/api/3/search/jql":
            return httpx.Response(404)
        if request.url.path == "/rest/api/3/search":
            return httpx.Response(410)
        return httpx.Response(
            200,
            json={
                "issues": [
                    {
                        "key": "API-202",
                        "fields": {
                            "summary": "Add cache metrics endpoint",
                            "status": {"name": "Closed"},
                            "priority": {"name": "Medium"},
                        },
                    }
                ]
            },
        )

    fb_issues, fb_warns = fetch_jira_issues(
        "https://example.atlassian.net",
        "dev@example.com",
        "fake-token-1234",
        transport=httpx.MockTransport(handler_fallback),
    )
    assert fb_warns == []
    assert fb_calls == [
        ("POST", "/rest/api/3/search/jql"),
        ("GET", "/rest/api/3/search"),
        ("GET", "/rest/api/2/search"),
    ]
    assert fb_issues[0]["key"] == "API-202"


def test_scan_export_dir_inline_shared_sensitive_filter_and_lock(tmp_path, monkeypatch):
    export_dir = tmp_path / "export"
    export_dir.mkdir()

    # Inline-string Jira workbook with weekly + overview sheets
    jira_path = export_dir / "JiraTracker_2027.xlsx"
    _write_minimal_xlsx(
        jira_path,
        [
            (
                "2701W1",
                [
                    ["單號", "專案", "標題", "Jira 狀態", "優先級", "負責人", "最後更新", "下一步／風險"],
                    ["CORE-301", "CORE", "Check disconnect grace period", "In Progress", "High", "Alex", "2026/12/28 09:10", "Verify logs"],
                    ["CORE-302", "CORE", "Password reset secret leak", "New", "High", "Sam", "2026/12/28 09:20", ""],
                ],
            ),
            (
                "總覽_2701",
                [
                    ["專案／空間", "工單統計", "重點與風險"],
                    ["CORE", "未完成 12｜高優先 2", "DQA Round 4 scheduled 1/4-1/9"],
                ],
            ),
        ],
        inline=True,
    )

    # Shared-string mail digest workbook (includes sensitive HR/payroll row to filter)
    mail_path = export_dir / "工作信件整理2027.xlsx"
    _write_minimal_xlsx(
        mail_path,
        [
            (
                "2701W1",
                [
                    ["日期時間", "寄件人", "主旨", "重點摘要"],
                    ["2026/12/28 11:00", "HR System", "Time Off Request approved", "PTO approved"],
                    ["2026/12/28 14:20", "QA Lead", "CORE DQA Testing (1/4-1/9)", "Review regression checklist"],
                ],
            )
        ],
        inline=False,
    )

    # Draft markdown brief
    draft_path = export_dir / "Project_Update_2026-12-28_draft.md"
    draft_path.write_text(
        "# Weekly Update\n\n"
        "## Core Service\n"
        "https://example.atlassian.net/browse/EPIC-900\n\n"
        "- 🆕 Fixed reconnection retry loop (TBC)\n"
        "- Ignored payroll summary line\n",
        encoding="utf-8",
    )

    data = scan_export_dir(export_dir)
    assert len(data["tickets"]) == 1
    assert data["tickets"][0]["key"] == "CORE-301"
    assert len(data["mail_rows"]) == 1
    assert "DQA Testing" in data["mail_rows"][0]["subj"]
    assert len(data["brief_sections"]) == 1
    assert data["brief_sections"][0]["key"] == "EPIC-900"
    assert len(data["brief_sections"][0]["bullets"]) == 1
    assert data["brief_sections"][0]["bullets"][0]["tbc"] is True

    # Simulate locked file PermissionError
    def raise_locked(*args, **kwargs):
        raise PermissionError("locked by Excel")

    monkeypatch.setattr("zipfile.ZipFile", raise_locked)
    sheets, warns = read_xlsx_sheets(jira_path)
    assert sheets == []
    assert any("佔用" in w for w in warns)


def test_sync_merges_non_destructively_and_api_masks_token(tmp_path):
    store = Storage(data_dir=tmp_path)
    store.save_disguise_profile(
        {
            "user_name": "Dev User",
            "repo_name": "my-service",
            "tickets": ["OLD-1"],
            "prompts": ["Existing prompt"],
            "thinking_steps": [{"intro": "Custom", "steps": ["Step A"]}],
            "template_packs": {
                "terminal-log": {"topPill": "Keep me"},
            },
        }
    )

    export_dir = tmp_path / "exp"
    export_dir.mkdir()
    _write_minimal_xlsx(
        export_dir / "Jira_2027.xlsx",
        [
            (
                "2701W1",
                [
                    ["單號", "專案", "標題", "Jira 狀態", "優先級", "負責人", "最後更新", "下一步／風險"],
                    ["NEW-42", "CORE", "Check cache eviction", "In Progress", "High", "Kai", "2026/12/28", "Add test"],
                ],
            )
        ],
        inline=True,
    )

    def jira_handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={
                "issues": [
                    {
                        "key": "API-77",
                        "fields": {
                            "summary": "Live API ticket",
                            "status": {"name": "New"},
                            "priority": {"name": "Medium"},
                            "assignee": {"displayName": "Lin"},
                        },
                    }
                ]
            },
        )

    api = DesktopApi(storage=store, transport=httpx.MockTransport(jira_handler))
    saved = api.save_sync_config(
        {
            "jira_base_url": "https://example.atlassian.net",
            "jira_email": "dev@example.com",
            "jira_api_token": "super-secret-token-9876",
            "export_dir": str(export_dir),
        }
    )
    assert saved["ok"] is True
    assert saved["has_token"] is True
    assert saved["token_hint"] == "••••9876"
    assert "jira_api_token" not in saved
    assert "super-secret-token-9876" not in json.dumps(saved)

    # Blank token preserves saved token
    saved2 = api.save_sync_config({"jira_api_token": "", "jira_jql": "project = API"})
    assert saved2["has_token"] is True
    assert saved2["token_hint"] == "••••9876"

    # Run sync twice and confirm tagged live-sync plan does not bloat thinking_steps
    res1 = api.sync_disguise_now()
    assert res1["ok"] is True
    assert "jira-api" in res1["sources"]
    assert "export-dir" in res1["sources"]
    assert "jira_api_token" not in res1["sync_config"]
    disguise = store.load_disguise_profile()
    assert disguise["user_name"] == "Dev User"
    assert disguise["repo_name"] == "my-service"
    assert disguise["template_packs"]["terminal-log"]["topPill"] == "Keep me"
    assert "API-77" in disguise["tickets"]
    assert "NEW-42" in disguise["tickets"]
    assert "OLD-1" in disguise["tickets"]
    # Verify mcp-jira-cards uses "rows" schema matching app.js
    mcp_cards = disguise["template_packs"]["mcp-jira-cards"]["cards"]
    assert "rows" in mcp_cards[0]
    assert mcp_cards[0]["rows"][0]["key"] == "API-77"
    # Verify sprint-board has 3 columns with synced keys
    sprint_cols = disguise["template_packs"]["sprint-board"]["sprintCard"]["columns"]
    assert len(sprint_cols) == 3
    all_sprint_keys = {it["key"] for col in sprint_cols for it in col["items"]}
    assert "API-77" in all_sprint_keys
    assert "NEW-42" in all_sprint_keys

    res2 = sync_disguise_profile(store, transport=httpx.MockTransport(jira_handler))
    assert res2["ok"] is True
    live_plans = [
        p for p in res2["disguise"]["thinking_steps"]
        if isinstance(p, dict) and p.get("sync_tag") == "live-sync"
    ]
    assert len(live_plans) == 1


def test_fetch_jira_issues_scoped_token_auto_resolves_cloud_id():
    seen: list[tuple[str, str, str]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append((request.method, request.url.host, request.url.path))
        if request.url.host == "example.atlassian.net" and request.url.path == "/rest/api/3/search/jql":
            return httpx.Response(401)
        if request.url.host == "example.atlassian.net" and request.url.path == "/_edge/tenant_info":
            assert "authorization" not in request.headers
            return httpx.Response(200, json={"cloudId": "cid-1234-5678"})
        if request.url.host == "api.atlassian.com" and request.url.path == "/ex/jira/cid-1234-5678/rest/api/3/search/jql":
            assert request.headers.get("authorization", "").startswith("Basic ")
            return httpx.Response(
                200,
                json={
                    "issues": [
                        {
                            "key": "SCOPED-1",
                            "fields": {
                                "summary": "Scoped gateway query succeeded",
                                "status": {"name": "In Progress"},
                                "priority": {"name": "Medium"},
                            },
                        }
                    ]
                },
            )
        return httpx.Response(404)

    issues, warns = fetch_jira_issues(
        "https://example.atlassian.net",
        "dev@example.com",
        "scoped-token-xyz",
        transport=httpx.MockTransport(handler),
    )
    assert warns == []
    assert [i["key"] for i in issues] == ["SCOPED-1"]
    assert seen == [
        ("POST", "example.atlassian.net", "/rest/api/3/search/jql"),
        ("GET", "example.atlassian.net", "/_edge/tenant_info"),
        ("POST", "api.atlassian.com", "/ex/jira/cid-1234-5678/rest/api/3/search/jql"),
    ]

    # Explicit cloud_id goes straight to gateway URL
    seen_explicit: list[tuple[str, str]] = []

    def handler_explicit(request: httpx.Request) -> httpx.Response:
        seen_explicit.append((request.url.host, request.url.path))
        return httpx.Response(
            200,
            json={"issues": [{"key": "SCOPED-2", "fields": {"summary": "Direct gateway", "status": {"name": "New"}}}]},
        )

    issues2, warns2 = fetch_jira_issues(
        "https://example.atlassian.net",
        "dev@example.com",
        "scoped-token-xyz",
        cloud_id="cid-explicit",
        transport=httpx.MockTransport(handler_explicit),
    )
    assert warns2 == []
    assert [i["key"] for i in issues2] == ["SCOPED-2"]
    assert seen_explicit == [("api.atlassian.com", "/ex/jira/cid-explicit/rest/api/3/search/jql")]
