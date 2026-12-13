package main

import (
	"fmt"
	"log/slog"
	"os"
	"path/filepath"
	"time"

	"github.com/steven/vaultflix/internal/streaming"
)

// newSegmentCache creates a SegmentCache in dir, or exits: HLS playback cannot
// work without it.
func newSegmentCache(gen streaming.SegmentGenerator, dir string, maxBytes int64) *streaming.SegmentCache {
	cache, err := streaming.NewSegmentCache(gen, dir, 60*time.Second, maxBytes)
	if err != nil {
		slog.Error("failed to init segment cache", "dir", dir, "error", err)
		os.Exit(1)
	}
	return cache
}

// clearDir removes everything inside dir, creating dir if it does not exist.
func clearDir(dir string) error {
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return fmt.Errorf("failed to create %s: %w", dir, err)
	}
	entries, err := os.ReadDir(dir)
	if err != nil {
		return fmt.Errorf("failed to read %s: %w", dir, err)
	}
	for _, e := range entries {
		if err := os.RemoveAll(filepath.Join(dir, e.Name())); err != nil {
			return fmt.Errorf("failed to remove %s: %w", e.Name(), err)
		}
	}
	return nil
}

// halfCacheBudget splits TRANSCODE_CACHE_MAX_BYTES between the two HLS Segment
// caches. A positive budget never rounds down to 0, which would disable the cap.
func halfCacheBudget(maxBytes int64) int64 {
	if maxBytes <= 0 {
		return maxBytes
	}
	return max(1, maxBytes/2)
}
