# CLAUDE.md — Vaultflix 開發規範

## 專案概述

Vaultflix 是 Go + React 的個人影片管理與串流平台。影片保留在本機磁碟（`videos.source_id` + `file_path`，經 Media Source 掛載），播放時直接讀取串流；MinIO 只存縮圖、預覽、Cover / Avatar；metadata 存於 PostgreSQL。

**場景前提（架構決策以此規模為準）**：Jellyfin 式個人媒體伺服器 —— 單一使用者為主、同時串流數個位數、區網優先、偶爾 ngrok 對外分享。不做 YouTube 式規模；串流走即時處理（保留原檔，播放時 remux/transcode）。見 `docs/adr/0009`、`docs/streaming.md`。

**領域用語以 [`GLOSSARY.md`](GLOSSARY.md) 為準。** 識別字、文件、commit、PR、測試名稱用主詞條，不用 `_Avoid_` 列的別名（尚未改名的舊識別字如 `Actress` 例外，見 ROADMAP「程式碼對齊術語表」）。

版本：Go 1.25、PostgreSQL 16、React 19 + TypeScript、Docker Compose V2（v2.24+）。

---

## 主題規範（動到該區域前必讀）

**觸發條件成立時先讀對應文件再動手。**

| 觸發條件 | 必讀 |
|---|---|
| 動 `web/src/`（React 元件、hooks、vitest 測試） | [`docs/conventions/frontend.md`](docs/conventions/frontend.md) —— Response 契約、重試上限、useEffect、假時鐘測試、flaky 判斷、同路徑 refetch、具名導航 |
| 動 `internal/websocket/` 或 `web/src/hooks/useWebSocket.ts` | [`docs/conventions/websocket.md`](docs/conventions/websocket.md) —— Hub、訊息協議、重連、onclose 世代 |
| 動 `internal/streaming/`、Play Mode、播放器的 Stream Source | [`docs/streaming.md`](docs/streaming.md) —— 三條播放路徑、HLS 錯誤碼語意、緩衝策略、規模前提 |
| 寫任何呼叫 ffmpeg/ffprobe 的程式（含 `MediaProcessor`、Keyframe Index） | [`docs/conventions/ffmpeg.md`](docs/conventions/ffmpeg.md) —— input seek 落點、輸出端裁邊界、測產物不測參數 |
| 動 `docker-compose*.yml`、`Dockerfile*`、`nginx/`、部署流程、影片掛載 | [`docs/conventions/docker.md`](docs/conventions/docker.md) —— 不可變 nginx image、磁碟掛載、compose 疊加陷阱 |
| 產生給瀏覽器的 URL、新增設定參數、處理使用者可控的檔案路徑、下載外部資源 | [`docs/conventions/backend-design.md`](docs/conventions/backend-design.md) —— URL 消費者、執行期可調性、路徑安全 |
| 用瀏覽器重現前端 / 串流問題、驗證 UI | [`docs/conventions/browser-debugging.md`](docs/conventions/browser-debugging.md) —— Chrome DevTools MCP 用法與限制 |
| 做出難以逆轉、有真實取捨的架構決策 | [`docs/adr/`](docs/adr/README.md) —— 先讀相關 ADR；新決策寫新 ADR |

文件各有歸處：

- 修完 bug 的教訓 → 寫成**正向規則**，放進上表對應的主題文件（沒有合適的就新開一份並在此表加一列），本檔只放索引與跨主題的硬規則
- 架構決策 → `docs/adr/` 新 ADR；舊 ADR 不改寫，用新 ADR supersede
- 功能的設計 spec / 實作計畫 → 工作文件，不進 repo；merge 時把耐久的決策萃取成 ADR
- 待辦與觸發條件 → `ROADMAP.md`；端點 → `docs/api.md`；術語 → `GLOSSARY.md`

---

## Go 規範

機械性規則由 golangci-lint 執行（[`.golangci.yml`](.golangci.yml)，`task verify` 會跑）：function ≤ 50 行（`funlen`；檔內列著舊的超長函式，拆完就刪）、handler 不得 import repository（`depguard`）、不用全域變數（`gochecknoglobals`，`Err` 開頭的 sentinel 例外；查表寫成帶 `switch` 的函式）、不用 `init()`、不忽略 error（`errcheck`）、gofmt 與 import 分組（`task fmt`）。以下是 lint 不檢查、要自己守的：

