package mock

import (
	"context"
	"fmt"
	"image"
	"image/jpeg"
	"os"
	"path/filepath"
	"sync"

	"github.com/steven/vaultflix/internal/model"
)

// MediaTool is a hand-written fake for the service-side mediaTool port
// (ffprobe/ffmpeg). ProbeOutput is keyed by file base name; ExtractFrame and
// CutPreview write real temp files under Dir so callers' cleanup can be
// observed. ExtractStoryboardFrames writes StoryboardFrames real JPEGs, 16:9
// and layout.FrameHeight tall, frame n filled with the grey FrameShade(n).
type MediaTool struct {
	Dir         string
	ProbeOutput map[string][]byte
	ProbeErr    error
	FrameErr    error
	PreviewErr  error
	// StoryboardFrames is how many frames ExtractStoryboardFrames writes.
	StoryboardFrames int
	StoryboardErr    error

	mu       sync.Mutex
	created  []string
	probed   []string
	frameAts []int
}

func (m *MediaTool) ProbeJSON(ctx context.Context, path string) ([]byte, error) {
	m.mu.Lock()
	m.probed = append(m.probed, path)
	m.mu.Unlock()
	if m.ProbeErr != nil {
		return nil, m.ProbeErr
	}
	out, ok := m.ProbeOutput[filepath.Base(path)]
	if !ok {
		return nil, fmt.Errorf("mock: no probe output for %s", path)
	}
	return out, nil
}

func (m *MediaTool) ExtractFrame(ctx context.Context, path string, atSecond int) (string, error) {
	m.mu.Lock()
	m.frameAts = append(m.frameAts, atSecond)
	m.mu.Unlock()
	if m.FrameErr != nil {
		return "", m.FrameErr
	}
	return m.tempFile("frame-*.jpg")
}

func (m *MediaTool) CutPreview(ctx context.Context, path string, durationSeconds int) (string, error) {
	if m.PreviewErr != nil {
		return "", m.PreviewErr
	}
	return m.tempFile("preview-*.mp4")
}

func (m *MediaTool) ExtractStoryboardFrames(ctx context.Context, path string, layout model.StoryboardLayout) (string, error) {
	if m.StoryboardErr != nil {
		return "", m.StoryboardErr
	}
	dir, err := os.MkdirTemp(m.Dir, "storyboard-*")
	if err != nil {
		return "", fmt.Errorf("mock: create storyboard dir: %w", err)
	}
	m.mu.Lock()
	m.created = append(m.created, dir)
	m.mu.Unlock()
	for n := 0; n < m.StoryboardFrames; n++ {
		if err := writeShade(filepath.Join(dir, fmt.Sprintf("%06d.jpg", n+1)), layout.FrameHeight*16/9, layout.FrameHeight, FrameShade(n)); err != nil {
			return "", err
		}
	}
	return dir, nil
}

// FrameShade is the grey level the fake fills Storyboard frame n with, spread
// far enough apart to survive JPEG compression.
func FrameShade(n int) uint8 {
	return uint8(20 + (n*40)%220)
}

func writeShade(path string, width, height int, shade uint8) error {
	img := image.NewGray(image.Rect(0, 0, width, height))
	for i := range img.Pix {
		img.Pix[i] = shade
	}
	f, err := os.Create(path)
	if err != nil {
		return fmt.Errorf("mock: create frame: %w", err)
	}
	defer f.Close()
	if err := jpeg.Encode(f, img, &jpeg.Options{Quality: 90}); err != nil {
		return fmt.Errorf("mock: encode frame: %w", err)
	}
	return nil
}

// Probed returns every path ProbeJSON was asked about.
func (m *MediaTool) Probed() []string {
	m.mu.Lock()
	defer m.mu.Unlock()
	return append([]string(nil), m.probed...)
}

// FrameAts returns the second of every ExtractFrame call.
func (m *MediaTool) FrameAts() []int {
	m.mu.Lock()
	defer m.mu.Unlock()
	return append([]int(nil), m.frameAts...)
}

// Created returns every temp file and directory the fake handed out.
func (m *MediaTool) Created() []string {
	m.mu.Lock()
	defer m.mu.Unlock()
	return append([]string(nil), m.created...)
}

func (m *MediaTool) tempFile(pattern string) (string, error) {
	f, err := os.CreateTemp(m.Dir, pattern)
	if err != nil {
		return "", fmt.Errorf("mock: create temp file: %w", err)
	}
	if err := f.Close(); err != nil {
		return "", fmt.Errorf("mock: close temp file: %w", err)
	}
	m.mu.Lock()
	m.created = append(m.created, f.Name())
	m.mu.Unlock()
	return f.Name(), nil
}

// ProbeJSONFor builds ffprobe -show_format -show_streams JSON for one video
// and one audio stream.
func ProbeJSONFor(durationSeconds float64, videoCodec, audioCodec string) []byte {
	return []byte(fmt.Sprintf(`{"format":{"duration":"%.1f"},"streams":[`+
		`{"codec_type":"video","codec_name":%q,"width":1920,"height":1080},`+
		`{"codec_type":"audio","codec_name":%q}]}`, durationSeconds, videoCodec, audioCodec))
}
