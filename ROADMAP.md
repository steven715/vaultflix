# Vaultflix Roadmap

> 用語以 [GLOSSARY.md](GLOSSARY.md) 為準。已完成的項目直接刪除（歷史在 git）。

### 🎯 進行中（優先）

- [ ] **程式碼對齊術語表** — 2026-09-28 建立術語表時只統一了文件用語，程式碼仍用舊名。UI 文案與 Watch Progress 識別字已完成（#93）；裸用的 `label` / `source` / `scope` 決定維持現狀。剩下：
  - **Performer / Maker 遷移（ADR-0010）**：`actresses` → performers（DB / Go / API）；`actor`、`studio` Tag 資料遷移成 Performer / Maker 後淘汰這兩個 category
  - 觸發：開始 Enrichment ② 之前（Performer 遷移是其前提），屆時再開 issue

### ⏸ 暫停

- **Enrichment（2026-10-11 起）** — 實際想要的方向需要影像辨識，爭議與可行性都還沒評估，先不推進。既有後端（Scraper、Metadata Suggestion、Enrichment Lane）維持可用，重構時照常保持它能動；番號 Backfill 也暫不放進前端選單。恢復時從下面兩項接續：

  - [ ] **Enrichment 第 ②③ 階段** — 第 ① 階段（Scraper：javbus / avid，以 Code 比對，產出 Metadata Suggestion 待審）已完成（PR #17/#18）。尚待：
    - ② LLM（Claude API）依 Metadata 產出 Suggestion
    - ③（選用）抽幀畫面分析產出 Suggestion
    - 前提：依 ADR-0010，所有來源一律只產 Suggestion、不自動套用；LLM 設計前先完成「程式碼對齊術語表」中的「Performer / Maker 遷移」，否則 LLM 不知道演員該進 Tag 還是 Performer。
  - [ ] **前端 Enrichment UI** — 後端 `/enrich`、`/suggestions`、`/enrich-jobs` 已存在，前端完全沒有對應 UI（types 也沒有）。需要：Suggestion 審核介面、Performer 頁 / Avatar、卡片顯示 **Cover 優先、Thumbnail 後備**（GLOSSARY.md 已定此規則，`PosterThumb` 目前只吃 thumbnail）。

### 其他未來功能

- [ ] **全文搜尋引擎** — 引入 Meilisearch，改善中日文標題搜尋品質（目前用 PostgreSQL `gin` 索引，對 CJK 分詞效果有限）
- [ ] **LLM Chat 助手** — `/api/chat` 端點串接 Claude API，結合影片 metadata 做語意搜尋與推薦對話
- [ ] **行動端支援** — React Native 或獨立 APP，搭配現有 API
- [ ] **多使用者** — 開放註冊、使用者偏好設定、個人化推薦
- [ ] **API Gateway** — 引入 Traefik 做 rate limiting、SSL termination、反向代理
  - **現狀評估**：反向代理、串流卸載（`X-Accel-Redirect` + `sendfile`）已由 nginx 覆蓋且更精細；後端為單一 monolith、單人自用 → Gateway 的核心價值（跨服務路由、集中認證卸載、多租戶限流）目前無前提，屬過度設計
  - **缺點/trade-off**：串流卸載綁死 nginx，Traefik 只能疊前面 → 變 Traefik→nginx→api 兩層 edge，多 hop、多一份 config drift 與 health check
  - **觸發條件**（任一滿足即啟動）：
    - 後端拆成 ≥2 個獨立服務且需統一入口路由（如 CV 抽幀做成獨立 worker）
    - 正式對外曝露公網且面對不可信流量（rate limiting / WAF / SSL 才有實質安全價值）
    - 多使用者上線，需 per-user API key 或差異化限流
  - **若動機只是「外網安全存取」**：用 Cloudflare Tunnel / Tailscale + nginx TLS，比引入 Traefik 便宜一個數量級，不碰串流卸載架構
