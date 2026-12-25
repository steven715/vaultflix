package service

import (
	"context"
	"fmt"

	"github.com/steven/vaultflix/internal/model"
)

// storyboards is what the Media Lane's Jobs need of Storyboards (implemented
// by *StoryboardService).
type storyboards interface {
	storyboardBuilder
	// ListVideosMissing returns every Video with a file and no Storyboard, or
	// a wrapped error.
	ListVideosMissing(ctx context.Context) ([]model.Video, error)
}

// StoryboardBackfill is the Storyboard kind of Backfill: it builds a
// Storyboard for every Video that has none (imported before Storyboards
// existed, or whose earlier attempt failed). BackfillRunner drives it.
type StoryboardBackfill struct {
	storyboards storyboards
	files       mediaFileResolver
}

// NewStoryboardBackfill creates a StoryboardBackfill.
func NewStoryboardBackfill(storyboards storyboards, files mediaFileResolver) *StoryboardBackfill {
	return &StoryboardBackfill{storyboards: storyboards, files: files}
}

// List returns every Video without a Storyboard.
func (b *StoryboardBackfill) List(ctx context.Context) ([]model.Video, error) {
	videos, err := b.storyboards.ListVideosMissing(ctx)
	if err != nil {
		return nil, fmt.Errorf("storyboard backfill: %w", err)
	}
	return videos, nil
}

// ProcessOne builds and records the Storyboard of v. Returns
// model.ErrMediaSourceDisabled (wrapped) when v's Media Source is disabled.
func (b *StoryboardBackfill) ProcessOne(ctx context.Context, v *model.Video) error {
	absPath, err := resolveVideoFile(ctx, b.files, v)
	if err != nil {
		return err
	}
	if err := b.storyboards.Build(ctx, v, absPath); err != nil {
		return fmt.Errorf("storyboard backfill: %w", err)
	}
	return nil
}
