package streaming

import (
	"context"
	"errors"
	"fmt"
	"math"
	"os"
	"os/exec"
	"strconv"
	"strings"
	"time"
)

// transcodeTimeout 是單段轉碼(含重試)的逾時上限。1080p 一段實測約 1s(冷讀 4s),
// 但段長隨來源 GOP 變長、CPU 也可能被其他工作佔用,預算比 remux 寬鬆;
// 逾時代表輸入檔或磁碟異常。
const transcodeTimeout = 3 * time.Minute

// errSegmentLate 表示轉碼出的分段起點晚於宣告的 start(或整段是空的):input seek
// 落在 start 之後,trim 裁掉了該有的幀。往前退更多再試可能修好,所以可重試。
var errSegmentLate = errors.New("segment starts late")

// transcodeBackoffs 是 input seek 往前退的秒數,依序嘗試。第一個與 remux 相同;
// 之後的是給 seek 落點會「超過」目標的 demuxer:wmv2 (ASF) 實測固定落在目標後
// 一個 GOP(8–12s),退 30s 即可。只有驗證判定起點太晚才會往下試,一般檔案只跑一次。
func transcodeBackoffs() []float64 { return []float64{seekBackoff, 30, 120} }

// FFmpegTranscodeGenerator 以 libx264 + aac 即時轉碼實作 SegmentGenerator,
// 給瀏覽器解不了的編碼(mpeg4 / wmv / vc1 / hevc…)用。
//
// 邊界與 remux 同一原則(docs/conventions/ffmpeg.md):input seek 只當粗跳,精準邊界在輸出端
// 依絕對時間裁定。轉碼會解出每一幀,所以用 trim / atrim filter 依 -copyts 保留的來源
// 絕對 pts 裁出 [start, start+duration);x264 的第一幀必是 keyframe,段首自然落在 start。
// 不用 output 端 -ss / -t:在 -copyts 下它們仍會把時間軸 rebase 回 0。
type FFmpegTranscodeGenerator struct{}

// NewFFmpegTranscodeGenerator 建立 FFmpegTranscodeGenerator。
func NewFFmpegTranscodeGenerator() *FFmpegTranscodeGenerator { return &FFmpegTranscodeGenerator{} }

// transcodeAttempt 是以某個 seek 回退量轉碼一段的一次嘗試。
type transcodeAttempt struct {
	inputPath, outPath       string
	start, duration, backoff float64
}

// args 產生這次嘗試的 ffmpeg 參數。
func (a *transcodeAttempt) args() []string {
	from, to := formatSeconds(a.start), formatSeconds(a.start+a.duration)
	return []string{
		"-hide_banner", "-loglevel", "error",
		"-ss", formatSeconds(math.Max(0, a.start-a.backoff)),
		"-i", a.inputPath,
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
		"-y", a.outPath,
	}
}

// run 執行 ffmpeg 並驗證產物起點;錯誤訊息附 stderr 尾段以利除錯。
func (a *transcodeAttempt) run(ctx context.Context) error {
	cmd := exec.CommandContext(ctx, "ffmpeg", a.args()...)
	if out, err := cmd.CombinedOutput(); err != nil {
		return fmt.Errorf("ffmpeg transcode segment failed (start=%s): %w: %s",
			formatSeconds(a.start), err, tail(string(out), 500))
	}
	return verifyTranscodedStart(ctx, a.outPath, a.start)
}

// Generate 執行 ffmpeg 把 [start, start+duration) 轉碼成單一 mpegts 分段寫入 outPath。
// 起點太晚時依 transcodeBackoffs 往前退更多重試。
func (g *FFmpegTranscodeGenerator) Generate(ctx context.Context, inputPath, outPath string, start, duration float64) error {
	ctx, cancel := context.WithTimeout(ctx, transcodeTimeout)
	defer cancel()
	err := retryLateSegment(start, func(backoff float64) error {
		a := transcodeAttempt{inputPath: inputPath, outPath: outPath, start: start, duration: duration, backoff: backoff}
		return a.run(ctx)
	})
	if err != nil {
		return fmt.Errorf("transcoded segment rejected (start=%s): %w", formatSeconds(start), err)
	}
	return nil
}

// retryLateSegment 依序以 transcodeBackoffs 呼叫 attempt,直到不再回 errSegmentLate。
// 其他錯誤直接回傳;seek 已退到 0 時再退也一樣,不再重試。
func retryLateSegment(start float64, attempt func(backoff float64) error) error {
	var err error
	for _, backoff := range transcodeBackoffs() {
		err = attempt(backoff)
		if !errors.Is(err, errSegmentLate) || start-backoff <= 0 {
			return err
		}
	}
	return err
}

// verifyTranscodedStart 確認分段真的從 start 開始(docs/conventions/ffmpeg.md:寧可回錯誤
// 也不送出錯位或空的內容)。trim 裁不到任何幀時 ffmpeg 照樣 exit 0、留下空檔
// (例:seek 落點越過整段,或 duration metadata 比實際內容長的最後一段);首封包晚於
// start 代表 seek 落點晚於預期。兩者都回 errSegmentLate。段 0 不檢查位置:來源首幀
// 本來就可能晚於 0,且 muxer 會整段平移。
func verifyTranscodedStart(ctx context.Context, outPath string, start float64) error {
	if info, err := os.Stat(outPath); err == nil && info.Size() == 0 {
		return fmt.Errorf("%w: segment is empty", errSegmentLate)
	}
	out, err := exec.CommandContext(ctx, "ffprobe", "-v", "error",
		"-select_streams", "v:0", "-read_intervals", "%+#1",
		"-show_entries", "packet=pts_time", "-of", "csv=p=0", outPath).Output()
	if err != nil {
		return fmt.Errorf("ffprobe output failed: %w", err)
	}
	first, err := strconv.ParseFloat(strings.Trim(strings.TrimSpace(string(out)), ","), 64)
	if err != nil {
		return fmt.Errorf("%w: no video in segment", errSegmentLate)
	}
	if start > 0 && first-start > maxStartDrift {
		return fmt.Errorf("%w: content starts at %s, expected %s", errSegmentLate, formatSeconds(first), formatSeconds(start))
	}
	return nil
}
