package service

import (
	"context"
	"fmt"
	"log/slog"

	"github.com/steven/vaultflix/internal/model"
)

// storyboardRepo is the Storyboard records StoryboardService keeps
// (repository.StoryboardRepository).
type storyboardRepo interface {
	// Get returns model.ErrNotFound when the Video has no Storyboard.
	Get(ctx context.Context, videoID string) (*model.Storyboard, error)
	Upsert(ctx context.Context, sb *model.Storyboard) error
	ListVideosMissing(ctx context.Context) ([]model.Video, error)
}

// storyboardMedia makes, signs and removes a Storyboard's sprites
// (implemented by *MediaProcessor).
type storyboardMedia interface {
	// MakeStoryboard uploads the sprites and returns the Storyboard describing
	// them, or a wrapped error with nothing left in storage.
	MakeStoryboard(ctx context.Context, f model.MediaFile) (*model.Storyboard, error)
	// StoryboardSpriteURLs returns one URL per sprite, or a wrapped error.
	StoryboardSpriteURLs(ctx context.Context, sb *model.Storyboard) ([]string, error)
	// RemoveStoryboard deletes the sprites, best effort.
	RemoveStoryboard(ctx context.Context, sb *model.Storyboard)
}

// storyboardBuilder builds a Video's Storyboard (implemented by
// *StoryboardService).
type storyboardBuilder interface {
	// Build makes and records v's Storyboard from the file at absPath, or
	// returns a wrapped error leaving v without one.
	Build(ctx context.Context, v *model.Video, absPath string) error
}

// StoryboardService owns Storyboards (GLOSSARY.md): the sprites in storage
// and the record that says a Video has them always change together here.
// Import and the Storyboard Backfill build through it, the Video detail reads
// through it, deleting a Video removes through it.
type StoryboardService struct {
	repo  storyboardRepo
	media storyboardMedia
}

// NewStoryboardService creates a StoryboardService.
func NewStoryboardService(repo storyboardRepo, media storyboardMedia) *StoryboardService {
	return &StoryboardService{repo: repo, media: media}
}

// Build makes v's Storyboard from the file at absPath and records it. Returns
// a wrapped error when the frames cannot be read, stored or recorded; v then
// has no Storyboard and nothing is left in storage.
func (s *StoryboardService) Build(ctx context.Context, v *model.Video, absPath string) error {
	sb, err := s.media.MakeStoryboard(ctx, model.MediaFile{VideoID: v.ID, Path: absPath})
	if err != nil {
		return fmt.Errorf("failed to build storyboard of video %s: %w", v.ID, err)
	}
	if err := s.repo.Upsert(ctx, sb); err != nil {
		s.media.RemoveStoryboard(ctx, sb)
		return fmt.Errorf("failed to record storyboard of video %s: %w", v.ID, err)
	}
	// A file damaged towards its end gives frames for its beginning only; the
	// rest of the scrub bar then shows the last one. Leave a trace of which.
	if covered := sb.FrameCount * sb.IntervalSeconds; covered+sb.IntervalSeconds < v.DurationSeconds {
		slog.Warn("storyboard stops before the end of the video", "video_id", v.ID,
			"covered_seconds", covered, "duration_seconds", v.DurationSeconds)
	}
	return nil
}

// View returns the Storyboard of a Video as the player needs it, with a URL
// for each sprite. Returns model.ErrNotFound (wrapped) when the Video has no
// Storyboard, or a wrapped error when it cannot be read or signed.
func (s *StoryboardService) View(ctx context.Context, videoID string) (*model.StoryboardView, error) {
	sb, err := s.Lookup(ctx, videoID)
	if err != nil {
		return nil, err
	}
	urls, err := s.media.StoryboardSpriteURLs(ctx, sb)
	if err != nil {
		return nil, fmt.Errorf("failed to sign storyboard of video %s: %w", videoID, err)
	}
	return &model.StoryboardView{Storyboard: *sb, SpriteURLs: urls}, nil
}

// Lookup returns the Storyboard record of a Video, or model.ErrNotFound
// (wrapped) when it has none.
func (s *StoryboardService) Lookup(ctx context.Context, videoID string) (*model.Storyboard, error) {
	sb, err := s.repo.Get(ctx, videoID)
	if err != nil {
		return nil, fmt.Errorf("storyboard of video %s: %w", videoID, err)
	}
	return sb, nil
}

// RemoveSprites deletes sb's sprites from storage, best effort. The record
// goes with the Video row (ON DELETE CASCADE), so this is for a Video that is
// being deleted.
func (s *StoryboardService) RemoveSprites(ctx context.Context, sb *model.Storyboard) {
	s.media.RemoveStoryboard(ctx, sb)
}

// ListVideosMissing returns every Video that has a file but no Storyboard,
// or a wrapped repository error.
func (s *StoryboardService) ListVideosMissing(ctx context.Context) ([]model.Video, error) {
	videos, err := s.repo.ListVideosMissing(ctx)
	if err != nil {
		return nil, fmt.Errorf("storyboard backfill candidates: %w", err)
	}
	return videos, nil
}
