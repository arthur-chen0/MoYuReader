"""Local-only disguise profile sync from Jira REST API and local exported files.

All personal data and credentials stay strictly outside the repository under the
user's data directory (``disguise.json`` and ``sync.local.json``).
"""

from __future__ import annotations

import argparse
import json
import os
import re
import xml.etree.ElementTree as ET
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import httpx

from novel_reader.storage import Storage

_MAIN_NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
_REL_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
_NS = {"m": _MAIN_NS, "r": _REL_NS}

_CELL_REF_RE = re.compile(r"^([A-Za-z]+)")
_WEEK_SHEET_RE = re.compile(r"^\d{4}W\d{1,2}$", re.IGNORECASE)
_TICKET_KEY_RE = re.compile(r"\b([A-Z][A-Z0-9]+-\d+)\b")
_SENSITIVE_RE = re.compile(
    r"(password|密碼|client\s*secret|api\s*token|secret|token|payroll|薪水|薪資|"
    r"expense|費用報支|401\(k\)|time\s*off|leave\s*request|\bpto\b|vacation|請假|休假|"
    r"business\s*trip|出差|return\s*flight|機票|family|家人)",
    re.IGNORECASE,
)
_URL_RE = re.compile(r"https?://\S+")
_DATE_MD_RE = re.compile(r"(\d{1,2}/\d{1,2}(?:[–\-~]\d{1,2}/\d{1,2})?)")

DEFAULT_JIRA_JQL = "assignee = currentUser() OR watcher = currentUser() ORDER BY updated DESC"
DEFAULT_MAX_RESULTS = 25


def _col_index(cell_ref: str) -> int:
    match = _CELL_REF_RE.match(cell_ref or "")
    if not match:
        return 0
    idx = 0
    for ch in match.group(1).upper():
        idx = idx * 26 + (ord(ch) - ord("A") + 1)
    return max(0, idx - 1)


def _is_sensitive(text: str) -> bool:
    return bool(text and _SENSITIVE_RE.search(text))


def _truncate(text: str, limit: int = 88) -> str:
    cleaned = re.sub(r"\s+", " ", (text or "").replace("•", " ")).strip()
    if len(cleaned) <= limit:
        return cleaned
    return cleaned[: max(1, limit - 1)].rstrip() + "…"


def _short_date(raw: str) -> str:
    s = (raw or "").strip()
    if not s:
        return ""
    m = re.search(r"(\d{1,2})/(\d{1,2})(?:\s+(\d{1,2}:\d{2}))?", s)
    if m:
        mm, dd = m.group(1).zfill(2), m.group(2).zfill(2)
        return f"{mm}/{dd} {m.group(3)}" if m.group(3) else f"{mm}/{dd}"
    return s[:16]


def read_xlsx_sheets(path: Path) -> tuple[list[tuple[str, list[list[str]]]], list[str]]:
    """Read worksheets from an ``.xlsx`` archive using only stdlib zipfile/XML.

    Returns ``(sheets, warnings)`` where ``sheets`` is ``[(name, rows), ...]``.
    Locked, corrupt, or unreadable files return empty sheets with a warning.
    """
    warnings: list[str] = []
    sheets: list[tuple[str, list[list[str]]]] = []
    try:
        with zipfile.ZipFile(path, "r") as zf:
            names = set(zf.namelist())
            shared_strings: list[str] = []
            if "xl/sharedStrings.xml" in names:
                ss_root = ET.fromstring(zf.read("xl/sharedStrings.xml"))
                for si in ss_root.findall("m:si", _NS):
                    shared_strings.append("".join(t.text or "" for t in si.iter(f"{{{_MAIN_NS}}}t")))

            if "xl/workbook.xml" not in names or "xl/_rels/workbook.xml.rels" not in names:
                warnings.append(f"跳過格式不完整的活頁簿：{path.name}")
                return [], warnings

            wb_root = ET.fromstring(zf.read("xl/workbook.xml"))
            rels_root = ET.fromstring(zf.read("xl/_rels/workbook.xml.rels"))
            rel_map: dict[str, str] = {}
            for rel in rels_root:
                rid = rel.attrib.get("Id", "")
                target = rel.attrib.get("Target", "")
                if rid and target:
                    rel_map[rid] = target

            for sheet_el in wb_root.findall(".//m:sheet", _NS):
                sheet_name = sheet_el.attrib.get("name", "Sheet")
                rid = sheet_el.attrib.get(f"{{{_REL_NS}}}id", "")
                target = rel_map.get(rid, "").lstrip("/")
                if not target:
                    continue
                if not target.startswith("xl/"):
                    target = f"xl/{target}"
                if target not in names:
                    continue

                s_root = ET.fromstring(zf.read(target))
                rows: list[list[str]] = []
                for row_el in s_root.findall(".//m:sheetData/m:row", _NS):
                    cells_by_idx: dict[int, str] = {}
                    max_col = -1
                    next_col = 0
                    for c_el in row_el.findall("m:c", _NS):
                        ref = c_el.attrib.get("r", "")
                        col_idx = _col_index(ref) if ref else next_col
                        next_col = col_idx + 1
                        ctype = c_el.attrib.get("t", "")
                        val = ""
                        if ctype == "s":
                            v_el = c_el.find("m:v", _NS)
                            if v_el is not None and v_el.text is not None:
                                try:
                                    s_idx = int(v_el.text)
                                    val = shared_strings[s_idx] if 0 <= s_idx < len(shared_strings) else ""
                                except ValueError:
                                    val = ""
                        elif ctype == "inlineStr":
                            is_el = c_el.find("m:is", _NS)
                            if is_el is not None:
                                val = "".join(t.text or "" for t in is_el.iter(f"{{{_MAIN_NS}}}t"))
                        else:
                            v_el = c_el.find("m:v", _NS)
                            if v_el is not None and v_el.text is not None:
                                val = v_el.text
                        cells_by_idx[col_idx] = val.strip()
                        if col_idx > max_col:
                            max_col = col_idx

                    if max_col >= 0:
                        row = [cells_by_idx.get(i, "") for i in range(max_col + 1)]
                        if any(cell for cell in row):
                            rows.append(row)
                sheets.append((sheet_name, rows))
    except PermissionError:
        warnings.append(f"檔案目前被佔用（可能正在 Excel 開啟），已略過：{path.name}")
    except (OSError, zipfile.BadZipFile, ET.ParseError) as exc:
        warnings.append(f"無法讀取 {path.name}：{exc}")
    return sheets, warnings