- [ ] **前端播放器 UX 重設計** — 延續「私人放映室」設計系統。控制列已改用 Video.js 10（2026-12-25，[ADR-0016](docs/adr/0016-videojs-controls-around-stream-source.md)）：它只畫控制列，播放仍由 Stream Source 負責。
  - **重要性=體驗層**（最低優先）。
  - **硬約束（之後的改動都要保住）**：Stream Token 進 URL + 換新次數上限、Play Mode 分流（direct 原生 vs remux / transcode 走 hls.js）、Safari HLS unmount cleanup（commit 53aea35）、HUD/遙測整合。這些都在 Stream Source 與既有 hooks，不搬進播放器 lib；`PlayerFrame` 不設定 `<video>` 的 `src`。
  - **剩下**：
    - [x] 操作手感（2026-12-25）：±10 秒按鈕、長按 2x、記住倍速、全螢幕轉橫向（僅 Android）、全螢幕顯示片名、鎖定畫面／耳機控制（Media Session）、快捷鍵整頁生效且統一為 10 秒。skin 原始碼已放進 repo（`web/src/components/videojs/`）。未在實機手機與 Safari 上驗證。
    - [x] 自動連播（2026-12-25）：播完倒數 8 秒後播 Up Next 的第一部（Autoplay Next，可關）、結尾畫面、「下一部」按鈕（Shift+N、鎖定畫面的下一首）、劇院模式（T）。「下一部」目前是隨機的 Up Next；要改成同 Performer／同 Maker 優先時，只要換 `PlayerPage` 挑 `nextVideo` 的地方。
    - [ ] 皮膚設計 pass：目前只套了強調色、圓角、邊框、字型，表面與文字色仍是 skin 預設
    - [x] 進度條預覽圖（Storyboard，#116，ADR-0018）：Import 時產生，既有 Video 用 Storyboard Backfill 補。未在實機手機與 Safari 上驗證。
    - [ ] Safari 原生 HLS 路徑在新控制列下未實測

- [ ] **ABR（自適應位元率）** — 依頻寬在多位元率階梯間自動切換，改善外網緩衝體驗。
  - **狀態=延後**：ABR 只解緩衝/頻寬，**不解「不能播」**（那是 codec，已由 Transcode Play Mode 解決）；需多份 rendition 才能切換，建在 Transcode Play Mode 的即時轉碼管線上。
  - **觸發條件**：Playback Telemetry 數據證明外網 rebuffer ratio 確實高到值得 ABR 的複雜度（單人自用未必成立）。前置的 Transcode Play Mode 已完成（#87，2026-12-13）。

- [ ] ~~**WebRTC 串流**~~ — **已否決（2026-07-05）**。WebRTC 是即時雙向低延遲（通話/直播）的工具；本專案是 VOD 點播，產業標準即 HTTP-based HLS/DASH，且已有完整基建（X-Accel + nginx sendfile + HLS）。硬上會丟掉串流卸載架構、引入 STUN/TURN/ICE/signaling，過 ngrok 還因 UDP→TURN-over-TCP 幫倒忙，VOD 場景無實質收益。屬選錯工具，不做。

- [ ] **MinIO → SeaweedFS 遷移** — 2026-09 MinIO 官方把 `minio/minio`、`minio/mc` 從 Docker Hub 刪除、Quay 也關閉匿名拉取，社群版不再修 CVE（如 CVE-2026-40344 認證繞過）。目前改用社群 fork `pgsty/minio`（SILO，已 backport CVE 修補），並固定版本。
  - **觸發條件**（任一滿足即啟動）：pgsty fork 超過 6 個月無新 release／出現未修補的 CVE／fork 映像檔無法拉取
  - **範圍**：Go 端用標準 S3 API（minio-go），主要成本在 compose、bucket 初始化（`minio-init` 的 `mc mb`）、healthcheck、nginx `/minio/` 反代與 presigned URL 的重新驗證

- [ ] **`videos.mime_type` 依 codec 重算全庫** — `mime_type` 在匯入時由 `MediaProcessor` 依容器 + codec 推得，但 codec Backfill 只補 codec、不改 MIME；在 codec 支援前匯入的舊 Video，MIME 仍是只看副檔名的舊值。**目前無影響**：唯一讀它的是直連 Stream 的 `http.ServeFile`（`video_handler.go`），而唯一的執行 stack 開著 X-Accel，Content-Type 由 nginx 依副檔名決定；前端只宣告此欄位、未使用。**觸發條件**：有任何正式環境路徑或前端開始讀 `mime_type`。屆時以 migration 或 Backfill 依 codec 重算**全庫**（不能只靠 codec Backfill，它只處理 codec 為空的 Video）。

