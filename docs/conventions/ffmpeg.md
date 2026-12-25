# FFmpeg 媒體處理慣例

> 動 `internal/streaming/`、`MediaProcessor` 或任何呼叫 ffmpeg/ffprobe 的程式前先讀。
> 播放路徑與規模前提等背景見 [docs/streaming.md](../streaming.md)。

## 從檔案推導資料一律經 `MediaProcessor`

Media Info、Thumbnail、Preview、Storyboard 的產生只能呼叫 `service.MediaProcessor`（`ProbeMediaInfo` / `MakeThumbnail` / `MakePreview` / `MakeStoryboard`），不在 Import 或 Backfill 裡直接 `exec` ffprobe/ffmpeg。它擁有 ffprobe 解析、MIME 規則、暫存檔清理、object key 與上傳；碰 `exec` 的只有它的 `mediaTool` port 的正式 adapter（`FFmpegTool`，Preview 剪輯細節在它呼叫的 `preview_clip.go`），測試換成 `mock.MediaTool`。串流專用的 keyframe 探測與 HLS Segment 切割留在 `internal/streaming`，各有自己的 seam。

## Keyframe Index 何時建立，只由 `KeyframeService` 決定

產生或改變 Video Play Mode 依據（容器、codec）的 Job 項目，完成後呼叫 `KeyframeService.EnsureIndex(ctx, video, absPath)`，不自己判斷「走不走 HLS」：direct 時它是 no-op，remux 與 transcode 都會建索引。目前呼叫者是 Import、Codec Backfill、Keyframe Backfill，都在 Media Lane 的項目內**同步**執行，所以探測與其他 ffmpeg 工作一樣一次只跑一個（ADR-0014）。Import 與 Codec Backfill 的主要產物（Video、codec）已寫入，建立失敗只記 warn、不讓項目失敗（Keyframe Backfill 則算失敗）：播放時 `LookupOrProbe` 會再觸發探測（唯一的非同步路徑，per-video 去重）；但檔案本身無法建立索引（ffprobe 失敗、找不到 keyframe）時，`KeyframeService` 會記住 10 分鐘，冷卻期內播放直接回 422、不重探。新增會改變 Play Mode 的流程時，比照呼叫 `EnsureIndex`，不要另開 goroutine。

## Input seek 落點不可信，邊界在輸出端裁定

ffmpeg CLI 的 input seek（`-ss` 在 `-i` 前）落點**不保證**等於請求的時間：對含 B-frames 的輸入（`video_delay > 0`）它會把目標自動減 3/23s（dts heuristic），在 mkv 上因此系統性落到前一個 keyframe。這不是浮點精度問題，加 epsilon 無效。

任何「切出的內容必須與宣告的時間區間一致」的功能（HLS 分段、預覽剪輯），規則是：

- **input seek 只當粗跳**：刻意把 `-ss` 往前退一段（如 1s），只要求落點 ≤ 目標
- **落點也可能晚於目標**：wmv2（ASF）的 input seek 固定落在目標後一個 GOP（8–12s），1s 的回退不夠，trim 會裁掉該有的幀、甚至留下空檔。所以產物驗證判定「起點太晚或整段是空的」時，要加大回退重試（transcode 依 `transcodeBackoffs` 試 1 → 30 → 120s），不要直接回 error；一般檔案第一次就通過，不多付成本
- **精準邊界交給只在 keyframe 切檔的機制**（segment muxer `-segment_time 0` + `-copyts`），從輸出端依絕對時間挑出目標區間 —— 不要用 output 端 `-ss`/`-t` 裁 `-c copy` 的流（以 dts 比對且等 keyframe，會把目標 GOP 整個丟掉）
- 產生後驗證：選中分片的起點與目標不符時回 error，寧可 500 也不送出錯位內容
- **轉碼時邊界用 `trim` / `atrim` filter 裁定**（`internal/streaming/transcode_generator.go`）：轉碼會解出每一幀，搭配 `-copyts` 時 filter 看到的是來源的絕對 pts，裁出 `[start, end)` 後 x264 的第一幀必是 keyframe，段首自然落在 start。不要用 output 端 `-ss` / `-t` / `-to`：即使有 `-copyts`，它們也會把輸出時間軸 rebase 回 0，每一段都從 0 起算
- **轉碼產生後也要驗證**：trim 裁不到任何幀時 ffmpeg 照樣 exit 0、留下空檔，所以 `FFmpegTranscodeGenerator` 會用 ffprobe 讀輸出的首個 video 封包，空的或晚於 start 就回 error
- **已知限制：`start_time` 不是 0 的來源**（mpegts 等）。keyframe pts 是絕對時間，但 `ProbeKeyframes` 的總長是相對的 format duration，`GroupSegments` 又強制段 0 從 0 起算，manifest 會對不上內容。remux 與 transcode 對這類檔案都會回 error，不會送出錯位內容。2026-12-13 核實片庫 213 部非 direct 影片沒有任何一部 `start_time` > 0.5s，真的出現時要改的是 keyframe 索引的時間軸模型，不是 Segment Generator
- **段 0 會整段往後平移數十毫秒**：t=0 附近 x264 B-frames 與 AAC priming 產生負的 dts，mpegts muxer 把整段平移。影音一起移、不影響同步，remux 與 transcode 都有，hls.js 能吸收。測試對段 0 放寬容差，其他段維持嚴格

