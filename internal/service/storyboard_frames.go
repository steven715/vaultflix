package service

import (
	"context"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"time"

	"github.com/steven/vaultflix/internal/model"
)

// storyboardTimeout bounds one Storyboard extraction. A whole-file pass over
// a 4-hour Video takes under a minute cold; this only stops a hung ffmpeg from
// holding the Media Lane.
const storyboardTimeout = 30 * time.Minute

// ExtractStoryboardFrames writes one JPEG per interval of path into a new temp
// directory and returns it; the files sort in time order. The caller removes
// the directory. On error nothing is left behind.
//
// Only keyframes are decoded (-skip_frame nokey), in one pass over the file:
// seconds for a Video of hours, in every codec of the library, where decoding
// every frame takes minutes. Each interval keeps the last keyframe inside it
// (fps round=down); an interval with no keyframe repeats the one before, so
// frame n always belongs to interval n; eof_action=pass keeps the last
// interval's frame at the end of the file. Demuxer-level skipping
// (-discard nokey) is faster on mp4 but slower on mkv and errors on avi.
func (t *FFmpegTool) ExtractStoryboardFrames(ctx context.Context, path string, layout model.StoryboardLayout) (string, error) {
	dir, err := os.MkdirTemp("", "vaultflix-storyboard-*")
	if err != nil {
		return "", fmt.Errorf("failed to create temp dir for storyboard frames: %w", err)
	}
	ctx, cancel := context.WithTimeout(ctx, storyboardTimeout)
	defer cancel()

	filter := fmt.Sprintf("fps=1/%d:round=down:start_time=0:eof_action=pass,scale=trunc(%d*dar/2)*2:%d,setsar=1",
		layout.IntervalSeconds, layout.FrameHeight, layout.FrameHeight)
	cmd := exec.CommandContext(ctx, "ffmpeg", "-hide_banner", "-loglevel", "error", "-nostdin",
		"-skip_frame", "nokey", "-i", path,
		"-an", "-sn", "-dn", "-vf", filter, "-q:v", "4",
		filepath.Join(dir, "%06d.jpg"))
	if output, err := cmd.CombinedOutput(); err != nil {
		removeTempDir(dir)
		return "", fmt.Errorf("ffmpeg storyboard frames failed: %w, output: %s", err, string(output))
	}
	return dir, nil
}