def _pick_latest_file(directory: Path, patterns: list[str]) -> Path | None:
    candidates: list[Path] = []
    seen: set[Path] = set()
    for pat in patterns:
        for p in directory.glob(pat):
            if not p.is_file() or p.name.startswith("~$"):
                continue
            rp = p.resolve()
            if rp not in seen:
                seen.add(rp)
                candidates.append(p)
    if not candidates:
        return None
    candidates.sort(key=lambda item: item.stat().st_mtime, reverse=True)
    return candidates[0]


def _pick_latest_week_sheet(sheets: list[tuple[str, list[list[str]]]]) -> tuple[str, list[list[str]]] | None:
    if not sheets:
        return None
    weekly = [s for s in sheets if _WEEK_SHEET_RE.match(s[0])]
    if weekly:
        weekly.sort(key=lambda item: item[0], reverse=True)
        return weekly[0]
    non_overview = [s for s in sheets if "總覽" not in s[0] and "overview" not in s[0].lower()]
    return non_overview[0] if non_overview else sheets[0]


def _map_row(headers: list[str], row: list[str]) -> dict[str, str]:
    out: dict[str, str] = {}
    for i, h in enumerate(headers):
        key = h.strip()
        if key:
            out[key] = row[i].strip() if i < len(row) else ""
    return out


def _status_tone(status: str) -> str:
    low = (status or "").lower()
    if any(k in low for k in ("closed", "done", "resolved", "complete", "已結案")):
        return "closed"
    if any(k in low for k in ("review", "qa", "dqa", "verify", "驗收")):
        return "review"
    if any(k in low for k in ("progress", "analyz", "fix", "block", "進行")):
        return "progress"
    if "new" in low or "open" in low:
        return "new-solid"
    return "new-outline"


def _normalize_api_issue(issue: dict[str, Any]) -> dict[str, Any] | None:
    key = str(issue.get("key") or "").strip()
    fields = issue.get("fields") if isinstance(issue.get("fields"), dict) else {}
    summary = str(fields.get("summary") or "").strip()
    if not key or not summary or _is_sensitive(summary):
        return None

    status_obj = fields.get("status")
    status = str(status_obj.get("name") or "") if isinstance(status_obj, dict) else str(status_obj or "")
    priority_obj = fields.get("priority")
    priority = str(priority_obj.get("name") or "") if isinstance(priority_obj, dict) else str(priority_obj or "")
    assignee_obj = fields.get("assignee")
    assignee = str(assignee_obj.get("displayName") or "") if isinstance(assignee_obj, dict) else str(assignee_obj or "")
    project_obj = fields.get("project")
    project = (
        str(project_obj.get("key") or project_obj.get("name") or "")
        if isinstance(project_obj, dict)
        else key.split("-")[0]
    )
    updated = str(fields.get("updated") or "")[:10]
    return {
        "key": key,
        "project": project,
        "title": _truncate(summary, 96),
        "status": status or "Open",
        "priority": priority or "Medium",
        "assignee": assignee,
        "updated": updated,
        "source": "jira-api",
    }


