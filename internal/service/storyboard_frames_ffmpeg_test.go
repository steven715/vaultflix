package service

// These tests need real ffmpeg (skipped without it): they check what the
// Storyboard frames show, not the arguments ffmpeg was given
// (docs/conventions/ffmpeg.md). The fixture's brightness rises with time, so
// a frame's brightness says which moment of the Video it is.

import (
	"context"
	"fmt"
	"image"
	_ "image/jpeg"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"testing"
	"unicode/utf8"

	"github.com/steven/vaultflix/internal/model"
)

const fixtureFPS = 24

func requireFFmpeg(t *testing.T) {
	t.Helper()
	for _, bin := range []string{"ffmpeg", "ffprobe"} {
		if _, err := exec.LookPath(bin); err != nil {
			if os.Getenv("VAULTFLIX_REQUIRE_FFMPEG") == "1" {
				t.Fatalf("%s not in PATH but VAULTFLIX_REQUIRE_FFMPEG=1", bin)
			}
			t.Skipf("%s not in PATH; run inside the api container or install ffmpeg locally", bin)
		}
	}
}

// makeRampFixture writes an x264 video with B-frames whose brightness rises
// steadily over seconds, with a keyframe every gopSeconds.
func makeRampFixture(t *testing.T, size string, seconds, gopSeconds int) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), fmt.Sprintf("ramp_%s_%ds_gop%d.mkv", size, seconds, gopSeconds))
	gop := strconv.Itoa(gopSeconds * fixtureFPS)
	source := fmt.Sprintf("color=c=black:s=%s:r=%d:d=%d,geq=lum='16+T*%g':cb=128:cr=128", size, fixtureFPS, seconds, 200.0/float64(seconds))
	cmd := exec.Command("ffmpeg", "-hide_banner", "-loglevel", "error",
		"-f", "lavfi", "-i", source,
		"-c:v", "libx264", "-preset", "veryfast", "-bf", "2",
		"-g", gop, "-keyint_min", gop, "-sc_threshold", "0",
		"-y", path)
	if out, err := cmd.CombinedOutput(); err != nil {
		t.Fatalf("failed to create fixture: %v: %s", err, out)
	}
	return path
}

// makeDamagedFixture writes an mpeg4 avi whose brightness rises like the ramp
// fixture's, with a keyframe every 2 seconds, and a copy of it in which every
// packet that is not a keyframe has been turned into noise. Returns the
// damaged copy and the clean original (to measure against).
func makeDamagedFixture(t *testing.T, seconds int) (damaged, clean string) {
	t.Helper()
	dir := t.TempDir()
	clean, damaged = filepath.Join(dir, "clean.avi"), filepath.Join(dir, "damaged.avi")
	source := fmt.Sprintf("color=c=black:s=320x180:r=%d:d=%d,geq=lum='16+T*%g':cb=128:cr=128", fixtureFPS, seconds, 200.0/float64(seconds))
	steps := [][]string{
		{"-f", "lavfi", "-i", source, "-c:v", "mpeg4", "-bf", "2", "-g", strconv.Itoa(2 * fixtureFPS), "-q:v", "5", "-y", clean},
		{"-i", clean, "-c", "copy", "-bsf:v", "noise=amount='not(key)'", "-y", damaged},
	}
	for _, args := range steps {
		cmd := exec.Command("ffmpeg", append([]string{"-hide_banner", "-loglevel", "error"}, args...)...)
		if out, err := cmd.CombinedOutput(); err != nil {
			t.Fatalf("failed to create fixture: %v: %s", err, out)
		}
	}
	return damaged, clean
}