- **命名**：package 全小寫單字；檔名 snake_case；interface 行為導向、不加 `I` 前綴；acronym 全大寫或全小寫（`userID`、`httpClient`）；常數不用 `ALL_CAPS`
- **Error**：一律 `fmt.Errorf("get video %s: %w", id, err)` 加 context 再回傳，不裸 `return err`；訊息小寫開頭、不加句號；用 `errors.Is/As` 判斷，不比字串；只在 handler 層 log，service / repository 只 wrap 和 return
- **結構**：constructor 回傳 pointer、依賴透過 constructor 注入；method 一律 pointer receiver；一個檔案一個主要 struct；檔案 ≤ 300 行；參數超過 3 個改用 options struct
- **Context**：`ctx context.Context` 作為第一個參數貫穿 handler → service → repository
- **Log**：只用 `log/slog`，帶結構化欄位（`slog.Info("video imported", "video_id", id)`），不拼字串。Level：Debug 除錯／Info 正常業務事件／Warn 可恢復異常／Error 不可恢復錯誤
- `panic` 只用於真正不可恢復的程式錯誤；不寫死密碼、API key、secret；不引入未討論過的第三方依賴

---

## 分層架構

Handler → Service → Repository，各層職責：

| 層 | 做什麼 | 不做什麼 |
|---|--------|---------|
| Handler | 解析 request、呼叫 service、組 response、log error | 不寫 SQL、不碰 MinIO、不寫業務邏輯、不直接呼叫 repository |
| Service | 業務邏輯、跨 repository 協調、呼叫外部服務（MinIO） | 不碰 `*gin.Context`、不寫 SQL |
| Repository | 執行 SQL、回傳 model struct | 不寫業務邏輯、不碰 HTTP、不呼叫其他 repository |

**契約**：跨層依賴一律透過 interface，service struct 的欄位型別是 interface。repository interface 定義在 `repository` package；handler 依賴的 service interface 由 handler 自己定義（小而專用）。新的 service / repository 先定義 interface 再實作。interface method 的 godoc 標註錯誤語意（找不到回 `model.ErrNotFound`，不允許 nil result + nil error）。共用 sentinel errors 在 `internal/model/errors.go`。

**回應格式**：成功 `{"data": ...}`；分頁 `{"data", "total", "page", "page_size"}`；錯誤 `{"error": <code>, "message": ...}`。前端 API client 依頂層有沒有 `total` 判斷是否分頁，改形狀前先看 `frontend.md`「前後端 Response 契約」。

**錯誤回應**經 `internal/handler/errors.go`：domain error 交給 `writeError(c, err, op, logAttrs...)`（唯一的 sentinel → 狀態碼／錯誤碼對照表，500 一定先 log），handler 自己的輸入驗證用 `badRequest(c, msg)`。不要在 handler 裡自己判斷 sentinel 決定狀態碼；只有同一個 sentinel 在該端點語意不同時才覆寫（例：新增 Media Source 的路徑錯誤是 400）。錯誤碼一律用 `model.Code*`（`internal/model/error_codes.go`），新增時同步前端 `ErrorCode`，有測試把關。

**Status code**：200 GET / PUT 成功｜201 POST 建立｜204 DELETE（無 body）｜400 格式或參數錯誤｜401 未認證｜403 已認證但無權限（Role / stream token，見 `cmd/server/routes.go`）｜404 不存在｜409 與資源當前狀態衝突（重複作業、Media Source 已停用）｜422 請求合法但資源無法處理（如 Keyframe Index 探測失敗）｜500 內部錯誤

---

## SQL 規範

- 關鍵字全大寫；table / column 小寫 snake_case
- 只用 parameterized query（`$1`, `$2`），絕不拼接 SQL
- 每個 query 寫成 const string 放在 repository 檔案頂部
- Migration：`NNN_description.up.sql` / `.down.sql`，down 必須完整可逆

---

## 測試規範