def _extract_jql_response(
    client: httpx.Client,
    api_root: str,
    query: str,
    limit: int,
    fields: list[str],
) -> httpx.Response:
    headers = {"Accept": "application/json", "Content-Type": "application/json"}
    resp = client.post(
        f"{api_root}/rest/api/3/search/jql",
        headers=headers,
        json={"jql": query, "maxResults": limit, "fields": fields},
    )
    if resp.status_code in (404, 405, 410):
        for fallback_path in ("/rest/api/3/search", "/rest/api/2/search"):
            resp = client.get(
                f"{api_root}{fallback_path}",
                headers={"Accept": "application/json"},
                params={"jql": query, "maxResults": limit, "fields": ",".join(fields)},
            )
            if resp.status_code not in (404, 405, 410):
                break
    return resp


def _resolve_jira_cloud_id(
    base_url: str,
    auth: tuple[str, str],
    transport: httpx.BaseTransport | None = None,
) -> str:
    """Resolve Atlassian Cloud ID for scoped API tokens via tenant_info or accessible-resources."""
    normalized_base = (base_url or "").strip().rstrip("/").lower()
    # 1. Unauthenticated edge tenant info endpoint
    try:
        with httpx.Client(timeout=15.0, transport=transport) as client:
            resp = client.get(
                f"{base_url.rstrip('/')}/_edge/tenant_info",
                headers={"Accept": "application/json"},
            )
            if resp.status_code == 200:
                data = resp.json()
                cid = str(data.get("cloudId") or "").strip() if isinstance(data, dict) else ""
                if cid:
                    return cid
    except (httpx.HTTPError, ValueError):
        pass

    # 2. Fallback: accessible-resources with Basic Auth
    try:
        with httpx.Client(timeout=15.0, auth=auth, transport=transport) as client:
            resp = client.get(
                "https://api.atlassian.com/oauth/token/accessible-resources",
                headers={"Accept": "application/json"},
            )
            if resp.status_code == 200:
                items = resp.json()
                if isinstance(items, list) and items:
                    for item in items:
                        if not isinstance(item, dict):
                            continue
                        site_url = str(item.get("url") or "").strip().rstrip("/").lower()
                        if site_url and site_url == normalized_base:
                            cid = str(item.get("id") or "").strip()
                            if cid:
                                return cid
                    if len(items) == 1 and isinstance(items[0], dict):
                        return str(items[0].get("id") or "").strip()
    except (httpx.HTTPError, ValueError):
        pass
    return ""


def fetch_jira_issues(
    base_url: str,
    email: str,
    api_token: str,
    jql: str = DEFAULT_JIRA_JQL,
    max_results: int = DEFAULT_MAX_RESULTS,
    cloud_id: str = "",
    transport: httpx.BaseTransport | None = None,
) -> tuple[list[dict[str, Any]], list[str]]:
    """Fetch Jira issues via REST API (supports classic and scoped API tokens with Cloud ID)."""
    base = (base_url or "").strip().rstrip("/")
    user = (email or "").strip()
    token = (api_token or "").strip()
    cid = (cloud_id or "").strip()
    if not base or not user or not token:
        return [], []

    fields = ["summary", "status", "assignee", "priority", "project", "issuetype", "updated"]
    limit = max(1, min(100, int(max_results or DEFAULT_MAX_RESULTS)))
    query = (jql or "").strip() or DEFAULT_JIRA_JQL
    warnings: list[str] = []
    is_gateway = "api.atlassian.com/ex/jira/" in base.lower()
    api_root = f"https://api.atlassian.com/ex/jira/{cid}" if (cid and not is_gateway) else base

    try:
        with httpx.Client(timeout=20.0, auth=(user, token), transport=transport) as client:
            resp = _extract_jql_response(client, api_root, query, limit, fields)

            # Scoped API tokens require api.atlassian.com/ex/jira/{cloudId}; auto-resolve on 401/403
            if resp.status_code in (401, 403) and not is_gateway and not cid:
                resolved_cid = _resolve_jira_cloud_id(base, (user, token), transport=transport)
                if resolved_cid:
                    gateway_root = f"https://api.atlassian.com/ex/jira/{resolved_cid}"
                    resp = _extract_jql_response(client, gateway_root, query, limit, fields)

            if resp.status_code in (401, 403):
                warnings.append(
                    f"Jira API 驗證失敗（HTTP {resp.status_code}），請檢查 Email、API Token 與 read:jira-work 權限。"
                )
                return [], warnings
            if resp.status_code >= 400:
                warnings.append(f"Jira API 查詢失敗（HTTP {resp.status_code}）。")
                return [], warnings

            payload = resp.json()
    except (httpx.HTTPError, ValueError) as exc:
        warnings.append(f"Jira API 連線失敗：{exc}")
        return [], warnings

    raw_issues = payload.get("issues") if isinstance(payload, dict) else []
    issues: list[dict[str, Any]] = []
    for item in raw_issues if isinstance(raw_issues, list) else []:
        if isinstance(item, dict):
            norm = _normalize_api_issue(item)
            if norm is not None:
                issues.append(norm)
    return issues, warnings


