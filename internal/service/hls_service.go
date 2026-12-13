package service

import (
	"context"
	"fmt"

	"github.com/steven/vaultflix/internal/model"
	"github.com/steven/vaultflix/internal/streaming"
)

// playbackResolver resolves a Video to its on-disk path and Play Mode
// (implemented by *VideoService).
type playbackResolver interface {
	// ResolvePlayback follows VideoService.ResolvePlayback's error contract.
	ResolvePlayback(ctx context.Context, videoID string) (*model.PlaybackSource, error)
}

// segmentIndex returns a Video's Segment Boundary table (implemented by
// *KeyframeService).
type segmentIndex interface {
	// LookupOrProbe returns model.ErrStreamPreparing (wrapped) while the Keyframe
	// Index is still being probed, and model.ErrKeyframeIndexFailed (wrapped)
	// while a recent probe of the file has failed.
	LookupOrProbe(ctx context.Context, videoID, absPath string) ([]model.SegmentBoundary, error)
}

// segmentStore produces and caches HLS Segment files (implemented by
// *streaming.SegmentCache).
type segmentStore interface {
	// EnsureSegment returns the path of the cached HLS Segment file, or a
	// wrapped ffmpeg/filesystem error (or ctx.Err()) if it cannot be produced.
	EnsureSegment(ctx context.Context, videoID, inputPath string, idx int, seg model.SegmentBoundary) (string, error)
}

// HLSSegmentStores holds one HLS Segment store per HLS Play Mode. Each store
// caches only its own Play Mode's output, so a Video reclassified between
// remux and transcode is never served HLS Segments cut the other way.
type HLSSegmentStores struct {
	Remux     segmentStore // copies the streams (ffmpeg -c copy)
	Transcode segmentStore // re-encodes to h264 + aac
}

// HLSService serves remux and transcode Videos as VOD HLS: a manifest built
// from the Keyframe Index, and HLS Segments cut on demand. Callers only name a
// Video and, for an HLS Segment, the file name the manifest listed.
type HLSService struct {
	videos   playbackResolver
	index    segmentIndex
	segments HLSSegmentStores
}

// NewHLSService creates an HLSService.
func NewHLSService(videos playbackResolver, index segmentIndex, segments HLSSegmentStores) *HLSService {
	return &HLSService{videos: videos, index: index, segments: segments}
}

// Manifest returns the VOD m3u8 of a Video. Segment URIs are bare file names;
// the caller appends any auth query.
//
// Returns model.ErrNotHLS (wrapped) for a direct Video;
// model.ErrStreamPreparing (wrapped) while the Keyframe Index is being probed;
// otherwise follows VideoService.ResolvePlayback's error contract.
func (s *HLSService) Manifest(ctx context.Context, videoID string) ([]byte, error) {
	_, _, segs, err := s.boundaries(ctx, videoID)
	if err != nil {
		return nil, fmt.Errorf("failed to build manifest: %w", err)
	}
	return streaming.BuildVODManifest(segs), nil
}

// Segment returns the path of a ready HLS Segment file, cutting it first if
// it is not cached. name is a file name listed by Manifest.
//
// Returns model.ErrInvalidInput (wrapped) if name is not an HLS Segment name;
// model.ErrNotFound (wrapped) if the index is past the last HLS Segment;
// otherwise the same errors as Manifest, or a wrapped generation error.
func (s *HLSService) Segment(ctx context.Context, videoID, name string) (string, error) {
	idx, ok := streaming.ParseSegmentName(name)
	if !ok {
		return "", &model.InvalidParamError{Message: "invalid segment name"}
	}
	store, inputPath, segs, err := s.boundaries(ctx, videoID)
	if err != nil {
		return "", fmt.Errorf("failed to serve hls segment %q: %w", name, err)
	}
	if idx >= len(segs) {
		return "", fmt.Errorf("segment %d of video %s (has %d): %w", idx, videoID, len(segs), model.ErrNotFound)
	}
	path, err := store.EnsureSegment(ctx, videoID, inputPath, idx, segs[idx])
	if err != nil {
		return "", fmt.Errorf("failed to ensure segment %d of video %s: %w", idx, videoID, err)
	}
	return path, nil
}

// boundaries resolves an HLS Video and loads its Segment Boundary table, along
// with the store that cuts HLS Segments for its Play Mode.
func (s *HLSService) boundaries(ctx context.Context, videoID string) (segmentStore, string, []model.SegmentBoundary, error) {
	src, err := s.videos.ResolvePlayback(ctx, videoID)
	if err != nil {
		return nil, "", nil, fmt.Errorf("failed to resolve playback of video %s: %w", videoID, err)
	}
	if src.IsLegacy() {
		// A legacy MinIO-stored Video has no file on disk to cut Segments from.
		return nil, "", nil, fmt.Errorf("video %s has no file on a media source: %w", videoID, model.ErrNotFound)
	}
	if src.PlayMode != model.PlayModeRemux && src.PlayMode != model.PlayModeTranscode {
		return nil, "", nil, fmt.Errorf("video %s is %s: %w", videoID, src.PlayMode, model.ErrNotHLS)
	}
	store := s.storeFor(src.PlayMode)
	if store == nil {
		// A wiring bug, not a client error: surface it as a 500, not a 404.
		return nil, "", nil, fmt.Errorf("no hls segment store wired for %s", src.PlayMode)
	}
	segs, err := s.index.LookupOrProbe(ctx, videoID, src.Path)
	if err != nil {
		return nil, "", nil, fmt.Errorf("failed to look up segments of video %s: %w", videoID, err)
	}
	return store, src.Path, segs, nil
}

// storeFor returns the HLS Segment store of an HLS Play Mode (nil if unwired).
func (s *HLSService) storeFor(mode model.PlayMode) segmentStore {
	switch mode {
	case model.PlayModeRemux:
		return s.segments.Remux
	case model.PlayModeTranscode:
		return s.segments.Transcode
	default:
		return nil
	}
}
