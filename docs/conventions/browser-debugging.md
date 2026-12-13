# 瀏覽器除錯（Chrome DevTools MCP）

repo 根目錄的 `.mcp.json` 註冊了 `chrome-devtools-mcp`（版本固定，升級時改 `.mcp.json`）。首次開啟專案時 Claude Code 會詢問是否啟用。

- 它會自行以獨立 profile 啟動 Chrome，不影響日常瀏覽器；不需要手動開 debug port 或 hook
- 前置：Google Chrome 與 Node.js（`npx`）已安裝
- 用途：重現前端 bug、驗證 UI 改動（截圖、DOM、Network、Console、performance trace、網路節流）
- 串流問題（首播延遲、外網卡頓）優先用 Network 面板 + 節流重現，再對照 Playback Telemetry
- 限制：只有 Chromium。Safari 專屬問題（如原生 HLS）無法用它重現