def _parse_draft_markdown(path: Path) -> list[dict[str, Any]]:
    sections: list[dict[str, Any]] = []
    try:
        text = path.read_text(encoding="utf-8")
    except OSError:
        return sections

    current: dict[str, Any] | None = None
    for raw_line in text.splitlines():
        line = raw_line.strip()
        if line.startswith("## "):
            if current and current["bullets"]:
                sections.append(current)
            title = line[3:].strip()
            current = {"title": title, "key": "", "isNew": False, "bullets": []}
            continue
        if current is None:
            continue
        if not current["key"] and line.startswith("http"):
            km = _TICKET_KEY_RE.search(line)
            if km:
                current["key"] = km.group(1)
            continue
        if line.startswith("- "):
            body = line[2:].strip()
            if _is_sensitive(body):
                continue
            is_new = "🆕" in body
            is_tbc = "(TBC)" in body or "TBC" in body
            body = body.replace("🆕", "").strip()
            body = _URL_RE.sub("", body).strip()
            body = re.sub(r"\*\([^)]*\)\*", "", body).strip()
            body = re.sub(r"\s{2,}", " ", body)
            if is_new:
                current["isNew"] = True
            if body and len(current["bullets"]) < 3:
                bullet: dict[str, Any] = {"text": _truncate(body, 118)}
                if is_tbc:
                    bullet["tbc"] = True
                current["bullets"].append(bullet)

    if current and current["bullets"]:
        sections.append(current)
    return sections[:4]


