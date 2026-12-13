package streaming

import (
	"context"
	"fmt"
	"math"
	"os/exec"
	"strconv"
	"strings"
	"time"
)

// transcodeTimeout 是單段轉碼的逾時上限。1080p 一段實測約 1s(冷讀 4s),
// 但段長隨來源 GOP 變長、CPU 也可能被其他工作佔用,預算比 remux 寬鬆;
// 逾時代表輸入檔或磁碟異常。
const transcodeTimeout = 3 * time.Minute

// FFmpegTranscodeGenerator 以 libx264 + aac 即時轉碼實作 SegmentGenerator,
// 給瀏覽器解不了的編碼(mpeg4 / wmv / vc1 / hevc…)用。
//
// 邊界與 remux 同一原則(docs/streaming.md §6):input seek 只當粗跳,精準邊界在輸出端
// 依絕對時間裁定。轉碼會解出每一幀,所以用 trim / atrim filter 依 -copyts 保留的來源
// 絕對 pts 裁出 [start, start+duration);x264 的第一幀必是 keyframe,段首自然落在 start。
// 不用 output 端 -ss / -t:在 -copyts 下它們仍會把時間軸 rebase 回 0。
type FFmpegTranscodeGenerator struct{}

// NewFFmpegTranscodeGenerator 建立 FFmpegTranscodeGenerator。
func NewFFmpegTranscodeGenerator() *FFmpegTranscodeGenerator { return &FFmpegTranscodeGenerator{} }

// buildTranscodeArgs 產生單段轉碼的 ffmpeg 參數。
func buildTranscodeArgs(inputPath, outPath string, start, duration float64) []string {
	from, to := formatSeconds(start), formatSeconds(start+duration)
	return []string{
		"-hide_banner", "-loglevel", "error",
		"-ss", formatSeconds(math.Max(0, start-seekBackoff)),
		"-i", inputPath,
		"-copyts",
		"-map", "0:v:0",
		"-map", "0:a:0?",
		"-vf", "trim=start=" + from + ":end=" + to,
		"-af", "atrim=start=" + from + ":end=" + to,
		"-c:v", "libx264",
		"-preset", "veryfast",
		"-pix_fmt", "yuv420p",
		"-c:a", "aac",
		"-ac", "2",
		"-muxdelay", "0",
		"-muxpreload", "0",
		"-f", "mpegts",
		"-y", outPath,
	}
}

// Generate 執行 ffmpeg 把 [start, start+duration) 轉碼成單一 mpegts 分段寫入 outPath。
// 錯誤訊息附 stderr 尾段以利除錯。
func (g *FFmpegTranscodeGenerator) Generate(ctx context.Context, inputPath, outPath string, start, duration float64) error {
	ctx, cancel := context.WithTimeout(ctx, transcodeTimeout)
	defer cancel()
	cmd := exec.CommandContext(ctx, "ffmpeg", buildTranscodeArgs(inputPath, outPath, start, duration)...)
	if out, err := cmd.CombinedOutput(); err != nil {
		return fmt.Errorf("ffmpeg transcode segment failed (start=%s): %w: %s",
			formatSeconds(start), err, tail(string(out), 500))
	}
	if err := verifyTranscodedStart(ctx, outPath, start); err != nil {
		return fmt.Errorf("transcoded segment rejected (start=%s): %w", formatSeconds(start), err)
	}
	return nil
}

// verifyTranscodedStart 確認分段真的從 start 開始(docs/streaming.md §6:寧可回錯誤
// 也不送出錯位或空的內容)。trim 裁不到任何幀時 ffmpeg 照樣 exit 0、留下空檔
// (例:duration metadata 比實際內容長的最後一段);首封包晚於 start 代表 seek 落點
// 晚於預期。段 0 不檢查位置:來源首幀本來就可能晚於 0,且 muxer 會整段平移。
func verifyTranscodedStart(ctx context.Context, outPath string, start float64) error {
	out, err := exec.CommandContext(ctx, "ffprobe", "-v", "error",
		"-select_streams", "v:0", "-read_intervals", "%+#1",
		"-show_entries", "packet=pts_time", "-of", "csv=p=0", outPath).Output()
	if err != nil {
		return fmt.Errorf("ffprobe output failed: %w", err)
	}
	first, err := strconv.ParseFloat(strings.Trim(strings.TrimSpace(string(out)), ","), 64)
	if err != nil {
		return fmt.Errorf("no video in segment")
	}
	if start > 0 && first-start > maxStartDrift {
		return fmt.Errorf("segment content starts at %s, expected %s", formatSeconds(first), formatSeconds(start))
	}
	return nil
}