- 測試與被測檔案同目錄；table-driven 為主；命名 `Test<Function>_<Scenario>`（如 `TestGetVideoByID_NotFound`）
- Mock 手寫，放 `internal/mock/`，不引入 mock 框架；service 測試透過 interface mock repository 與 MinIO
- Repository 的 SQL 例外：以 `openTestPool` 對整合測試 stack 的真 Postgres 測，未設 DB 時 skip，在 `task test-integration` 執行（ADR-0012）
- 必須覆蓋：正常路徑、404、403、400
- 實作完一個端點或 service method 就補測試並跑 `go test`，失敗先修再繼續

---

## CI/CD 與單一入口

所有 build / test / deploy 走 `Taskfile.yml`，agent、開發者、CI 呼叫**同一個 target**。前置工具見 README 的 Prerequisites。

| 指令 | 用途 | 跑在哪 |
|---|---|---|
| `task verify` | 快層 gate（go vet + golangci-lint + go test + web tsc / eslint / vitest；逐測試結果寫到 `.cockpit/last-run/`） | 原生 |
| `task test-integration` | 乾淨全棧 + fixture 跑 `scripts/test_all.sh` | Docker |
| `task up` | build 並起唯一的執行 stack（改 code 後重跑；自動疊 `docker-compose.media.yml`，不要用裸 `docker compose up`） | Docker |
| `task record -- <指令>` | 跑指令並在 `.cockpit/evidence/` 留證據包（例：`task record -- task test-integration`） | 依指令 |

其他 target（`down`、`logs`、`test-full`、`reset-admin-password`…）見 `task --list`。

**Done-condition**：`task verify` 綠 + PR 的 CI 綠。改到 import / 影片掃描 / 串流，另需用 `task record -- task test-integration` 跑出綠的整合測試（哪些路徑算數見 [`docs/agents/cockpit.json`](docs/agents/cockpit.json) 的 `integration_required_when_changed`）。**回報「完成」前，證據包要是綠的；沒有證據包的完成不算完成。**

**Hooks**：
- Stop hook（`scripts/cockpit/record.mjs --stop-hook -- task verify`）每次都在 `.cockpit/evidence/` 寫證據包（commit、tree 指紋、exit code、逐測試結果、session id）。紅燈以 exit 2 擋住收工並列出失敗測試；同一 session 連續紅燈達 `cockpit.json` 的 `max_consecutive_blocks` 次後改為不擋（exit 1），證據包仍記為失敗。同一份 tree 已有綠的證據包時不重跑。
- PreToolUse hook（`scripts/hooks/verify-before-push.sh`）在 `git push` 前強制 `task verify`，紅燈時擋下 push。

**執行 stack（ADR-0011）**：只有一個 —— `docker-compose.yml`（編譯後的 API binary，nginx 在前、X-Accel 開啟），本機 `task up` 即部署。整合測試用 `docker-compose.test.yml` 以 `!override` 覆寫 base，不複製 infra 定義。

---

## 開發流程

- 一個 PR 只做一個場景（Bug Fix / Feature / Refactor 擇一），不同事情拆不同 branch / PR
- Feature 設計用 `/grilling` + `/domain-modeling`（術語寫進 `GLOSSARY.md`、決策寫 ADR）；Bug 用 `/diagnosing-bugs`；實作優先 `/tdd`；發 PR 前跑 `/code-review`
- Commit：`<type>: <description>`，type 為 `feat` / `fix` / `refactor` / `docs` / `chore` / `test`（例：`fix: handle nil pointer in watch history update`）

## Claude Code 工作指引

- 改完檔案簡短說明做了什麼、為什麼
- 計畫文件不明確時先用判斷決定，完成後統一列出假設
- 架構決策說明理由，並列出 trade-off（複雜度、安全面、對目前規模是否過度設計）
- 我提出的架構修改若你認為原設計更合理、屬於過度設計，或有我沒想到的副作用（安全、維護成本），直接說並給理由，不要無條件照做

---

## Agent skills

`mattpocock-skills` plugin 的每 repo 設定：

- **Issue tracker**：GitHub Issues（`steven715/vaultflix`），用 `gh` CLI。見 `docs/agents/issue-tracker.md`
- **Triage labels**：預設五個 —— `needs-triage`、`needs-info`、`ready-for-agent`、`ready-for-human`、`wontfix`。見 `docs/agents/triage-labels.md`
- **Domain docs**：Single-context，root 的 `GLOSSARY.md` + `docs/adr/`。見 `docs/agents/domain.md`