def scan_export_dir(export_dir: Path) -> dict[str, Any]:
    """Scan a local export folder for the latest mail, Jira, NPD, and draft markdown files."""
    result: dict[str, Any] = {
        "files_used": [],
        "warnings": [],
        "tickets": [],
        "jira_overview": [],
        "mail_rows": [],
        "npd_rows": [],
        "brief_sections": [],
        "brief_file": "",
        "dqa_rows": [],
        "week_label": "",
    }
    if not export_dir or not export_dir.exists() or not export_dir.is_dir():
        if export_dir:
            result["warnings"].append(f"找不到本機匯出資料夾：{export_dir}")
        return result

    # 1. Jira tracker workbook
    jira_file = _pick_latest_file(export_dir, ["*Jira*.xlsx", "*jira*.xlsx"])
    if jira_file is not None:
        sheets, warns = read_xlsx_sheets(jira_file)
        result["warnings"].extend(warns)
        if sheets:
            result["files_used"].append(jira_file.name)
            picked = _pick_latest_week_sheet(sheets)
            if picked is not None:
                sheet_name, rows = picked
                if _WEEK_SHEET_RE.match(sheet_name):
                    result["week_label"] = sheet_name
                if len(rows) >= 2:
                    headers = rows[0]
                    for raw_row in rows[1:]:
                        if _is_sensitive(" ".join(raw_row)):
                            continue
                        rec = _map_row(headers, raw_row)
                        key = rec.get("單號") or rec.get("Key") or ""
                        title = rec.get("標題") or rec.get("Summary") or ""
                        if not key or not title:
                            continue
                        result["tickets"].append(
                            {
                                "key": key,
                                "project": rec.get("專案") or key.split("-")[0],
                                "title": _truncate(title, 96),
                                "status": rec.get("Jira 狀態") or rec.get("狀態") or "Open",
                                "priority": rec.get("優先級") or "Medium",
                                "assignee": rec.get("負責人") or "",
                                "updated": _short_date(rec.get("最後更新") or ""),
                                "next_step": _truncate(rec.get("下一步／風險") or "", 72),
                                "source": "jira-xlsx",
                            }
                        )
            for sname, rows in sheets:
                if ("總覽" in sname or "overview" in sname.lower()) and len(rows) >= 2:
                    headers = rows[0]
                    for raw_row in rows[1:]:
                        if _is_sensitive(" ".join(raw_row)):
                            continue
                        rec = _map_row(headers, raw_row)
                        proj = rec.get("專案／空間") or rec.get("專案") or ""
                        stat = rec.get("工單統計") or ""
                        risk = rec.get("重點與風險") or ""
                        if proj and (stat or risk):
                            result["jira_overview"].append(
                                {
                                    "project": proj,
                                    "stats": stat,
                                    "notes": _truncate(risk, 90),
                                }
                            )
                            if "dqa" in risk.lower() or "qa" in risk.lower():
                                dm = _DATE_MD_RE.search(risk)
                                result["dqa_rows"].append(
                                    {
                                        "proj": proj,
                                        "round": "Active Round",
                                        "dates": dm.group(1) if dm else "TBD",
                                        "owner": "DQA",
                                        "pass": 68,
                                        "open": 24,
                                        "block": 8,
                                    }
                                )

    # 2. Mail digest & reply workbooks
    for pattern, kind in (
        (["*信件整理*.xlsx", "*mail*.xlsx"], "in"),
        (["*回信整理*.xlsx", "*reply*.xlsx"], "out"),
    ):
        mail_file = _pick_latest_file(export_dir, pattern)
        if mail_file is None:
            continue
        sheets, warns = read_xlsx_sheets(mail_file)
        result["warnings"].extend(warns)
        if not sheets:
            continue
        result["files_used"].append(mail_file.name)
        picked = _pick_latest_week_sheet(sheets)
        if picked is None:
            continue
        sname, rows = picked
        if not result["week_label"] and _WEEK_SHEET_RE.match(sname):
            result["week_label"] = sname
        if len(rows) < 2:
            continue
        headers = rows[0]
        for raw_row in rows[1:]:
            joined = " ".join(raw_row)
            if _is_sensitive(joined):
                continue
            rec = _map_row(headers, raw_row)
            dt = rec.get("日期時間") or rec.get("日期") or ""
            person = rec.get("寄件人") or rec.get("收件人") or ""
            subj = rec.get("主旨") or ""
            if not subj:
                continue
            low = (subj + " " + joined).lower()
            if "urgent" in low or "fail" in low or "blocker" in low:
                tag, tone = "URGENT", "urgent"
            elif kind == "out":
                tag, tone = "SENT", "fyi"
            elif any(w in low for w in ("review", "action", "reply", "回覆", "確認", "request")):
                tag, tone = "ACTION", "action"
            else:
                tag, tone = "FYI", "fyi"
            result["mail_rows"].append(
                {
                    "time": _short_date(dt) or "Recent",
                    "sender": _truncate(person, 24),
                    "subj": _truncate(subj, 66),
                    "tag": tag,
                    "tone": tone,
                }
            )
            if any(k in low for k in ("dqa", "testing", "qa round")):
                dm = _DATE_MD_RE.search(subj)
                proj_match = _TICKET_KEY_RE.search(subj)
                proj_label = proj_match.group(1) if proj_match else subj.split(":")[0][:18]
                result["dqa_rows"].append(
                    {
                        "proj": _truncate(proj_label, 18),
                        "round": "Test Round",
                        "dates": dm.group(1) if dm else "Recent",
                        "owner": _truncate(person, 12) or "QA",
                        "pass": 62,
                        "open": 28,
                        "block": 10,
                    }
                )

    # 3. NPD / Schedule workbook (optional — may be archived on rollover)
    npd_file = _pick_latest_file(export_dir, ["*NPD*.xlsx", "*時程*.xlsx", "*schedule*.xlsx"])
    if npd_file is not None:
        sheets, warns = read_xlsx_sheets(npd_file)
        result["warnings"].extend(warns)
        if sheets:
            result["files_used"].append(npd_file.name)
            picked = _pick_latest_week_sheet(sheets)
            if picked is not None and len(picked[1]) >= 2:
                headers = picked[1][0]
                for raw_row in picked[1][1:]:
                    if _is_sensitive(" ".join(raw_row)):
                        continue
                    rec = _map_row(headers, raw_row)
                    name = rec.get("專案") or rec.get("機種") or (raw_row[0] if raw_row else "")
                    gate = rec.get("下一關卡") or rec.get("里程碑") or (raw_row[1] if len(raw_row) > 1 else "")
                    date_val = rec.get("日期") or rec.get("預計日期") or ""
                    if name and gate:
                        result["npd_rows"].append(
                            {
                                "name": _truncate(name, 26),
                                "next": _truncate(gate, 26),
                                "date": _short_date(date_val) or "TBD",
                                "pct": 70,
                                "badge": "On Track",
                                "tone": "ok",
                            }
                        )

    # 4. Weekly draft markdown
    draft_file = _pick_latest_file(export_dir, ["*_draft.md", "*Update*.md", "*update*.md"])
    if draft_file is not None:
        sections = _parse_draft_markdown(draft_file)
        if sections:
            result["files_used"].append(draft_file.name)
            result["brief_file"] = draft_file.name
            result["brief_sections"] = sections

    # 5. Touch optional todo file gently only to detect lock warnings? No — only scan targeted categories.
    return result


def _merge_unique_str(existing: list[Any], additions: list[str], cap: int) -> list[str]:
    out: list[str] = []
    seen: set[str] = set()
    for item in [*(str(x).strip() for x in additions), *(str(x).strip() for x in existing)]:
        if not item or item in seen or _is_sensitive(item):
            continue
        seen.add(item)
        out.append(item)
        if len(out) >= cap:
            break
    return out