// brightnessAt decodes exactly the frame at second of the fixture and returns
// its brightness: the yardstick the Storyboard frames are measured against.
func brightnessAt(t *testing.T, fixture string, second, lastSecond int) float64 {
	t.Helper()
	frame := second * fixtureFPS
	if last := lastSecond*fixtureFPS - 1; frame > last {
		frame = last
	}
	out := filepath.Join(t.TempDir(), "ref.jpg")
	cmd := exec.Command("ffmpeg", "-hide_banner", "-loglevel", "error", "-i", fixture,
		"-vf", fmt.Sprintf("select=eq(n\\,%d)", frame), "-frames:v", "1", "-q:v", "4", "-y", out)
	if b, err := cmd.CombinedOutput(); err != nil {
		t.Fatalf("failed to extract reference frame %d: %v: %s", frame, err, b)
	}
	return brightness(t, out)
}

func brightness(t *testing.T, path string) float64 {
	t.Helper()
	img := decodeJPEG(t, path)
	b := img.Bounds()
	var sum float64
	for y := b.Min.Y; y < b.Max.Y; y++ {
		for x := b.Min.X; x < b.Max.X; x++ {
			r, g, bl, _ := img.At(x, y).RGBA()
			sum += float64(r+g+bl) / 3 / 257
		}
	}
	return sum / float64(b.Dx()*b.Dy())
}

func decodeJPEG(t *testing.T, path string) image.Image {
	t.Helper()
	f, err := os.Open(path)
	if err != nil {
		t.Fatalf("open %s: %v", path, err)
	}
	defer f.Close()
	img, _, err := image.Decode(f)
	if err != nil {
		t.Fatalf("decode %s: %v", path, err)
	}
	return img
}

func extractFrames(t *testing.T, fixture string, layout model.StoryboardLayout) []string {
	t.Helper()
	dir, err := NewFFmpegTool().ExtractStoryboardFrames(context.Background(), fixture, layout)
	if err != nil {
		t.Fatalf("ExtractStoryboardFrames: %v", err)
	}
	t.Cleanup(func() { os.RemoveAll(dir) })
	frames, err := filepath.Glob(filepath.Join(dir, "*.jpg"))
	if err != nil {
		t.Fatal(err)
	}
	sort.Strings(frames)
	return frames
}

var testLayout = model.StoryboardLayout{IntervalSeconds: 10, FrameHeight: 90, Columns: 10, Rows: 10}

// Frame n must show a moment inside its own interval, so the player's preview
// is never off by more than one interval.
func TestExtractStoryboardFrames_EachFrameShowsItsOwnInterval(t *testing.T) {
	requireFFmpeg(t)
	const seconds = 65
	fixture := makeRampFixture(t, "320x180", seconds, 2)

	frames := extractFrames(t, fixture, testLayout)
	if len(frames) != 7 {
		t.Fatalf("got %d frames for a %ds video at 10s intervals, want 7", len(frames), seconds)
	}
	const tolerance = 2.0 // JPEG rounding, in brightness levels (about 0.65s)
	for n, frame := range frames {
		got := brightness(t, frame)
		from := brightnessAt(t, fixture, n*10, seconds)
		to := brightnessAt(t, fixture, (n+1)*10, seconds)
		if got < from-tolerance || got > to+tolerance {
			t.Errorf("frame %d has brightness %.1f, want within [%.1f, %.1f] (the video between %ds and %ds)",
				n, got, from, to, n*10, (n+1)*10)
		}
	}
}

func TestExtractStoryboardFrames_FrameSizeFollowsTheAspectRatio(t *testing.T) {
	requireFFmpeg(t)
	tests := []struct {
		size          string
		width, height int
	}{
		{"320x180", 160, 90},
		{"320x240", 120, 90},
	}
	for _, tt := range tests {
		t.Run(tt.size, func(t *testing.T) {
			frames := extractFrames(t, makeRampFixture(t, tt.size, 12, 2), testLayout)
			if len(frames) == 0 {
				t.Fatal("no frames")
			}
			b := decodeJPEG(t, frames[0]).Bounds()
			if b.Dx() != tt.width || b.Dy() != tt.height {
				t.Errorf("frame is %dx%d, want %dx%d", b.Dx(), b.Dy(), tt.width, tt.height)
			}
		})
	}
}

