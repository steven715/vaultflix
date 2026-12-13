package streaming

// 本檔測試需要真實 ffmpeg/ffprobe(無則 skip):驗證 Transcode 切出的分段「內容」
// 與 manifest 宣告的邊界一致,且輸出是瀏覽器能解的 h264 + aac。

import (
	"context"
	"math"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
)

// makeTranscodeFixture 產生 30s、瀏覽器不能直接解的測試檔(GOP 2s)。
// mpeg4 帶 B-frames:與片庫的舊 AVI 一樣封包沒有 pts,且觸發 input seek 的 dts heuristic。
func makeTranscodeFixture(t *testing.T, name string, codecArgs ...string) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), name)
	args := []string{"-hide_banner", "-loglevel", "error",
		"-f", "lavfi", "-i", "testsrc2=size=320x240:rate=24",
		"-f", "lavfi", "-i", "sine=frequency=440:sample_rate=44100",
		"-t", "30", "-g", "48"}
	args = append(args, codecArgs...)
	args = append(args, "-y", path)
	if out, err := exec.Command("ffmpeg", args...).CombinedOutput(); err != nil {
		t.Fatalf("failed to create fixture %s: %v: %s", name, err, out)
	}
	return path
}

func probeCodec(t *testing.T, path, stream string) string {
	t.Helper()
	out, err := exec.Command("ffprobe", "-v", "error", "-select_streams", stream,
		"-show_entries", "stream=codec_name", "-of", "csv=p=0", path).Output()
	if err != nil {
		t.Fatalf("ffprobe codec failed for %s: %v", path, err)
	}
	// mpegts 會在 program 與 stream 區段各列一次同一條 stream,取第一個即可。
	fields := strings.Fields(string(out))
	if len(fields) == 0 {
		return ""
	}
	return fields[0]
}

// TestTranscodeGenerate_ContentMatchesBoundary 驗證 Transcode 分段的核心契約:
// 輸出是 h264,且內容 == manifest 宣告的 [Start, Start+Duration) 區間。
func TestTranscodeGenerate_ContentMatchesBoundary(t *testing.T) {
	requireFFmpeg(t)

	tests := []struct {
		name      string
		file      string
		codecArgs []string
	}{
		{
			name:      "mpeg4 avi with b-frames",
			file:      "mpeg4.avi",
			codecArgs: []string{"-c:v", "mpeg4", "-bf", "2", "-c:a", "libmp3lame"},
		},
		{
			name:      "wmv2 asf",
			file:      "wmv2.wmv",
			codecArgs: []string{"-c:v", "wmv2", "-c:a", "wmav2"},
		},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			input := makeTranscodeFixture(t, tc.file, tc.codecArgs...)
			kf, total, err := ProbeKeyframes(context.Background(), input)
			if err != nil {
				t.Fatalf("ProbeKeyframes failed: %v", err)
			}
			segs := GroupSegments(kf, total, DefaultSegmentTarget)
			if len(segs) < 3 {
				t.Fatalf("fixture too short: only %d segments", len(segs))
			}

			gen := NewFFmpegTranscodeGenerator()
			outDir := t.TempDir()
			prevAudioEnd := math.NaN()
			for i, seg := range segs {
				outPath := filepath.Join(outDir, SegmentName(i))
				if err := gen.Generate(context.Background(), input, outPath, seg.Start, seg.Duration); err != nil {
					t.Fatalf("Generate segment %d failed: %v", i, err)
				}
				if got := probeCodec(t, outPath, "v:0"); got != "h264" {
					t.Errorf("segment %d: video codec = %q, want h264", i, got)
				}
				if got := probeCodec(t, outPath, "a:0"); got != "aac" {
					t.Errorf("segment %d: audio codec = %q, want aac", i, got)
				}
				assertSegmentAligned(t, outPath, i, seg, kf[0])
				prevAudioEnd = assertAudioContinuous(t, outPath, i, prevAudioEnd)
			}
		})
	}
}

// aacFrame 是 fixture(44.1kHz)一個 AAC frame 的長度:1024 samples。
const aacFrame = 1024.0 / 44100

// assertAudioContinuous 驗證每段獨立編碼的音訊在段與段之間沒有缺洞,且重疊有上限。
// 獨立編碼的 AAC 開頭有 1024 samples 的 encoder delay、結尾補齊到整個 frame,所以
// 相鄰段天然重疊,但一定 < 2 個 frame;超過代表提早 seek 的內容漏進了輸出。
// 例外是段 0 → 段 1:段 0 在 t=0 附近有負的 dts(x264 B-frames、AAC priming),
// mpegts muxer 把段 0 整段往後平移(影音一起移,不影響同步),與 remux 段 0 是
// 同一個已接受的行為,容差比照 assertSegmentAligned 的段 0(0.25s)。
// 回傳本段音訊的結束時間(末封包 pts + 一個 frame)供下一段比對。
func assertAudioContinuous(t *testing.T, path string, i int, prevEnd float64) float64 {
	t.Helper()
	const tol = 0.005
	maxOverlap := 2 * aacFrame
	if i == 1 {
		maxOverlap = 0.25
	}
	first, last := probeAudioPackets(t, path)
	if !math.IsNaN(prevEnd) {
		if gap := first - prevEnd; gap > tol {
			t.Errorf("segment %d: audio gap of %.3fs after previous segment", i, gap)
		}
		if overlap := prevEnd - first; overlap > maxOverlap+tol {
			t.Errorf("segment %d: audio overlaps previous segment by %.3fs (max %.3fs)", i, overlap, maxOverlap)
		}
	}
	return last + aacFrame
}

// probeAudioPackets 回傳分段檔內 audio stream 的首/末封包 pts。
func probeAudioPackets(t *testing.T, path string) (first, last float64) {
	t.Helper()
	out, err := exec.Command("ffprobe", "-v", "error", "-select_streams", "a:0",
		"-show_entries", "packet=pts_time", "-of", "csv=p=0", path).Output()
	if err != nil {
		t.Fatalf("ffprobe audio failed for %s: %v", path, err)
	}
	first, last = math.NaN(), math.NaN()
	for _, line := range strings.Split(string(out), "\n") {
		pts, err := strconv.ParseFloat(strings.Trim(strings.TrimSpace(line), ","), 64)
		if err != nil {
			continue
		}
		if math.IsNaN(first) {
			first = pts
		}
		last = pts
	}
	if math.IsNaN(first) {
		t.Fatalf("no audio packets in %s", path)
	}
	return first, last
}

// TestTranscodeGenerate_EmptyWindow 驗證時間窗內沒有任何幀時回錯誤,不寫出空段。
// 實際情境:舊 AVI/WMV 的 duration metadata 比實際內容長,最後一段落在內容之外。
// ffmpeg 對空的 trim 結果照樣 exit 0 並留下 0 byte 的檔案,空段會被快取並送給 hls.js。
func TestTranscodeGenerate_EmptyWindow(t *testing.T) {
	requireFFmpeg(t)
	input := makeTranscodeFixture(t, "mpeg4.avi", "-c:v", "mpeg4", "-c:a", "libmp3lame")
	outPath := filepath.Join(t.TempDir(), SegmentName(9))

	err := NewFFmpegTranscodeGenerator().Generate(context.Background(), input, outPath, 32, 6)
	if err == nil {
		t.Fatal("Generate past the end of the content succeeded, want error")
	}
}