def _build_mcp_cards(issues: list[dict[str, Any]]) -> list[dict[str, Any]]:
    if not issues:
        return []
    cards: list[dict[str, Any]] = []
    first = issues[0]
    cards.append(
        {
            "rows": [
                {
                    "key": first["key"],
                    "summary": first["title"],
                    "status": first["status"],
                    "tone": _status_tone(first["status"]),
                    "avatar": (first.get("assignee") or first["key"])[:1].upper(),
                    "warm": True,
                    "checked": False,
                }
            ]
        }
    )
    if len(issues) > 1:
        cards.append({"collapsed": True})
    mid = issues[1:6]
    if mid:
        cards.append(
            {
                "warn": any("high" in str(it.get("priority", "")).lower() for it in mid),
                "rows": [
                    {
                        "key": it["key"],
                        "summary": it["title"],
                        "status": it["status"],
                        "tone": _status_tone(it["status"]),
                        "avatar": (it.get("assignee") or it["key"])[:1].upper(),
                        "warm": idx == 0,
                        "checked": "progress" in _status_tone(it["status"]),
                    }
                    for idx, it in enumerate(mid)
                ],
            }
        )
    tail = issues[6:9]
    if tail:
        cards.append(
            {
                "rows": [
                    {
                        "key": it["key"],
                        "summary": it["title"],
                        "status": it["status"],
                        "tone": _status_tone(it["status"]),
                        "avatar": (it.get("assignee") or it["key"])[:1].upper(),
                        "warm": idx == 0,
                        "checked": "review" in _status_tone(it["status"]),
                    }
                    for idx, it in enumerate(tail)
                ]
            }
        )
    return cards


def _build_sprint_board(issues: list[dict[str, Any]], week_label: str = "") -> dict[str, Any]:
    todo: list[dict[str, str]] = []
    in_prog: list[dict[str, str]] = []
    done_review: list[dict[str, str]] = []
    for it in issues:
        tone = _status_tone(str(it.get("status") or ""))
        item = {"key": str(it.get("key") or ""), "title": _truncate(str(it.get("title") or ""), 44)}
        if tone in ("closed", "review"):
            done_review.append(item)
        elif tone == "progress":
            in_prog.append(item)
        else:
            todo.append(item)
    total = max(1, len(todo) + len(in_prog) + len(done_review))
    pct = max(8, min(100, round((len(done_review) / total) * 100)))
    title = f"Sprint Board · {week_label}" if week_label else "Sprint Board · Active Issues"
    return {
        "title": title,
        "meta": f"{len(done_review)}/{len(issues)} review+done ({pct}%)",
        "pct": pct,
        "columns": [
            {"name": "To Do", "tone": "todo", "count": len(todo), "items": todo[:4]},
            {"name": "In Progress", "tone": "prog", "count": len(in_prog), "items": in_prog[:4]},
            {"name": "Review & Done", "tone": "done", "count": len(done_review), "items": done_review[:4]},
        ],
    }


def _resolve_config(storage: Storage, config_override: dict[str, Any] | None = None) -> dict[str, Any]:
    saved = storage.load_sync_config()
    cfg: dict[str, Any] = {
        "jira_base_url": str(saved.get("jira_base_url") or ""),
        "jira_email": str(saved.get("jira_email") or ""),
        "jira_api_token": str(saved.get("jira_api_token") or ""),
        "jira_cloud_id": str(saved.get("jira_cloud_id") or ""),
        "jira_jql": str(saved.get("jira_jql") or DEFAULT_JIRA_JQL),
        "jira_max_results": int(saved.get("jira_max_results") or DEFAULT_MAX_RESULTS),
        "export_dir": str(saved.get("export_dir") or ""),
    }

    env_map = {
        "jira_base_url": "JIRA_BASE_URL",
        "jira_email": "JIRA_EMAIL",
        "jira_api_token": "JIRA_API_TOKEN",
        "jira_cloud_id": "JIRA_CLOUD_ID",
        "jira_jql": "JIRA_JQL",
        "export_dir": "MOYU_EXPORT_DIR",
    }
    for key, env_name in env_map.items():
        val = os.environ.get(env_name, "").strip()
        if val:
            cfg[key] = val

    if config_override:
        for key in ("jira_base_url", "jira_email", "jira_api_token", "jira_cloud_id", "jira_jql", "export_dir"):
            if key in config_override and config_override[key] is not None:
                val = str(config_override[key]).strip()
                if key == "jira_api_token" and not val and not config_override.get("clear_token"):
                    continue
                cfg[key] = val
        if "jira_max_results" in config_override and config_override["jira_max_results"]:
            cfg["jira_max_results"] = max(1, min(100, int(config_override["jira_max_results"])))

    return cfg