// Keyframes further apart than the interval leave some intervals without a
// frame of their own; those repeat the last one rather than leaving a hole,
// so frame n still belongs to interval n.
func TestExtractStoryboardFrames_SparseKeyframesLeaveNoHoles(t *testing.T) {
	requireFFmpeg(t)
	const seconds = 65
	fixture := makeRampFixture(t, "320x180", seconds, 25) // keyframes at 0, 25, 50

	frames := extractFrames(t, fixture, testLayout)
	if len(frames) != 6 { // intervals 0..5; the last keyframe is at 50s
		t.Fatalf("got %d frames, want 6", len(frames))
	}
	want := []int{0, 0, 25, 25, 25, 50} // the keyframe each interval shows
	for n, frame := range frames {
		got, ref := brightness(t, frame), brightnessAt(t, fixture, want[n], seconds)
		if got < ref-2 || got > ref+2 {
			t.Errorf("frame %d has brightness %.1f, want %.1f (the keyframe at %ds)", n, got, ref, want[n])
		}
	}
}

// A file full of damaged packets still gets its Storyboard from the keyframes
// that decode. ffmpeg gives up with an error once most packets fail, after it
// has written the frames: that must not throw them away.
func TestExtractStoryboardFrames_DamagedPacketsStillGiveFrames(t *testing.T) {
	requireFFmpeg(t)
	const seconds = 65
	damaged, clean := makeDamagedFixture(t, seconds)

	frames := extractFrames(t, damaged, testLayout)
	if len(frames) != 7 {
		t.Fatalf("got %d frames for a %ds video at 10s intervals, want 7", len(frames), seconds)
	}
	const tolerance = 3.0 // JPEG and mpeg4 rounding, in brightness levels (about 1s)
	for n, frame := range frames {
		got := brightness(t, frame)
		from := brightnessAt(t, clean, n*10, seconds) - tolerance
		to := brightnessAt(t, clean, (n+1)*10, seconds) + tolerance
		if got < from || got > to {
			t.Errorf("frame %d has brightness %.1f, want %.1f..%.1f (a moment inside %ds..%ds)", n, got, from, to, n*10, (n+1)*10)
		}
	}
}

// A failure reports the end of what ffmpeg said, not all of it: a damaged
// file makes it complain once per packet.
func TestFFmpegOutputTail(t *testing.T) {
	long := strings.Repeat("[mpeg4] header damaged\n", 4000) + "the last line"
	got := ffmpegOutputTail([]byte(long))
	if len(got) > ffmpegOutputTailBytes+len("…") || !strings.HasSuffix(got, "the last line") || !strings.HasPrefix(got, "…") {
		t.Errorf("tail is %d bytes, starts %q, ends %q", len(got), got[:10], got[len(got)-13:])
	}
	paths := ffmpegOutputTail([]byte(strings.Repeat("影片", 2000)))
	if !utf8.ValidString(paths) || len(paths) > ffmpegOutputTailBytes+len("…") {
		t.Errorf("tail of multi-byte output is %d bytes, valid UTF-8: %v", len(paths), utf8.ValidString(paths))
	}
	if got := ffmpegOutputTail([]byte("short")); got != "short" {
		t.Errorf("short output = %q, want it unchanged", got)
	}
}

func TestExtractStoryboardFrames_UnreadableFile(t *testing.T) {
	requireFFmpeg(t)
	bad := filepath.Join(t.TempDir(), "not-a-video.mp4")
	if err := os.WriteFile(bad, []byte("nope"), 0o600); err != nil {
		t.Fatal(err)
	}
	dir, err := NewFFmpegTool().ExtractStoryboardFrames(context.Background(), bad, testLayout)
	if err == nil {
		os.RemoveAll(dir)
		t.Fatal("expected an error for a file ffmpeg cannot read")
	}
	if dir != "" {
		t.Errorf("returned dir %q with an error; nothing should be left behind", dir)
	}
}