- [ ] **移除 Suggestion 的舊 key 相容讀取** — `stagedKey`（`enrichment_accept_reject.go`）仍會把舊 Suggestion 的 `cover_url`／`avatar_url` 中以 `covers/`／`actresses/` 開頭的值當成 key（`cover_key`／`avatar_key` 欄位出現前 staged 的列）。**觸發條件**：`metadata_suggestions` 已無 2026-10-10 以前 staged 的待審列。
- [ ] **刻意清除 Cover / Avatar** — 接受 Suggestion 時空的 key 一律代表「保留既有圖片」，目前沒有清除圖片的途徑。**觸發條件**：前端 Enrichment UI 需要「移除這張圖」的操作。

- [ ] **孤兒檔案清理排程 / MinIO 刪除失敗追蹤** — 影片刪除時 MinIO 刪除為 best-effort（`internal/service/video_service.go` Thumbnail、Preview 等刪除失敗只 log、仍回 nil），孤兒物件會靜默累積。需定期比對 MinIO 與 DB 清理不一致物件。**觸發條件**：實際觀察到孤兒物件累積，或 MinIO 刪除失敗重複發生。

---

## 架構演進

- [ ] **統一 Job 的對外格式**（架構回顧 #5 第 3 步，ADR-0014）— Import、Backfill、Enrichment Job 已共用 `JobRunner`，但 API 與 WebSocket 仍是三種形狀（`ImportJob`／`BackfillJob`／`EnrichJob`、九種 `*_progress/complete/error` 訊息），由各自的 reporter 轉換。統一成一個 `Job`（帶 `kind`、`subject`）與 `job_*` 三種訊息後，可刪掉後端三個 reporter 的轉換與前端 `jobKinds` 的大半。
  - **觸發條件**：前端要接第三種 Job（例如 Enrichment 恢復），或某個 Job kind 的格式需要改動時。
  - **目前不做的原因**：前端只有 Import 與 Backfill 兩種且已接好；要動後端、前端、`docs/api.md` 與整合測試，收益要等新的 Job kind 才兌現。

- [ ] **前端 Client / Admin 拆分為獨立專案** — **觸發條件已滿足（2026-09-28）**：admin 已有 6 頁（Analytics、MediaSource、RecommendationManage、TagManage、UserManage、VideoManage），超過 5 頁門檻。
  - **動機**：敏感度劃分（admin 操作不應與 client 共享攻擊面）、獨立演進（技術選型與部署節奏脫鉤）
  - **現狀**：目錄層已分離（`pages/admin/`、`components/admin/`、`api/admin.ts`），共用 AuthContext、types、utils、API client interceptor
  - **重要性**：開發速度
  - **原觸發條件**（任一滿足即啟動）：Admin 頁面 ≥ 5 頁 ✅／發生第 2 次因共用元件改動導致另一端非預期 side effect／Admin 需要獨立的認證流程或部署節奏
  - **前置步驟已完成（2026-12-19）**：路由層 lazy loading，首頁入口 JS 985 kB → 369 kB（gzip 301 → 120 kB），admin 頁與 hls.js 不再進入口 bundle。拆 repo 仍待上列觸發條件；「敏感度劃分」不能靠 code splitting 達成（chunk 仍公開）

---

## 優先級框架

以**觸發條件**取代傳統的緊急/不緊急判斷：

| | 重要 | 不重要 |
|---|---|---|
| **已觸發** | 立刻做 | 順手做或不做 |
| **未觸發** | 記錄 + 定義觸發條件 | 從 ROADMAP 移除 |

**重要性**依影響維度排序：安全性 > 穩定性 > 正確性 > 開發速度 > 體驗優化

觸發條件須**可觀察且能明確判斷是/否**，例如「admin 頁面超過 5 頁」而非「覺得該做的時候」。
