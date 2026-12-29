# MoYuReader（摸魚閱讀器）

![Python 3.11+](https://img.shields.io/badge/Python-3.11%2B-3776AB?logo=python&logoColor=white)
![Textual TUI](https://img.shields.io/badge/TUI-Textual-0f172a)
![Desktop WebView2](https://img.shields.io/badge/Desktop-pywebview-1e1e1d)
![OpenCC](https://img.shields.io/badge/CJK-OpenCC%20%2B%20wcwidth-4ade80)
![uv](https://img.shields.io/badge/Package%20Manager-uv-6366f1)
[![CI](https://github.com/arthur-chen0/MoYuReader/actions/workflows/ci.yml/badge.svg)](https://github.com/arthur-chen0/MoYuReader/actions/workflows/ci.yml)

**MoYuReader** 是專為開發者與文字閱讀愛好者打造的雙介面中文小說閱讀器：提供 **全螢幕終端機 TUI 版 (`moyu-reader`)** 與 **仿 Claude 桌面視窗版 (`moyu-reader-app`)**，支援多站點小說爬取、DOM＋正則多層去廣告、中文排版優化、即時繁簡轉換、SQLite 書架進度記憶，以及隨時切換的老闆鍵偽裝模式。

> 線上互動式介紹與模擬器：[https://arthur-chen0.github.io/MoYuReader/](https://arthur-chen0.github.io/MoYuReader/)（原始檔位於 [docs/index.html](docs/index.html)）

---

## 介面預覽

### 桌面版 — Claude 偽裝閱讀模式（26 套隨機模板＋思考任務清單＋即時打字偽裝）
![MoYuReader Claude 偽裝閱讀模式](docs/assets/desktop-camouflage.png)

### 桌面版 — 一鍵老闆鍵（`F12`）＋ 左側目錄專案偽裝
![MoYuReader 老闆鍵與左側目錄偽裝](docs/assets/desktop-boss.png)

### 終端機 TUI 版 — 靠左自適應滿版與去廣告排版
![MoYuReader 終端機 TUI 版](docs/assets/tui-demo.png)

---

## 雙版本總覽

### 1. 終端機 TUI 版（`novel-reader`）
- **純鍵盤全螢幕閱讀**：使用 [Textual](https://textual.textualize.io/) 建置，支援 `j`/`k`/`Space` 捲動、`n`/`p` 換章與左側可過濾章節目錄。
- **靠左自適應滿版**：自動偵測終端機可視寬度即時折行（無左右大塊留白），亦可按 `[` / `]` 切換固定欄寬。
- **中文排版與避頭點**：依 `wcwidth` 精準計算中英混排寬度，支援避頭點／避尾點標點排版、首行全形縮排與段落間距。
- **5 種護眼配色**：護眼綠、夜間深色、暖羊皮紙、日間淺白、低調灰黑。
- **終端機老闆鍵（`F12` / `Ctrl+B` / `Esc`）**：瞬間切換成模擬 `pytest` 測試、`Docker build` 或 `Uvicorn` API 伺服器的執行日誌畫面。

### 2. 仿 Claude 桌面應用程式版（`novel-reader-app`）
- **原生無邊框深色三欄視窗**：透過 `pywebview` + Windows Edge WebView2 呈現，無黑色命令列視窗，支援四邊與四角拖曳縮放視窗，並已啟用 `text_select=True` 可直接**反白選取與 `Ctrl+C` 複製文章內文**。
- **對齊 Claude Desktop 左側欄**：頂部還原 `[≡] [◫] [<] [>]` ＋ `[💬 | </>]`，導覽列為 `+ New`、`Search`、`Projects Beta`、`Artifacts`、`On-call`、`Plugins`、`⋯ More`（點擊展開離線示範、目錄偽裝、預載 30 章、**下載整本**、**匯出 TXT**、更新目錄抽屜），搭配 `Pinned` / `Recents` 分區與左下金黃頭像＋裝置快捷鈕（左右側邊欄寬度皆可拖曳調整並自動記憶）。
- **整本離線慢抓與匯出 TXT**：支援背景慢慢抓取整本書（`0.5–1.1s` 隨機間隔、即時進度條、隨時取消與斷點續傳，連續觸發防爬驗證會自動暫停保留進度）；匯出 `.txt` 自動剔除廣告並套用目前 OpenCC 繁簡轉換（若尚有缺章可先背景補抓再自動匯出）。
- **Live Disguise Sync（本機偽裝同步）**：可於左側 `Plugins` →「同步本機偽裝資料」或執行 `uv run moyu-sync-disguise`，將 **Jira REST API**（相容 Classic 與 Scoped API Token，自動解析 `cloudId` 轉 Gateway）及本機匯出資料夾（`.xlsx` / `*_draft.md`）同步至本機 `disguise.json`，內建敏感詞過濾且 Token 不進 Git。
- **輸入框打字即時偽裝（盲打 + `Tab` 自動補字）**：預設提示字偽裝為 `Type / for commands`；英文輸入法下在輸入框隨便敲任意鍵會逐段長出工作對話，按 `Tab` 可自動打完整句，送出後對話泡泡完全一致。空白時先打 `/`（如 `/120`、`/s 書名`、`/input-disguise`）或直接貼上網址則自動恢復正常輸入。
- **多輪向下無縫續讀**：滾到底部後再向下滾動一次或按 `Space` 會模擬打字送出對話並**直接向下接續下一章**（保留最近 8 輪歷史紀錄，不刷新整個畫面；串流中按 `Space` 可立即顯示全文）。
- **26 套每章隨機不重複偽裝模板**：完整保留 100% 小說正文與順序，每章隨機抽選不重複，涵蓋：進度報告、根因狀態表＋補丁、程式邏輯導讀、規格路徑表、Git Diff＋引用回覆、Tool 執行軌跡、狀態轉換矩陣、**MCP 工單查詢結果卡**、**Bash 終端機輸出卡**、**PR 檔案異動與 `P1`/`P2`/`Nit` 審查清單**、**ASCII 系統流程圖**、**Claude Artifact 文件卡**、**4 欄效能 KPI 指標卡**、**垂直事件時間軸**、**語法高亮 JSON 封包卡**、**Option A/B 雙欄方案比較卡**，以及新增的 **信件摘要 (`mail-digest`)**、**專案里程碑 (`npd-schedule`)**、**週報草稿 (`weekly-project-brief`)**、**QA 測試矩陣 (`dqa-test-matrix`)**、**Confluence 文件卡 (`confluence-wiki`)**、**Git Commit 歷史 (`git-commit-log`)**、**UART／系統除錯 Log (`serial-debug-log`)**、**三欄 Sprint 看板 (`sprint-board`)**、**跨部門會議紀要 (`meeting-action-items`)** 與 **Claude Memory 規則更新 (`memory-rules`)**。
- **Claude Code 思考任務清單＋獨立 `0–30s` 思考時間滑桿**：回覆前支援開場說明、圓角深色步驟清單卡片（實心灰圓勾勾 / 白環進行中 / 虛線待執行）與底部 3 顆錯開閃爍暖橘點狀態列（如 `Loading tools ... 11s ›`），預設思考時間 `5.0s`（含自然隨機浮動），可於左側 `Plugins` 設定滑桿自由調整 `0–30s`，結束後自動收合為 `Thought for Xs ›`（點擊可再展開）。
- **左側目錄偽裝 + 多組隨機老闆鍵（`F12` / `Esc` / `On-call` / `</>`）**：支援一鍵將左側章節目錄偽裝成專案對話清單（Hover 才顯示真實章節名），`F12` 每次會從多組技術除錯對話隨機挑選並搭配右側 `Environment / Connectors / Changes` 面板。

---

## 核心能力

### 支援的小說網站
| 站點 | 支援能力 | 說明 |
| --- | --- | --- |
| **稷下書院 (`novel543.com`)** | 書籍頁 / 目錄頁 / 單章網址 | 自動讀取 `ul.all` 正序目錄、合併 `(1/2)`/`(2/2)` 分頁章節並清除 `gadBlock` 與提示語；站內搜尋受 Cloudflare 保護，建議直接貼上書籍網址開啟 |
| **小說狂人 (`czbooks.net`)** | 關鍵字搜尋 / 目錄 / 章節 | 支援站內搜尋與章節連結解析 |
| **筆趣閣系 (`Biquge`)** | 關鍵字搜尋 / 目錄 / 分頁縫合 | 自動略過頂部重複的「最新章節」區塊，並自動合併 `_2.html` 分頁章節 |
| **飄天文學 (`piaotia.com`)** | 關鍵字搜尋 / GBK 解碼 / 目錄轉跳 | 自動處理 `GBK` / `GB18030` 編碼與 `/bookinfo/` 目錄轉跳 |
| **通用網址解析 (`Generic`)** | 任意網站保底解析 | 以啟發式評分演算法定位正文區塊並識別「上一章／下一章」連結 |
| **本地檔案匯入 (`Local TXT / EPUB`)** | 自動切章與繁簡轉換 | 支援 UTF-8 / GB18030 / Big5 `.txt` 與標準 `.epub` 直接匯入書架並離線快取 |

### 多層次去廣告與中文處理
- **DOM 層過濾**：移除 `script`、`style`、`iframe`、`display:none`／`font-size:0`／`aria-hidden` 隱藏節點，以及 `data-ad`、`gadBlock`、`adBlock`、`clickforceads`、`bottem` 等廣告與導覽容器。
- **文本正則過濾**：移除網址浮水印、求推薦票／收藏提示、`（本章未完...）` 內嵌廣告、重複章節標題與裝飾分隔線，並支援透過 `~/.novel-reader/ad_rules.txt` 擴充自訂規則。
- **即時繁簡轉換**：內建 `OpenCC`（`s2twp` 台灣慣用繁體、`s2t` 標準繁體、`t2s` 簡體、保持原文），切換時直接從本地快取即時重排。
- **本地書架與背景預載**：使用 SQLite 儲存書架、章節目錄、已清洗章節快取與閱讀捲動位置，閱讀第 N 章時會於背景自動預載第 N+1 章。

---

## 安裝與啟動

### 環境需求
- Python `3.11+`（建議使用 `3.12`）
- [uv](https://docs.astral.sh/uv/) 套件管理工具
- Windows 桌面版需系統內建 Microsoft Edge WebView2 Runtime（Windows 10/11 通常已預載）

### 免安裝執行檔下載（Windows GitHub Releases）
一般使用者可直接前往本倉庫的 [Releases](https://github.com/arthur-chen0/MoYuReader/releases) 下載 `MoYuReader.exe` 或 `MoYuReader-windows-x64.zip`，無需安裝 Python 或 `uv`，雙擊即可啟動（需 Windows 內建 Edge WebView2 Runtime）。

若想在本機自行打包：
```bash
uv pip install pyinstaller
uv run python scripts/build_exe.py
```

### 安裝步驟（從原始碼開發）

```bash
git clone https://github.com/<your-username>/MoYuReader.git
cd MoYuReader
uv sync
```

### 啟動終端機 TUI 版

```bash
# 離線體驗內建示範小說（展示去廣告與中文排版）
uv run moyu-reader --demo

# 啟動並接續上次閱讀進度
uv run moyu-reader

# 直接開啟指定小說目錄或章節網址
uv run moyu-reader "https://www.novel543.com/0205713425/"

# 啟動並搜尋書名關鍵字
uv run moyu-reader --search "詭秘之主"
```

### 啟動仿 Claude 桌面應用程式版

```bash
# 啟動桌面應用程式
uv run moyu-reader-app

# 離線體驗內建示範小說
uv run moyu-reader-app --demo

# 直接開啟指定小說網址
uv run moyu-reader-app "https://www.novel543.com/0205713425/"
```

**Windows 雙擊免開終端機啟動**：
- 雙擊專案根目錄的 `MoYuReader.vbs` 或 `MoYuReader.bat`，會自動讀取 `.venv\pyvenv.cfg` 底層的 GUI 子系統 `pythonw.exe` 搭配 `launch_app.pyw` 啟動，**完全不會跳出黑色命令列視窗**。（原本的 `novel-reader` / `novel-reader-app` 指令亦保留相容。）

---

## 操作手冊

### 終端機 TUI 快捷鍵

| 按鍵 | 功能 |
| --- | --- |
| `j` / `↓`、`k` / `↑` | 向下／向上捲動 |
| `Space` / `PgDn`、`b` / `PgUp` | 向下／向上翻頁 |
| `g` / `G` | 跳到章節開頭／結尾 |
| `n` / `→`、`p` / `←` | 下一章／上一章 |
| `r` | 重新抓取本章（略過快取） |
| `t` | 開關左側章節目錄側邊欄（支援即時過濾） |
| `l` | 開啟書架（`Enter` 閱讀 / `d` 刪除 / `u` 更新目錄） |
| `s` | 開啟跨站搜尋與網址輸入面板 |
| `o` | 開啟排版、主題、繁簡與老闆鍵設定視窗 |
| `[` / `]` | 即時縮窄／加寬行寬（±4 欄） |
| `c` | 循環切換繁簡轉換模式 |
| `m` | 循環切換 5 種配色主題 |
| `F12` / `Ctrl+B` / `Esc` | 老闆鍵（切換偽裝終端機畫面，再按一次恢復） |
| `q` | 儲存目前章節與捲動位置並離開 |

### 桌面版左側欄功能介紹

仿 Claude Desktop 左側欄集中了所有閱讀與管理功能（支援拖曳右緣分隔線調整寬度，雙擊分隔線重設為 `268px`）：

| 區塊 / 項目 | 對應功能 | 說明 |
| --- | --- | --- |
| **頂部左側列** `☰` `◫` `‹` `›` `💬 \| </>` | 選單／收合／換章／模式切換 | `☰` 展開工具抽屜、`◫` 收合左側欄、`‹`/`›` 上下章，`💬 \| </>` 切換閱讀與 Code 偽裝模式（老闆鍵） |
| **`+ New`** | 搜尋書名 / 開啟網址 | 貼上小說目錄或單章網址直讀，或輸入書名進行跨站搜尋 |
| **`Search`** | 目錄與內文搜尋 | 展開/收合過濾列，可切換 **「標題」** 即時篩選章節名或 **「內文」** 搜尋已快取章節內容（`Enter`） |
| **`Projects` `Beta`** | 我的書架與匯入 | 管理收藏書籍與進度，提供 **「匯入」**（本地 `.txt` / `.epub`）與 **「追更」**（檢查全書架新章節） |
| **`Artifacts`** | 章節目錄與進度 | 顯示目前小說章節（開啟目錄偽裝後會顯示 `Pinned` / `Recents` 專案對話），頂部附即時下載進度條與取消鈕 |
| **`On-call`** | 一鍵老闆鍵 | 快速切換隨機技術除錯偽裝畫面（等同 `F12` / `Esc`） |
| **`Plugins`** | 排版、偽裝與同步設定 | 調整字級、行距、欄寬、**26 套偽裝風格**、串流速度、**`0–30s` 思考時間**、目錄/氣泡/輸入框偽裝、無縫續讀、**整本下載節流速度**（溫和防鎖 / 極慢超安全 / 標準）、`ad_rules.txt` 與 **Live Disguise Sync**（Jira API / 本機匯出資料夾） |
| **`⋯ More` 抽屜** | 更多閱讀工具 | 點擊展開 **離線示範**、`🕶 目錄偽裝`、`⬇ 預載 30 章`、`⬇ 下載整本`（斷點續傳＋防爬自動暫停）、`📄 匯出 TXT`（去廣告＋繁簡轉換）、`↻ 更新目錄` |
| **左下帳號列與裝置鈕** | 個人化身分與快切偽裝 | 顯示自訂頭像／名稱／組織（由 `disguise.json` 控制），右側小裝置圖示可一鍵開關左側目錄偽裝 |

### 桌面版對話框指令與快捷鍵

在桌面版底部輸入框直接輸入文字並按 `Enter`：

| 輸入內容 | 動作 |
| --- | --- |
| 盲打任意鍵 / `Tab` + `Enter` | **打字即時偽裝**：盲打或按 `Tab` 自動打出工作對話，按 `Enter` 直接向下接續下一章 |
| `下一章` / `繼續` / `/next` / `n` | 向下無縫接續下一章（保留多輪歷史對話） |
| `上一章` / `前一章` / `/prev` / `p` | 返回上一章 |
| `第200章` / `跳到150` / `/120` / `ch 12` | 跳轉至指定章節（`/120` 適用於偽裝輸入模式） |
| `/s <關鍵字>` / `http(s)://...` | 搜尋書名關鍵字或直接爬取小說網址（`Ctrl+V` 貼上自動解除打字偽裝） |
| `報告模式` / `輕度偽裝` / `純淨模式` / `/style` | 切換 **26 套隨機偽裝模板**（報告風）／輕度風／純淨小說排版 |
| `開啟串流` / `快速串流` / `慢速串流` / `關閉串流` / `/stream` | 切換串流輸出速度；思考秒數可另於左側 `Plugins` 滑桿自由調整 **`0–30s`** |
| `/input-disguise` | 開關輸入框打字即時偽裝（亦可於 `Plugins` 設定） |
| `/toc-disguise`（或 `More` 抽屜／左下裝置圖示） | 開關左側章節目錄與書名的工作對話偽裝 |
| `/prefetch`（或 `More` 抽屜） | 背景預載接下來 30 章進本地快取（可隨時取消） |
| `/download-all`（或 `More` 抽屜／頂欄 `⋯`） | 背景慢慢下載整本書供離線閱讀（支援斷點續傳與防爬暫停） |
| `/export-txt` / `/export-cached` | 補抓缺章並匯出整本 `.txt`，或只匯出已快取章節（含去廣告與繁簡轉換） |
| `/sync-disguise`（或 CLI `uv run moyu-sync-disguise`） | 立即從 Jira API／本機匯出資料夾同步更新 `disguise.json` |
| `/import` / `/updates` | 匯入本地 `.txt`/`.epub` 小說，或檢查全部書架更新 |
| `繁體` / `簡體` / `原文` / `/zh` | 切換 OpenCC 繁簡轉換 |
| `重抓` / `更新目錄` | 重新抓取本章節／同步最新目錄 |
| `目錄` / `書架` / `設定` | 切換左側對應功能面板 |
| `老闆鍵` / `摸魚` / `/boss`（或 `F12` / `Esc` / `On-call`） | 一鍵切換技術除錯偽裝畫面 |

- **無焦點單鍵**：閱讀時可直接按 `→`/`n` 下一章、`←`/`p` 上一章、`Space` 向下翻頁（到底後自動模擬輸入並續讀下一章，串流中則立即補齊全文）、`r` 重抓、`Ctrl+K` 或 `/` 聚焦下方輸入框（`Ctrl+C` / `Ctrl+A` 等系統組合鍵正常保留，可直接反白複製文章）。
- **視窗與欄寬調整**：拖曳左右側欄分隔線可自由縮放寬度（雙擊重設）；拖曳視窗四邊與四角可任意調整視窗尺寸。

---

## 資料目錄與自訂去廣告規則

所有使用者資料預設儲存於 `~/.novel-reader/`（可透過環境變數 `NOVEL_READER_HOME` 覆寫）：
- `library.db`：SQLite 書架、章節目錄與章節快取。
- `settings.json`：行寬、字級、行距、主題、繁簡模式、偽裝風格與側邊欄寬度。
- `sync.local.json`：Live Disguise Sync 本機設定（已列入 `.gitignore` 的 `*.local.json`），存放 Jira URL／Email／API Token（支援 Classic 與 Scoped Token，自動解析 `cloudId` 走 Gateway）與本機匯出資料夾路徑。
- `ad_rules.txt`：自訂去廣告正規表達式（桌面版亦可直接在左側「排版與設定」編輯儲存）：

```text
# 以 # 開頭為註解，每行一條正規表達式
特定廣告推廣詞
^歡迎光臨.*小說網$
```

### 個人化本地偽裝設定（選用，不上傳 GitHub）

若希望桌面版左側使用者名稱、右側 `Environment / Connectors / Changes` 面板、報告風假表格與老闆鍵畫面顯示自己的工作專案代號，可在專案目錄外的 `~/.novel-reader/disguise.json`（Windows 為 `C:\Users\<你的帳號>\.novel-reader\disguise.json`，亦可透過 `NOVEL_READER_HOME` 覆寫）建立個人設定檔。該檔案已列入 `.gitignore` 且存放於專案倉庫之外，執行 `git push` 時不會外洩任何私人資訊。

| 欄位 | 用途說明 |
| --- | --- |
| `avatar` / `user_name` / `org_name` | 左下角單字頭像、使用者名稱與組織名稱 |
| `pinned_label` | 左側欄偽裝模式下 `Pinned` 區塊顯示的置頂工作項名稱 |
| `repo_name` / `repo_path` / `branch_name` | 右側 `Environment` 與底部狀態列的預設專案名稱、路徑提示與分支名稱 |
| `connectors` | 右側 `Connectors` 三個連線項目名稱陣列（最多 3 項） |
| `boss_title` / `boss_diff_add` | 老闆鍵模式頂部標題與右側 `Changes` 新增行數顯示 |
| `thinking_actions` / `thinking_steps` | 自訂思考狀態列文字（如 `Loading tools ...`）與任務清單卡片內容（支援純字串陣列或 `{ "intro", "steps" }` 物件） |
| `headings` / `tickets` / `chips` / `lead_prefixes` / `outros` | Claude 報告風排版（`jira-report`）隨機穿插的小標、工單代號、狀態標籤、開頭導語與結尾追問 |
| `tables` | 報告風內嵌 Markdown 假表格陣列（每項含 `headers` 與 `rows`） |
| `template_packs` | 覆寫其餘 **25 套**隨機模板（`root-cause`、`code-walkthrough`、`spec-table`、`review-diff`、`tool-trace`、`status-matrix`、`mcp-jira-cards`、`terminal-log`、`pr-checklist`、`arch-diagram`、`artifact-doc`、`metrics-kpi`、`timeline-incident`、`json-payload`、`decision-matrix`、`mail-digest`、`npd-schedule`、`weekly-project-brief`、`dqa-test-matrix`、`confluence-wiki`、`git-commit-log`、`serial-debug-log`、`sprint-board`、`meeting-action-items`、`memory-rules`）的卡片／終端機／看板／日誌／文件內容（合計 **26 套**） |
| `prompts` | 自訂換章、盲打與 `Tab` 自動補字時使用的工作對話陣列 |
| `toc_groups` | 自訂左側目錄偽裝時的專案分組與假對話標題陣列（每項含 `group` 與 `items`） |
| `boss_view` / `boss_views` | 老闆鍵除錯對話結構（可設定陣列讓每次 `F12` 隨機切換，支援 `**粗體**` 與 `` `行內程式碼` ``） |

完整泛用設定範本（可依需求只填想覆寫的欄位）：

```json
{
  "avatar": "D",
  "user_name": "My Name",
  "org_name": "· My Team Workspace",
  "pinned_label": "Ask Workspace",
  "repo_name": "my-service-repo",
  "repo_path": "· ~/projects/my-service",
  "branch_name": "main",
  "boss_title": "版號與功能確認",
  "boss_diff_add": "+1,284",
  "connectors": ["Issue Tracker MCP", "CI Pipeline", "Metrics Hub"],
  "thinking_actions": [
    "Loading tools  Issue Tracker MCP: Get Wiki content",
    "Running a command"
  ],
  "thinking_steps": [
    {
      "intro": "先檢查目前工作區分支與相關紀錄。",
      "steps": [
        "Inspect workspace status",
        "Compare recent changes",
        "Prepare summary checklist"
      ]
    }
  ],
  "headings": ["新回報項目", "待處理任務（Sprint 12）", "本週其他進展"],
  "tickets": ["PROJ-101", "API-204", "CORE-308"],
  "chips": ["v2.4.1", "Ready for Review", "CACHE_POLICY"],
  "lead_prefixes": ["Issue 同步：完成。", "檢視結果彙整："],
  "outros": ["要我把上面列出的工單全部掛到對應的 Epic 下嗎？ ›"],
  "tables": [
    {
      "headers": ["服務模組", "張數", "完成", "剩餘 SP", "重點"],
      "rows": [
        ["Core Engine", "12", "4", "8.0", "快取層重構中，剩餘項目待合併"],
        ["API Gateway", "8", "5", "2.5", "✓ 等待 Code Review 與整合測試"]
      ]
    }
  ],
  "boss_view": {
    "bullets": [
      "全部分支 `SYNC / CACHE_POLICY` → 零命中",
      "Issue Graph 查 `API-204` 關聯物件，沒有開啟中的 PR"
    ],
    "lead_paragraphs": [
      "查過 `src/workers/sync_job.py` 最新 commit 仍是 `a1b2c3d`。"
    ],
    "sections": [
      {
        "title": "結論",
        "paragraphs": [
          "開發紀錄寫得很完整，**但這幾個 commit 還沒 push 上遠端倉庫**。"
        ]
      }
    ],
    "prompt": "要我在工單留言提醒推上來嗎？ ›",
    "user_reply": "我自己跟他說",
    "pills": ["Ran a command (1 failed) ›", "Added to memory ›"],
    "followup_paragraphs": [
      "好，那就交給你跟他說。"
    ]
  }
}
```

- 修改 `disguise.json` 後**重新啟動桌面版**即會生效；若檔案不存在或 JSON 格式有誤，程式會自動安全退回內建泛用預設值。
- 換電腦時只要將 `~/.novel-reader/disguise.json` 複製到新電腦的相同位置即可保留個人偽裝設定。

---

## 專案結構與開發

```text
MoYuReader/
├── docs/
│   └── index.html              # GitHub Pages 互動式專案介紹與模擬器網頁
├── src/novel_reader/
│   ├── app.py                  # Textual 終端機 TUI 主程式
│   ├── cli.py                  # CLI 進入點 (moyu-reader / novel-reader)
│   ├── cleaner.py              # DOM + 正則廣告剔除引擎
│   ├── disguise_sync.py        # Live Disguise Sync (Jira Classic/Scoped API + .xlsx/.md 匯出同步)
│   ├── formatter.py            # wcwidth 中文折行與 OpenCC 繁簡轉換
│   ├── importer.py             # 本地 .txt / .epub 自動切章匯入器
│   ├── models.py               # 資料模型與 ReaderSettings 驗證
│   ├── storage.py              # SQLite 書架／快取與 JSON 設定持久化
│   ├── demo.py                 # 內建 3 章離線示範小說
│   ├── scrapers/               # 站點適配器 (novel543 / czbooks / biquge / piaotia / generic)
│   ├── screens/                # TUI 彈窗與老闆鍵畫面
│   └── desktop/                # pywebview 仿 Claude 桌面應用程式
│       ├── api.py              # Python 後端橋接與 Win32 無邊框縮放支援
│       ├── main.py             # 桌面視窗進入點 (moyu-reader-app / novel-reader-app)
│       └── ui/                 # index.html / style.css / app.js
├── .github/workflows/          # GitHub Actions CI 與 Windows .exe Release 自動化
├── scripts/
│   └── build_exe.py            # PyInstaller Windows 單檔免安裝打包腳本
├── tests/                      # 單元與整合測試
├── MoYuReader.bat              # Windows 一鍵無黑窗啟動批次檔
├── MoYuReader.vbs              # Windows VBScript 啟動器
├── launch_app.pyw              # GUI 子系統 pythonw 啟動引導腳本
├── guide.html                  # 本地離線版互動說明書
└── pyproject.toml
```

### 執行測試

```bash
uv run pytest -v
```

### 擴充新小說站點
1. 在 `src/novel_reader/scrapers/` 新增繼承 `BaseSiteAdapter` 的類別，實作 `fetch_novel` 與 `fetch_chapter`（若支援站內搜尋則設定 `supports_search = True` 並實作 `search`）。
2. 將新適配器註冊到 `src/novel_reader/scrapers/registry.py` 的 `ScraperRegistry.adapters`（放在 `GenericAdapter` 之前）。

### 啟用 GitHub Pages 說明頁
上傳至 GitHub 後，前往倉庫的 **Settings → Pages → Build and deployment**：
- Source 選擇 **Deploy from a branch**
- Branch 選擇 `main`，資料夾選擇 **`/docs`** 並儲存，即可透過 `https://<your-username>.github.io/MoYuReader/` 線上展示互動式使用指南。

---

## 免責聲明

本專案僅供 Python TUI／WebView2 介面開發、網頁文字清洗與個人閱讀排版研究之用。使用時請遵守目標網站的使用條款與著作權規範，請勿用於大規模惡意爬取或商業用途，並請支持正版文學作品。