## 整支影片取樣只解 keyframe，一次讀完

Storyboard 這類「整支片每隔 N 秒取一格」的工作用 `-skip_frame nokey`（放在 `-i` 前面）單次讀完整個檔案，再用 `fps=1/N:round=down:start_time=0:eof_action=pass` 取樣（`storyboard_frames.go`）。

- **不要每格 seek 一次。** 兩小時的影片是 700 多次 input seek，落點還各自不可信（見下節）。
- **不要全解碼。** 只解 keyframe 時，片庫裡 2–4 小時的影片每支 18–41 秒（實測）；全解碼要把每一個 frame 都解出來，沒有實測，但不會比播放一遍的解碼量少。
- **用 `-skip_frame nokey`，不用 `-discard nokey`。** 後者在 demuxer 丟封包，mp4 上更快（5–6 秒），但 1080p mkv 反而要 114 秒，avi 還會吐出一串解碼錯誤（2026-12-25 在 api 容器內以片庫 5 支樣本實測）。前者在所有容器上行為一致。
- **代價是畫面不精確**：第 n 格是 `[n×N, (n+1)×N)` 內最後一個 keyframe；GOP 比間隔長時，該區間沿用上一格（`fps` 濾鏡補的）。片庫裡約三分之一的 Video 至少有一段 keyframe 間距超過 10 秒（ADR-0018 有數字）。所以這個做法只適用於「差一個間隔以內可以接受」的用途，不能拿來切 HLS Segment。
- **`eof_action=pass` 不能省**：少了它，最後一個區間那一格會被丟掉。
- **整支讀完的工作要容忍解碼錯誤（`-max_error_rate 1`）。** ffmpeg 預設在三分之二以上的封包解碼失敗時以 exit 69 結束，而且是在產物都寫完之後：有損壞封包的檔案會因此整份產物被丟掉。片庫第一次跑 Storyboard Backfill 就遇到一支（mpeg4，抽出 615 格後 exit 69）。成不成功看產物（有沒有抽到格子），不看錯誤比例；完全解不出東西的檔案仍然失敗（ffmpeg 沒有 frame 就開不了 JPEG encoder，或由呼叫端以「零格」拒絕）。代價有兩個：後段損壞的檔案只有前段有格子（`StoryboardService.Build` 會記一筆 warning，播放器在沒有格子的那段顯示最後一格）；幾乎整支都損壞的檔案會得到 ffmpeg 錯誤遮蔽補出來的灰色格子。
- **整支讀完的工作只把 ffmpeg 輸出的尾端放進 error**（`ffmpegOutputTail`）：損壞的檔案每個封包抱怨一次，整份輸出會是幾百 KB 的一行 log。只處理幾秒片段的呼叫（Thumbnail、Preview）輸出很短，仍放整份。

## 內容對齊要測產物，不是測參數

時間對齊類功能的測試必須用 ffprobe 斷言**產物內容**（首 pts、keyframe 分佈、是否越界），只斷言指令參數或 exit code 擋不住 demuxer 行為差異。fixture 必須含 B-frames（`-bf 2`）—— 無 B-frames 的合成檔觸發不了 dts heuristic，重現不了落點偏移。

ffmpeg 相依的 Go 測試在 host 無 ffmpeg 時 `t.Skip`，由 `task test-integration` 在 api 容器內執行（與生產同版本 ffmpeg）補上 gate。