def sync_disguise_profile(
    storage: Storage,
    config_override: dict[str, Any] | None = None,
    transport: httpx.BaseTransport | None = None,
) -> dict[str, Any]:
    """Sync live Jira API and/or local export folder into ``disguise.json``."""
    cfg = _resolve_config(storage, config_override)
    disguise = storage.load_disguise_profile()
    warnings: list[str] = []
    sources: list[str] = []

    # 1. Jira REST API (optional)
    api_issues: list[dict[str, Any]] = []
    if cfg["jira_base_url"] and cfg["jira_email"] and cfg["jira_api_token"]:
        api_issues, j_warns = fetch_jira_issues(
            cfg["jira_base_url"],
            cfg["jira_email"],
            cfg["jira_api_token"],
            jql=cfg["jira_jql"],
            max_results=cfg["jira_max_results"],
            cloud_id=cfg["jira_cloud_id"],
            transport=transport,
        )
        warnings.extend(j_warns)
        if api_issues:
            sources.append("jira-api")

    # 2. Local export directory (optional)
    export_data: dict[str, Any] = {
        "files_used": [],
        "warnings": [],
        "tickets": [],
        "jira_overview": [],
        "mail_rows": [],
        "npd_rows": [],
        "brief_sections": [],
        "brief_file": "",
        "dqa_rows": [],
        "week_label": "",
    }
    if cfg["export_dir"]:
        export_data = scan_export_dir(Path(cfg["export_dir"]))
        warnings.extend(export_data["warnings"])
        if export_data["files_used"]:
            sources.append("export-dir")

    # Merge issues: Jira API takes precedence over xlsx rows for the same key
    issues_by_key: dict[str, dict[str, Any]] = {}
    ordered_issues: list[dict[str, Any]] = []
    for item in [*api_issues, *export_data["tickets"]]:
        k = item["key"]
        if k in issues_by_key:
            continue
        issues_by_key[k] = item
        ordered_issues.append(item)

    if not ordered_issues and not export_data["mail_rows"] and not export_data["brief_sections"] and not export_data["npd_rows"]:
        return {
            "ok": False,
            "warnings": warnings or ["沒有找到可同步的 Jira 或本機匯出資料。"],
            "sources": sources,
            "files_used": export_data["files_used"],
            "counts": {},
            "disguise": disguise,
        }

    # Merge non-destructively into disguise.json
    template_packs = disguise.get("template_packs")
    if not isinstance(template_packs, dict):
        template_packs = {}
    disguise["template_packs"] = template_packs

    if ordered_issues:
        new_keys = [it["key"] for it in ordered_issues]
        existing_tickets = disguise.get("tickets") if isinstance(disguise.get("tickets"), list) else []
        disguise["tickets"] = _merge_unique_str(existing_tickets, new_keys, cap=30)

        # Update mcp-jira-cards pack
        cards = _build_mcp_cards(ordered_issues)
        if cards:
            mcp_pack = dict(template_packs.get("mcp-jira-cards") or {})
            mcp_pack["cards"] = cards
            mcp_pack.setdefault("topPill", f"Queried {len(ordered_issues)} active Jira issues ›")
            template_packs["mcp-jira-cards"] = mcp_pack

        # Update sprint-board pack
        sprint_pack = dict(template_packs.get("sprint-board") or {})
        sprint_pack["sprintCard"] = _build_sprint_board(ordered_issues, export_data["week_label"])
        sprint_pack.setdefault("topPill", f"Loaded sprint board ({len(ordered_issues)} issues) ›")
        template_packs["sprint-board"] = sprint_pack

    # Update tables[0] from Jira overview when available
    if export_data["jira_overview"]:
        tables = disguise.get("tables") if isinstance(disguise.get("tables"), list) else []
        overview_table = {
            "headers": ["專案／空間", "工單統計", "重點與風險"],
            "rows": [
                [row["project"], row["stats"], row["notes"]]
                for row in export_data["jira_overview"][:6]
            ],
        }
        if tables:
            tables[0] = overview_table
        else:
            tables = [overview_table]
        disguise["tables"] = tables

    # Update mail-digest template pack
    if export_data["mail_rows"]:
        week_tag = export_data["week_label"] or "Latest"
        mail_pack = dict(template_packs.get("mail-digest") or {})
        action_cnt = sum(1 for r in export_data["mail_rows"] if r["tag"] in ("ACTION", "URGENT"))
        mail_pack["topPill"] = f"Synced inbox digest ({len(export_data['mail_rows'])} items, {action_cnt} action) ›"
        mail_pack["mailCard"] = {
            "title": f"Mail Sync · {week_tag} Digest",
            "meta": f"{action_cnt} action · {len(export_data['mail_rows'])} items",
            "rows": export_data["mail_rows"][:6],
        }
        template_packs["mail-digest"] = mail_pack

    # Update npd-schedule only if NPD file actually existed
    if export_data["npd_rows"]:
        npd_pack = dict(template_packs.get("npd-schedule") or {})
        npd_pack["gateCard"] = {
            "title": "Project Milestones · Gate Tracker",
            "meta": export_data["week_label"] or "Synced",
            "rows": export_data["npd_rows"][:5],
        }
        template_packs["npd-schedule"] = npd_pack

    # Update weekly-project-brief from newest *_draft.md
    if export_data["brief_sections"]:
        brief_pack = dict(template_packs.get("weekly-project-brief") or {})
        brief_pack["briefCard"] = {
            "crumb": f"wiki / updates / {export_data['brief_file']}",
            "meta": "Synced Draft",
            "sections": export_data["brief_sections"],
        }
        template_packs["weekly-project-brief"] = brief_pack

    # Update dqa-test-matrix if DQA rows discovered
    if export_data["dqa_rows"]:
        dedup_dqa: list[dict[str, Any]] = []
        seen_proj: set[str] = set()
        for row in export_data["dqa_rows"]:
            if row["proj"] in seen_proj:
                continue
            seen_proj.add(row["proj"])
            dedup_dqa.append(row)
        if dedup_dqa:
            dqa_pack = dict(template_packs.get("dqa-test-matrix") or {})
            dqa_pack["qaCard"] = {
                "title": "DQA Testing Plan · Active Rounds",
                "meta": export_data["week_label"] or "Synced",
                "rows": dedup_dqa[:5],
            }
            template_packs["dqa-test-matrix"] = dqa_pack

    # Merge prompts (capped at 18 unique)
    new_prompts: list[str] = []
    for it in ordered_issues[:4]:
        new_prompts.append(f"幫我確認 {it['key']} 的最新狀態與下一步")
    if export_data["week_label"]:
        new_prompts.append(f"整理 {export_data['week_label']} 的 Jira 與信件待辦")
    if new_prompts:
        existing_prompts = disguise.get("prompts") if isinstance(disguise.get("prompts"), list) else []
        disguise["prompts"] = _merge_unique_str(existing_prompts, new_prompts, cap=18)

    # Replace/prepend tagged live-sync thinking plan without bloating list
    week_label = export_data["week_label"] or datetime.now().strftime("%Y-%m-%d")
    sync_steps = [
        f"Parse {week_label} mail export and tracker status",
        "Check open and high-priority Jira tickets",
    ]
    if ordered_issues:
        sync_steps.append(f"Requery {ordered_issues[0]['key']} and related ticket updates")
    if export_data["brief_sections"]:
        sync_steps.append("Cross-check weekly project draft notes")
    sync_steps.append("Summarize blockers and next review actions")
    synced_plan = {
        "sync_tag": "live-sync",
        "intro": f"已同步 {week_label} 最新工單與信件摘要，接著比對高優先項目與待回覆事項。",
        "steps": sync_steps,
    }
    existing_plans = disguise.get("thinking_steps") if isinstance(disguise.get("thinking_steps"), list) else []
    kept_plans = [
        p for p in existing_plans
        if not (isinstance(p, dict) and p.get("sync_tag") == "live-sync")
    ]
    disguise["thinking_steps"] = [synced_plan, *kept_plans][:8]

    counts = {
        "tickets": len(ordered_issues),
        "jira_api": len(api_issues),
        "mail_rows": len(export_data["mail_rows"]),
        "brief_sections": len(export_data["brief_sections"]),
        "npd_rows": len(export_data["npd_rows"]),
        "dqa_rows": len(export_data["dqa_rows"]),
        "template_packs": len(template_packs),
    }
    disguise["sync_meta"] = {
        "last_synced_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "sources": sources,
        "files_used": export_data["files_used"],
        "counts": counts,
    }

    storage.save_disguise_profile(disguise)
    return {
        "ok": True,
        "warnings": warnings,
        "sources": sources,
        "files_used": export_data["files_used"],
        "counts": counts,
        "disguise": disguise,
    }


def cli_main(argv: list[str] | None = None) -> int:
    """CLI entry point for ``moyu-sync-disguise``."""
    parser = argparse.ArgumentParser(
        description="Sync local disguise.json from Jira REST API and/or a local export folder."
    )
    parser.add_argument("--export-dir", default="", help="Override local export folder path.")
    parser.add_argument("--jql", default="", help="Override Jira JQL query.")
    args = parser.parse_args(argv)

    override: dict[str, Any] = {}
    if args.export_dir:
        override["export_dir"] = args.export_dir
    if args.jql:
        override["jira_jql"] = args.jql

    storage = Storage()
    res = sync_disguise_profile(storage, config_override=override or None)
    summary = {
        "ok": res["ok"],
        "sources": res["sources"],
        "files_used": res["files_used"],
        "counts": res["counts"],
        "warnings": res["warnings"],
        "disguise_path": str(storage.disguise_path),
    }
    print(json.dumps(summary, ensure_ascii=False, indent=2))
    return 0 if res["ok"] else 1


if __name__ == "__main__":
    raise SystemExit(cli_main())
